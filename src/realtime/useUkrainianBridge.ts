'use client'

import { useEffect, useRef, useState } from 'react'

const idleCommitDelayMs = 520
const retryDelayMs = 1_500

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

function clearTimer(timer: { current: number | null }) {
	if (timer.current !== null) window.clearTimeout(timer.current)
	timer.current = null
}

export function useUkrainianBridge(russian: string, enabled: boolean, resetKey: number) {
	const [committed, setCommitted] = useState('')
	const [draft, setDraft] = useState('')
	const [error, setError] = useState<string | null>(null)
	const sourceRef = useRef('')
	const cursorRef = useRef(0)
	const committedRef = useRef('')
	const busyRef = useRef(false)
	const generationRef = useRef(0)
	const lastInputAtRef = useRef(0)
	const timerRef = useRef<number | null>(null)
	const abortRef = useRef<AbortController | null>(null)

	const translateRef = useRef<() => Promise<void>>(async () => {})
	translateRef.current = async () => {
		if (!enabled || busyRef.current) return

		const source = sourceRef.current
		const start = cursorRef.current
		const end = source.length
		const current = source.slice(start, end)
		if (!current.trim()) return

		const generation = generationRef.current
		const controller = new AbortController()
		busyRef.current = true
		abortRef.current = controller
		setError(null)

		let nextDraft = ''
		let completed = false
		try {
			const response = await fetch('/api/ukrainian', {
				body: JSON.stringify({
					current,
					previousRussian: source.slice(Math.max(0, start - 600), start),
					previousUkrainian: committedRef.current.slice(-600),
					safetyIdentifier: getClientId(),
				}),
				headers: { 'Content-Type': 'application/json' },
				method: 'POST',
				signal: controller.signal,
			})

			if (!response.ok || !response.body) throw new Error('Ukrainian text is delayed.')

			const reader = response.body.getReader()
			const decoder = new TextDecoder()
			while (true) {
				const { done, value } = await reader.read()
				if (done) break
				nextDraft += decoder.decode(value, { stream: true })
				if (generation !== generationRef.current) return
				setDraft(nextDraft)
			}

			nextDraft += decoder.decode()
			if (generation !== generationRef.current) return
			if (!nextDraft.trim()) throw new Error('Ukrainian text is delayed.')

			const nextCommitted = appendTranslation(committedRef.current, nextDraft)
			committedRef.current = nextCommitted
			cursorRef.current = end
			setCommitted(nextCommitted)
			setDraft('')
			completed = true
		} catch (cause) {
			if (
				generation === generationRef.current &&
				!(cause instanceof DOMException && cause.name === 'AbortError')
			) {
				setError('Ukrainian text is delayed.')
			}
		} finally {
			if (generation === generationRef.current) {
				busyRef.current = false
				abortRef.current = null
				const remaining = sourceRef.current.slice(cursorRef.current)
				if (remaining.trim()) {
					const idleDelay = Math.max(0, idleCommitDelayMs - (Date.now() - lastInputAtRef.current))
					clearTimer(timerRef)
					timerRef.current = window.setTimeout(
						() => void translateRef.current(),
						completed && endsAtStrongBoundary(remaining) ? 0 : completed ? idleDelay : retryDelayMs,
					)
				}
			}
		}
	}

	useEffect(() => {
		void resetKey
		generationRef.current += 1
		abortRef.current?.abort()
		clearTimer(timerRef)
		sourceRef.current = ''
		cursorRef.current = 0
		committedRef.current = ''
		busyRef.current = false
		setCommitted('')
		setDraft('')
		setError(null)
	}, [resetKey])

	useEffect(() => {
		if (enabled) return
		generationRef.current += 1
		abortRef.current?.abort()
		clearTimer(timerRef)
		busyRef.current = false
	}, [enabled])

	useEffect(() => {
		sourceRef.current = russian
		if (!enabled || !russian.trim()) return

		lastInputAtRef.current = Date.now()
		const pending = russian.slice(cursorRef.current)
		clearTimer(timerRef)
		timerRef.current = window.setTimeout(
			() => void translateRef.current(),
			endsAtStrongBoundary(pending) ? 0 : idleCommitDelayMs,
		)
	}, [enabled, russian])

	useEffect(
		() => () => {
			generationRef.current += 1
			abortRef.current?.abort()
			clearTimer(timerRef)
		},
		[],
	)

	return { error, text: appendTranslation(committed, draft) }
}
