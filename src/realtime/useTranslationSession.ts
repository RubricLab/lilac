'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { TargetLanguageCode } from '@/lib/languages'
import type { TranscriptDelta } from '@/realtime/transcript'

export type TranslationConnectionState = 'idle' | 'connecting' | 'listening' | 'error'

type TranslationEvent = {
	delta?: unknown
	elapsed_ms?: unknown
	error?: { message?: unknown }
	type?: unknown
}

type ClientSecret = {
	value?: unknown
}

const clientIdStorageKey = 'lilac.client-id'
const connectionTimeoutMs = 15_000
const closeTimeoutMs = 10_000

function getClientId(): string {
	const existing = window.localStorage.getItem(clientIdStorageKey)
	if (existing) return existing

	const next = window.crypto.randomUUID()
	window.localStorage.setItem(clientIdStorageKey, next)
	return next
}

function toTranscriptDelta(event: TranslationEvent): TranscriptDelta {
	return {
		elapsedMs:
			typeof event.elapsed_ms === 'number' && Number.isFinite(event.elapsed_ms)
				? Math.max(0, event.elapsed_ms)
				: null,
		text: event.delta as string,
	}
}

export function useTranslationSession() {
	const [connectionState, setConnectionState] = useState<TranslationConnectionState>('idle')
	const [error, setError] = useState<string | null>(null)
	const [sourceDeltas, setSourceDeltas] = useState<TranscriptDelta[]>([])
	const [targetDeltas, setTargetDeltas] = useState<TranscriptDelta[]>([])
	const [sessionId, setSessionId] = useState(0)
	const dataChannelRef = useRef<RTCDataChannel | null>(null)
	const mediaStreamRef = useRef<MediaStream | null>(null)
	const peerRef = useRef<RTCPeerConnection | null>(null)
	const generationRef = useRef(0)
	const closingRef = useRef(false)
	const closeTimerRef = useRef<number | null>(null)
	const sourceTranscript = useMemo(
		() => sourceDeltas.map(({ text }) => text).join(''),
		[sourceDeltas],
	)
	const targetTranscript = useMemo(
		() => targetDeltas.map(({ text }) => text).join(''),
		[targetDeltas],
	)

	const releaseConnection = useCallback(() => {
		if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
		closeTimerRef.current = null
		dataChannelRef.current?.close()
		dataChannelRef.current = null
		peerRef.current?.close()
		peerRef.current = null
		for (const track of mediaStreamRef.current?.getTracks() ?? []) track.stop()
		mediaStreamRef.current = null
	}, [])

	const stop = useCallback(() => {
		if (closingRef.current) return

		const dataChannel = dataChannelRef.current
		for (const track of mediaStreamRef.current?.getTracks() ?? []) track.stop()
		mediaStreamRef.current = null
		setError(null)
		setConnectionState('idle')

		if (dataChannel?.readyState !== 'open') {
			generationRef.current += 1
			releaseConnection()
			return
		}

		closingRef.current = true
		try {
			dataChannel.send(JSON.stringify({ type: 'session.close' }))
		} catch {
			generationRef.current += 1
			releaseConnection()
			return
		}
		closeTimerRef.current = window.setTimeout(() => {
			if (dataChannel !== dataChannelRef.current) return
			generationRef.current += 1
			releaseConnection()
		}, closeTimeoutMs)
	}, [releaseConnection])

	const start = useCallback(
		async (targetLanguage: TargetLanguageCode) => {
			generationRef.current += 1
			const generation = generationRef.current
			releaseConnection()
			closingRef.current = false
			setConnectionState('connecting')
			setError(null)
			setSourceDeltas([])
			setTargetDeltas([])
			setSessionId((current) => current + 1)

			let localStream: MediaStream | null = null
			let peer: RTCPeerConnection | null = null
			let connectionTimer: number | null = null

			const fail = (message: string) => {
				if (generation !== generationRef.current) return
				generationRef.current += 1
				if (connectionTimer !== null) window.clearTimeout(connectionTimer)
				releaseConnection()
				setError(message)
				setConnectionState('error')
			}

			try {
				localStream = await navigator.mediaDevices.getUserMedia({ audio: true })

				if (generation !== generationRef.current) {
					for (const track of localStream.getTracks()) track.stop()
					return
				}

				mediaStreamRef.current = localStream

				const secretResponse = await fetch('/api/session', {
					body: JSON.stringify({ safetyIdentifier: getClientId(), targetLanguage }),
					headers: { 'Content-Type': 'application/json' },
					method: 'POST',
				})

				if (!secretResponse.ok) throw new Error('Lilac could not open a translation session.')
				const secretPayload = (await secretResponse.json()) as ClientSecret
				if (typeof secretPayload.value !== 'string') {
					throw new Error('Lilac could not open a translation session.')
				}
				if (generation !== generationRef.current) return

				peer = new RTCPeerConnection()
				peerRef.current = peer
				for (const track of localStream.getAudioTracks()) peer.addTrack(track, localStream)

				const dataChannel = peer.createDataChannel('oai-events')
				dataChannelRef.current = dataChannel
				dataChannel.addEventListener('open', () => {
					if (generation !== generationRef.current) return
					if (connectionTimer !== null) window.clearTimeout(connectionTimer)
					setConnectionState('listening')
				})
				dataChannel.addEventListener('error', () => {
					if (closingRef.current) return
					fail('The live connection ended. Tap to reconnect.')
				})
				dataChannel.addEventListener('close', () => {
					if (closingRef.current) return
					fail('The live connection ended. Tap to reconnect.')
				})
				dataChannel.addEventListener('message', (event) => {
					if (generation !== generationRef.current || typeof event.data !== 'string') return

					let payload: TranslationEvent
					try {
						payload = JSON.parse(event.data) as TranslationEvent
					} catch {
						return
					}

					if (
						payload.type === 'session.input_transcript.delta' &&
						typeof payload.delta === 'string'
					) {
						setSourceDeltas((current) => [...current, toTranscriptDelta(payload)])
					}

					if (
						payload.type === 'session.output_transcript.delta' &&
						typeof payload.delta === 'string'
					) {
						setTargetDeltas((current) => [...current, toTranscriptDelta(payload)])
					}

					if (payload.type === 'error') {
						const message = payload.error?.message
						console.warn(
							typeof message === 'string' ? message : 'The translation session reported an error.',
						)
					}

					if (payload.type === 'session.closed' && closingRef.current) {
						generationRef.current += 1
						releaseConnection()
					}
				})

				peer.addEventListener('connectionstatechange', () => {
					if (generation !== generationRef.current) return
					if (peer?.connectionState === 'failed')
						fail('The live connection ended. Tap to reconnect.')
				})
				connectionTimer = window.setTimeout(
					() => fail('The connection timed out. Tap to try again.'),
					connectionTimeoutMs,
				)

				const offer = await peer.createOffer()
				await peer.setLocalDescription(offer)
				const callResponse = await fetch('https://api.openai.com/v1/realtime/translations/calls', {
					body: offer.sdp,
					headers: {
						Authorization: `Bearer ${secretPayload.value}`,
						'Content-Type': 'application/sdp',
					},
					method: 'POST',
				})

				if (!callResponse.ok) throw new Error('Lilac could not open a translation session.')
				if (generation !== generationRef.current) return

				await peer.setRemoteDescription({
					sdp: await callResponse.text(),
					type: 'answer',
				})
			} catch (cause) {
				if (generation !== generationRef.current) return
				const denied = cause instanceof DOMException && cause.name === 'NotAllowedError'
				fail(
					denied
						? 'Allow microphone access, then try again.'
						: cause instanceof Error
							? cause.message
							: 'Lilac could not start listening.',
				)
			}
		},
		[releaseConnection],
	)

	useEffect(
		() => () => {
			generationRef.current += 1
			releaseConnection()
		},
		[releaseConnection],
	)

	return {
		connectionState,
		error,
		sessionId,
		sourceDeltas,
		sourceTranscript,
		start,
		stop,
		targetDeltas,
		targetTranscript,
	}
}
