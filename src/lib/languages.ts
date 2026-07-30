export const targetLanguages = [
	{ code: 'ar', name: 'Arabic' },
	{ code: 'zh', name: 'Chinese' },
	{ code: 'en', name: 'English' },
	{ code: 'fr', name: 'French' },
	{ code: 'de', name: 'German' },
	{ code: 'hi', name: 'Hindi' },
	{ code: 'it', name: 'Italian' },
	{ code: 'ja', name: 'Japanese' },
	{ code: 'ko', name: 'Korean' },
	{ code: 'pt', name: 'Portuguese' },
	{ code: 'ru', name: 'Russian' },
	{ code: 'es', name: 'Spanish' },
	{ code: 'uk', name: 'Ukrainian', via: 'ru' },
] as const

export type TargetLanguage = (typeof targetLanguages)[number]
export type TargetLanguageCode = TargetLanguage['code']

const targetLanguageCodes = new Set<string>(targetLanguages.map((language) => language.code))

export function isTargetLanguageCode(value: unknown): value is TargetLanguageCode {
	return typeof value === 'string' && targetLanguageCodes.has(value)
}

export function getTargetLanguage(code: TargetLanguageCode): TargetLanguage {
	return targetLanguages.find((language) => language.code === code) ?? targetLanguages[2]
}

export function getNativeTranslationCode(
	code: TargetLanguageCode,
): Exclude<TargetLanguageCode, 'uk'> {
	return code === 'uk' ? 'ru' : code
}
