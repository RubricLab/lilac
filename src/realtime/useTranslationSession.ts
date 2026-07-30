'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import type { TargetLanguageCode } from '@/lib/languages'

export type TranslationConnectionState = 'idle' | 'connecting' | 'listening' | 'error'

type TranslationEvent = {
	delta?: unknown
	error?: { message?: unknown }
	type?: unknown
}

type ClientSecret = {
	value?: unknown
}

const clientIdStorageKey = 'lilac.client-id'
const connectionTimeoutMs = 15_000

function getClientId(): string {
	const existing = window.localStorage.getItem(clientIdStorageKey)
	if (existing) return existing

	const next = window.crypto.randomUUID()
	window.localStorage.setItem(clientIdStorageKey, next)
	return next
}

export function useTranslationSession() {
	const [connectionState, setConnectionState] = useState<TranslationConnectionState>('idle')
	const [error, setError] = useState<string | null>(null)
	const [sourceTranscript, setSourceTranscript] = useState('')
	const [targetTranscript, setTargetTranscript] = useState('')
	const [sessionId, setSessionId] = useState(0)
	const dataChannelRef = useRef<RTCDataChannel | null>(null)
	const mediaStreamRef = useRef<MediaStream | null>(null)
	const peerRef = useRef<RTCPeerConnection | null>(null)
	const generationRef = useRef(0)

	const releaseConnection = useCallback(() => {
		dataChannelRef.current?.close()
		dataChannelRef.current = null
		peerRef.current?.close()
		peerRef.current = null
		for (const track of mediaStreamRef.current?.getTracks() ?? []) track.stop()
		mediaStreamRef.current = null
	}, [])

	const stop = useCallback(() => {
		generationRef.current += 1
		releaseConnection()
		setError(null)
		setConnectionState('idle')
	}, [releaseConnection])

	const start = useCallback(
		async (targetLanguage: TargetLanguageCode) => {
			generationRef.current += 1
			const generation = generationRef.current
			releaseConnection()
			setConnectionState('connecting')
			setError(null)
			setSourceTranscript('')
			setTargetTranscript('')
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
					fail('The live connection ended. Tap to reconnect.')
				})
				dataChannel.addEventListener('close', () => {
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
						setSourceTranscript((current) => current + payload.delta)
					}

					if (
						payload.type === 'session.output_transcript.delta' &&
						typeof payload.delta === 'string'
					) {
						setTargetTranscript((current) => current + payload.delta)
					}

					if (payload.type === 'error') {
						const message = payload.error?.message
						console.warn(
							typeof message === 'string' ? message : 'The translation session reported an error.',
						)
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

	useEffect(() => releaseConnection, [releaseConnection])

	return {
		connectionState,
		error,
		sessionId,
		sourceTranscript,
		start,
		stop,
		targetTranscript,
	}
}
