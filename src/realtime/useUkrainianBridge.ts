'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

const idleCommitDelayMs = 720

function appendTranslation(prefix: string, addition: string): string {
	const cleanAddition = addition.trim()
	if (!cleanAddition) return prefix
	if (!prefix) return cleanAddition
	if (/\s$/u.test(prefix) || /^[,.;:!?…\-—)\]}»”]/u.test(cleanAddition))
		return prefix + cleanAddition
	return `${prefix} ${cleanAddition}`
}

function endsAtStrongBoundary(text: string): boolean {
	return /[.!?…]["'»”’)\]}]*\s*$/u.test(text) || /\n\s*$/u.test(text)
}

function getClientId(): string {
	return window.localStorage.getItem('lilac.client-id') ?? ''
}

export function useUkrainianBridge(russian: string, enabled: boolean, resetKey: number) {
	const [committed, setCommitted] = useState('')
	const [draft, setDraft] = useState('')
	const [error, setError] = useState<string | null>(null)
	const committedRef = useRef('')
	const committedSourceIndexRef = useRef(0)
	const draftRef = useRef('')
	const draftSourceRef = useRef('')
	const generationRef = useRef(0)
	const idleTimerRef = useRef<number | null>(null)
	const inFlightRef = useRef(false)
	const lastInputAtRef = useRef(0)
	const russianRef = useRef(russian)

	const commitDraft = useCallback(() => {
		if (!draftRef.current || draftSourceRef.current !== russianRef.current) return false
		const next = appendTranslation(committedRef.current, draftRef.current)
		committedRef.current = next
		committedSourceIndexRef.current = russianRef.current.length
		draftRef.current = ''
		draftSourceRef.current = ''
		setCommitted(next)
		setDraft('')
		return true
	}, [])

	const translateLatestRef = useRef<() => Promise<void>>(async () => {})
	translateLatestRef.current = async () => {
		if (!enabled || inFlightRef.current) return
		const source = russianRef.current
		const current = source.slice(committedSourceIndexRef.current)
		if (!current.trim()) return

		const generation = generationRef.current
		const sourceIndex = committedSourceIndexRef.current
		const previousRussian = source.slice(Math.max(0, sourceIndex - 600), sourceIndex)
		const previousUkrainian = committedRef.current.slice(-600)
		inFlightRef.current = true
		setError(null)

		try {
			const response = await fetch('/api/ukrainian', {
				body: JSON.stringify({
					current,
					previousRussian,
					previousUkrainian,
					safetyIdentifier: getClientId(),
				}),
				headers: { 'Content-Type': 'application/json' },
				method: 'POST',
			})

			if (!response.ok || !response.body) throw new Error(await response.text())

			const reader = response.body.getReader()
			const decoder = new TextDecoder()
			let nextDraft = ''
			while (true) {
				const { done, value } = await reader.read()
				if (done) break
				nextDraft += decoder.decode(value, { stream: true })
				if (generation !== generationRef.current) return
				draftRef.current = nextDraft
				draftSourceRef.current = source
				setDraft(nextDraft)
			}

			nextDraft += decoder.decode()
			if (generation !== generationRef.current) return
			draftRef.current = nextDraft
			draftSourceRef.current = source
			setDraft(nextDraft)
		} catch (cause) {
			if (generation === generationRef.current) {
				setError(cause instanceof Error ? cause.message : 'Ukrainian translation is delayed.')
			}
		} finally {
			if (generation === generationRef.current) {
				inFlightRef.current = false
				const sourceIsCurrent = draftSourceRef.current === russianRef.current
				const hasBeenIdle = Date.now() - lastInputAtRef.current >= idleCommitDelayMs
				if (sourceIsCurrent && (endsAtStrongBoundary(russianRef.current) || hasBeenIdle)) {
					commitDraft()
				}
				if (russianRef.current !== source) void translateLatestRef.current()
			}
		}
	}

	useEffect(() => {
		void resetKey
		generationRef.current += 1
		committedRef.current = ''
		committedSourceIndexRef.current = 0
		draftRef.current = ''
		draftSourceRef.current = ''
		inFlightRef.current = false
		setCommitted('')
		setDraft('')
		setError(null)
	}, [resetKey])

	useEffect(() => {
		russianRef.current = russian
		if (!enabled || !russian.trim()) return
		lastInputAtRef.current = Date.now()
		void translateLatestRef.current()

		if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current)
		idleTimerRef.current = window.setTimeout(() => {
			idleTimerRef.current = null
			if (!commitDraft() && !inFlightRef.current) void translateLatestRef.current()
		}, idleCommitDelayMs)

		return () => {
			if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current)
		}
	}, [commitDraft, enabled, russian])

	useEffect(
		() => () => {
			generationRef.current += 1
			if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current)
		},
		[],
	)

	return { error, text: appendTranslation(committed, draft) }
}
