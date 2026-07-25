# tts-demo

Text-to-speech testing ground for a voice agent demo.

A small local page for trying out OpenRouter TTS models — currently pointed at
[`qwen/qwen-audio-3.0-tts-flash`](https://openrouter.ai/qwen/qwen-audio-3.0-tts-flash) — before
committing to one for the agent. Type text, pick a voice, hear it back, and see per-request
latency, size and estimated cost.

## Setup

Copy the example env file and add your key from https://openrouter.ai/keys:

```bash
cp .env.example .env
```

On PowerShell:

```bash
Copy-Item .env.example .env
```

Then start it:

```bash
node server.js
```

Open http://localhost:3000. Requires Node 18+ (uses built-in `fetch`); there are no dependencies
to install.

## How it works

- `server.js` — zero-dependency Node server. Serves `public/` and proxies two routes so the API
  key stays server-side: `GET /api/models` (speech models + their voices) and `POST /api/speech`
  (forwards to `https://openrouter.ai/api/v1/audio/speech` and streams the audio back).
- `public/` — the test page. Model and voice lists are pulled live from the models API, so every
  speech model OpenRouter offers shows up in the dropdown for A/B comparison.

Each generation is listed with its latency, payload size and character cost, and stays on the page
so clips can be replayed and compared. `Ctrl+Enter` in the textarea generates.

## Notes

- `qwen/qwen-audio-3.0-tts-flash` exposes two voices: `loongjohn` and `longanhuan_v3.6`. It bills
  per input character ($15 / 1M chars).
- Measured latency: ~2.3 s for a 22-character line. Worth re-checking with longer input before
  designing turn-taking around it — if it holds, the agent will need streaming rather than
  waiting on a complete clip.
- `mp3` plays directly. `pcm` returns headerless 16-bit mono audio, so the page wraps it in a WAV
  header client-side. The 24 kHz default is an assumption, not documented — if PCM sounds sped up
  or slowed, change the sample rate dropdown.
- `speed` is only honoured by some providers; it is dropped from the request when left at 1.0.
