import { createHash } from 'node:crypto'

import { getNativeTranslationCode, isTargetLanguageCode } from '@/lib/languages'

export const runtime = 'nodejs'

type SessionRequest = {
	safetyIdentifier?: unknown
	targetLanguage?: unknown
}

function hashSafetyIdentifier(value: unknown): string | null {
	if (typeof value !== 'string' || value.length < 8 || value.length > 128) return null
	return createHash('sha256').update(value).digest('hex')
}

export async function POST(request: Request) {
	const apiKey = process.env.OPENAI_API_KEY
	if (!apiKey) {
		return Response.json({ error: 'OPENAI_API_KEY is not configured.' }, { status: 500 })
	}

	let body: SessionRequest
	try {
		body = (await request.json()) as SessionRequest
	} catch {
		return Response.json({ error: 'Invalid JSON body.' }, { status: 400 })
	}

	if (!isTargetLanguageCode(body.targetLanguage)) {
		return Response.json({ error: 'Unsupported target language.' }, { status: 400 })
	}

	const safetyIdentifier = hashSafetyIdentifier(body.safetyIdentifier)
	const targetLanguage = getNativeTranslationCode(body.targetLanguage)
	const response = await fetch('https://api.openai.com/v1/realtime/translations/client_secrets', {
		body: JSON.stringify({
			session: {
				audio: {
					input: {
						noise_reduction: { type: 'far_field' },
						transcription: { model: 'gpt-realtime-whisper' },
					},
					output: { language: targetLanguage },
				},
				model: 'gpt-realtime-translate',
			},
		}),
		headers: {
			Authorization: `Bearer ${apiKey}`,
			'Content-Type': 'application/json',
			...(safetyIdentifier ? { 'OpenAI-Safety-Identifier': safetyIdentifier } : {}),
		},
		method: 'POST',
		signal: request.signal,
	})

	const payload = await response.text()
	return new Response(payload, {
		headers: {
			'Cache-Control': 'no-store',
			'Content-Type': response.headers.get('content-type') ?? 'application/json',
		},
		status: response.status,
	})
}
