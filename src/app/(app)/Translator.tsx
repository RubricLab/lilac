'use client'

import { type ChangeEvent, useEffect, useMemo, useRef, useState } from 'react'

import {
	getTargetLanguage,
	isTargetLanguageCode,
	type TargetLanguageCode,
	targetLanguages,
} from '@/lib/languages'
import { useTranslationSession } from '@/realtime/useTranslationSession'
import { useUkrainianBridge } from '@/realtime/useUkrainianBridge'

const languageStorageKey = 'lilac.target-language'

type TranscriptSegment = {
	id: number
	text: string
}

function segmentTranscript(text: string, locale?: string): TranscriptSegment[] {
	if (!text.trim()) return []
	return Array.from(
		new Intl.Segmenter(locale, { granularity: 'sentence' }).segment(text),
		({ index, segment }) => ({ id: index, text: segment.trim() }),
	).filter(({ text: segment }) => segment.length > 0)
}

function getInitialTargetLanguage(): TargetLanguageCode {
	if (typeof window === 'undefined') return 'en'
	const stored = window.localStorage.getItem(languageStorageKey)
	return isTargetLanguageCode(stored) ? stored : 'en'
}

export default function Translator() {
	const [targetLanguage, setTargetLanguage] = useState<TargetLanguageCode>('en')
	const [hasRestoredLanguage, setHasRestoredLanguage] = useState(false)
	const transcriptRef = useRef<HTMLDivElement | null>(null)
	const followsTranscriptRef = useRef(true)
	const session = useTranslationSession()
	const isUkrainian = targetLanguage === 'uk'
	const ukrainian = useUkrainianBridge(
		session.targetTranscript,
		isUkrainian && session.connectionState !== 'idle',
		session.sessionId,
	)
	const targetText = isUkrainian ? ukrainian.text : session.targetTranscript
	const targetSegments = useMemo(
		() => segmentTranscript(targetText, targetLanguage),
		[targetLanguage, targetText],
	)
	const sourceSegments = useMemo(
		() => segmentTranscript(session.sourceTranscript),
		[session.sourceTranscript],
	)
	const selectedLanguage = getTargetLanguage(targetLanguage)
	const isActive =
		session.connectionState === 'connecting' || session.connectionState === 'listening'
	const transcriptLength = targetText.length + session.sourceTranscript.length

	useEffect(() => {
		setTargetLanguage(getInitialTargetLanguage())
		setHasRestoredLanguage(true)
	}, [])

	useEffect(() => {
		if (!hasRestoredLanguage) return
		window.localStorage.setItem(languageStorageKey, targetLanguage)
	}, [hasRestoredLanguage, targetLanguage])

	useEffect(() => {
		void transcriptLength
		const element = transcriptRef.current
		if (!element || !followsTranscriptRef.current) return
		element.scrollTop = element.scrollHeight
	}, [transcriptLength])

	useEffect(() => {
		void session.sessionId
		followsTranscriptRef.current = true
	}, [session.sessionId])

	const handleTranscriptScroll = () => {
		const element = transcriptRef.current
		if (!element) return
		followsTranscriptRef.current =
			element.scrollHeight - element.scrollTop - element.clientHeight < 48
	}

	const status = useMemo(() => {
		if (session.connectionState === 'connecting') return 'Connecting'
		if (session.connectionState === 'listening' && ukrainian.error) return 'Ukrainian text delayed'
		if (session.connectionState === 'listening') return 'Listening'
		if (session.connectionState === 'error') return 'Connection unavailable'
		return 'Microphone off'
	}, [session.connectionState, ukrainian.error])

	const placeholder = useMemo(() => {
		if (session.connectionState === 'connecting') return 'Opening a live translation…'
		if (session.connectionState === 'listening' && session.sourceTranscript) return 'Translating…'
		if (session.connectionState === 'listening') return 'Start speaking.'
		if (session.connectionState === 'error') return 'Lilac could not start listening.'
		return 'Speak. Lilac translates.'
	}, [session.connectionState, session.sourceTranscript])

	const handleLanguageChange = (event: ChangeEvent<HTMLSelectElement>) => {
		const next = event.target.value
		if (!isTargetLanguageCode(next)) return
		setTargetLanguage(next)
		if (isActive) void session.start(next)
	}

	const toggleSession = () => {
		if (isActive) session.stop()
		else void session.start(targetLanguage)
	}

	return (
		<main className="shell">
			<header className="topbar">
				<a className="wordmark" href="/" aria-label="Lilac home">
					Lilac
				</a>
				<label className="language-picker">
					<span className="visually-hidden">Target language</span>
					<span className="language-prefix" aria-hidden="true">
						to
					</span>
					<select value={targetLanguage} onChange={handleLanguageChange}>
						{targetLanguages.map((language) => (
							<option key={language.code} value={language.code}>
								{language.name}
							</option>
						))}
					</select>
					<svg aria-hidden="true" viewBox="0 0 10 6">
						<path d="m1 1 4 4 4-4" />
					</svg>
				</label>
			</header>

			<section
				ref={transcriptRef}
				className="transcript"
				aria-label="Live translation"
				onScroll={handleTranscriptScroll}
			>
				<div className="transcript-inner">
					{targetSegments.length ? (
						<div className="target-text" lang={targetLanguage} role="log" aria-live="polite">
							{targetSegments.map((segment, index) => (
								<p className="target-segment" key={segment.id}>
									{segment.text}
									{session.connectionState === 'listening' &&
									index === targetSegments.length - 1 ? (
										<span className="stream-caret" aria-hidden="true" />
									) : null}
								</p>
							))}
						</div>
					) : (
						<p className="target-placeholder">{placeholder}</p>
					)}
					{sourceSegments.length ? (
						<section className="source-text" aria-label="Original transcript">
							{sourceSegments.map((segment) => (
								<p key={segment.id}>{segment.text}</p>
							))}
						</section>
					) : null}
					{session.error ? (
						<p className="error-text" role="alert">
							{session.error}
						</p>
					) : null}
				</div>
			</section>

			<footer className="controls">
				<div className="status" role="status">
					<span className={`status-dot ${session.connectionState}`} aria-hidden="true" />
					{status}
					{isUkrainian ? <span className="bridge-note">via Russian</span> : null}
				</div>
				<button className="session-button" type="button" onClick={toggleSession}>
					{isActive ? 'Stop' : `Translate to ${selectedLanguage.name}`}
				</button>
			</footer>
		</main>
	)
}
