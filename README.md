# Lilac

Live speech translation with one setting and no conversational machinery.

Lilac streams microphone audio over WebRTC to OpenAI's dedicated
`gpt-realtime-translate` endpoint. The translated transcript is the primary UI; the
source-language transcript sits quietly underneath it.

Ukrainian text uses a specialized path because it is not a native output of the realtime
translation model. Lilac requests Russian from the realtime session, then converts a small
rolling draft into Ukrainian with `gpt-5.6-luna`. Draft text may refine while it streams and
commits at punctuation or after a short pause.

## Run locally

```bash
cp .env.example .env.local
npm install
npm run dev
```

Add an OpenAI API key to `.env.local`, then open [localhost:3000](http://localhost:3000).
Microphone access and WebRTC require a secure context outside localhost.

## Commands

```bash
npm run check
npm run build
```

## Stack

- Next.js 16
- React 19
- TypeScript
- OpenAI Realtime Translation over WebRTC
- OpenAI Responses streaming for the Ukrainian bridge

No database, client SDK, state library, animation runtime, or UI kit.
