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

			try {
				const safetyIdentifier = getClientId()
				const secretResponse = await fetch('/api/session', {
					body: JSON.stringify({ safetyIdentifier, targetLanguage }),
					headers: { 'Content-Type': 'application/json' },
					method: 'POST',
				})

				if (!secretResponse.ok) throw new Error(await secretResponse.text())
				const secretPayload = (await secretResponse.json()) as ClientSecret
				if (typeof secretPayload.value !== 'string') {
					throw new Error('OpenAI did not return a client secret.')
				}

				localStream = await navigator.mediaDevices.getUserMedia({
					audio: {
						autoGainControl: true,
						echoCancellation: true,
						noiseSuppression: true,
					},
				})

				if (generation !== generationRef.current) {
					for (const track of localStream.getTracks()) track.stop()
					return
				}

				mediaStreamRef.current = localStream
				peer = new RTCPeerConnection()
				peerRef.current = peer
				for (const track of localStream.getAudioTracks()) peer.addTrack(track, localStream)

				const dataChannel = peer.createDataChannel('oai-events')
				dataChannelRef.current = dataChannel
				dataChannel.addEventListener('open', () => {
					if (generation === generationRef.current) setConnectionState('listening')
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
						setError(
							typeof message === 'string' ? message : 'The translation session reported an error.',
						)
					}
				})

				peer.addEventListener('connectionstatechange', () => {
					if (generation !== generationRef.current) return
					if (peer?.connectionState === 'connected') setConnectionState('listening')
					if (peer?.connectionState === 'failed' || peer?.connectionState === 'disconnected') {
						setError('The live connection was interrupted.')
						setConnectionState('error')
					}
				})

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

				if (!callResponse.ok) throw new Error(await callResponse.text())
				if (generation !== generationRef.current) return

				await peer.setRemoteDescription({
					sdp: await callResponse.text(),
					type: 'answer',
				})
			} catch (cause) {
				if (generation !== generationRef.current) return
				peer?.close()
				for (const track of localStream?.getTracks() ?? []) track.stop()
				const message = cause instanceof Error ? cause.message : 'Lilac could not start listening.'
				setError(message)
				setConnectionState('error')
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
