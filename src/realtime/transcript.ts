export type TranscriptDelta = {
	elapsedMs: number | null
	text: string
}

export type TranscriptPair = {
	id: string
	source: string
	target: string
}

const maximumChunkMs = 7_000
const pairingToleranceMs = 1_800

type TimedDelta = TranscriptDelta & { elapsedMs: number }

type Phrase = {
	endMs: number
	text: string
}

function hasTiming(deltas: TranscriptDelta[]): boolean {
	return deltas.length === 0 || deltas.some(({ elapsedMs }) => elapsedMs !== null)
}

function addTiming(deltas: TranscriptDelta[]): TimedDelta[] {
	let elapsedMs = 0
	return deltas.map((delta) => {
		if (delta.elapsedMs !== null) elapsedMs = Math.max(elapsedMs, delta.elapsedMs)
		return { ...delta, elapsedMs }
	})
}

function toPhrases(deltas: TranscriptDelta[]): Phrase[] {
	const timedDeltas = addTiming(deltas)
	const phrases: Phrase[] = []
	let startedAt = 0
	let text = ''

	for (const delta of timedDeltas) {
		if (!text) startedAt = delta.elapsedMs
		text += delta.text
		if (endsAtBoundary(text) || delta.elapsedMs - startedAt >= maximumChunkMs) {
			phrases.push({ endMs: delta.elapsedMs, text: text.trim() })
			text = ''
		}
	}

	if (text.trim()) {
		const endMs = timedDeltas.at(-1)?.elapsedMs ?? startedAt
		phrases.push({ endMs, text: text.trim() })
	}

	return phrases
}

function getInterpreterLag(source: TranscriptDelta[], target: TranscriptDelta[]): number {
	const sourceStart = source.find(({ elapsedMs }) => elapsedMs !== null)?.elapsedMs ?? 0
	const targetStart = target.find(({ elapsedMs }) => elapsedMs !== null)?.elapsedMs ?? 0
	return Math.max(-4_000, Math.min(6_000, targetStart - sourceStart))
}

function endsAtBoundary(text: string): boolean {
	return /(?:[.!?…]["'»”’)\]}]*|\n)\s*$/u.test(text)
}

function sentenceSegments(text: string, locale?: string): string[] {
	if (!text.trim()) return []
	return Array.from(
		new Intl.Segmenter(locale, { granularity: 'sentence' }).segment(text),
		({ segment }) => segment.trim(),
	).filter(Boolean)
}

export function pairTranscriptText(
	sourceText: string,
	targetText: string,
	targetLocale?: string,
): TranscriptPair[] {
	const source = sentenceSegments(sourceText)
	const target = sentenceSegments(targetText, targetLocale)
	const length = source.length || target.length

	return Array.from({ length }, (_, index) => ({
		id: `sentence-${index}`,
		source: source[index] ?? '',
		target:
			index === length - 1 && target.length > length
				? target.slice(index).join(' ')
				: (target[index] ?? ''),
	}))
}

export function alignTranscript(
	sourceDeltas: TranscriptDelta[],
	targetDeltas: TranscriptDelta[],
	targetLocale?: string,
): TranscriptPair[] {
	const sourceText = sourceDeltas.map(({ text }) => text).join('')
	const targetText = targetDeltas.map(({ text }) => text).join('')
	if (!hasTiming(sourceDeltas) || !hasTiming(targetDeltas)) {
		return pairTranscriptText(sourceText, targetText, targetLocale)
	}

	const source = toPhrases(sourceDeltas)
	const target = toPhrases(targetDeltas)
	const interpreterLag = getInterpreterLag(sourceDeltas, targetDeltas)
	const pairs: TranscriptPair[] = []
	let sourceIndex = 0
	let targetIndex = 0

	const addPair = (sourcePhrases: Phrase[], targetPhrases: Phrase[]) => {
		pairs.push({
			id: `time-${pairs.length}`,
			source: sourcePhrases.map(({ text }) => text).join(' '),
			target: targetPhrases.map(({ text }) => text).join(' '),
		})
	}

	while (sourceIndex < source.length && targetIndex < target.length) {
		const sourcePhrases = [source[sourceIndex]]
		const targetPhrases = [target[targetIndex]]
		sourceIndex += 1
		targetIndex += 1

		while (true) {
			const sourceEnd = sourcePhrases.at(-1)?.endMs ?? 0
			const targetEnd = (targetPhrases.at(-1)?.endMs ?? 0) - interpreterLag
			const difference = sourceEnd - targetEnd
			if (Math.abs(difference) <= pairingToleranceMs) break

			if (difference < 0 && sourceIndex < source.length) {
				sourcePhrases.push(source[sourceIndex])
				sourceIndex += 1
				continue
			}
			if (difference > 0 && targetIndex < target.length) {
				targetPhrases.push(target[targetIndex])
				targetIndex += 1
				continue
			}
			break
		}

		addPair(sourcePhrases, targetPhrases)
	}

	while (sourceIndex < source.length) {
		addPair([source[sourceIndex]], [])
		sourceIndex += 1
	}
	while (targetIndex < target.length) {
		addPair([], [target[targetIndex]])
		targetIndex += 1
	}

	return pairs
}
