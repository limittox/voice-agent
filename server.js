// Minimal zero-dependency dev server for TTS testing.
// Serves ./public and proxies OpenRouter so the API key never reaches the browser.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT) || 3000;
const OPENROUTER = 'https://openrouter.ai/api/v1';

function loadEnv() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const value = m[2].replace(/^["']|["']$/g, '');
    if (!process.env[m[1]]) process.env[m[1]] = value;
  }
}
loadEnv();

const API_KEY = process.env.OPENROUTER_API_KEY;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// GET /api/models -> the speech-output models plus their supported voices.
async function handleModels(res) {
  const upstream = await fetch(`${OPENROUTER}/models?output_modalities=speech`, {
    headers: API_KEY ? { authorization: `Bearer ${API_KEY}` } : {},
  });
  if (!upstream.ok) {
    return json(res, upstream.status, { error: `models request failed: ${await upstream.text()}` });
  }
  const { data = [] } = await upstream.json();
  const models = data.map((m) => ({
    id: m.id,
    name: m.name,
    voices: m.supported_voices || [],
    pricePerChar: Number(m.pricing?.prompt) || 0,
    params: m.supported_parameters || [],
  }));
  json(res, 200, { models });
}

// POST /api/speech -> raw audio bytes straight back to the page.
async function handleSpeech(req, res) {
  if (!API_KEY) {
    return json(res, 500, { error: 'OPENROUTER_API_KEY is not set. Copy .env.example to .env and add your key.' });
  }

  let payload;
  try {
    payload = JSON.parse(await readBody(req));
  } catch {
    return json(res, 400, { error: 'Invalid JSON body' });
  }

  const { model, input, voice, response_format = 'mp3', speed } = payload;
  if (!model || !input || !voice) {
    return json(res, 400, { error: 'model, input and voice are all required' });
  }

  const body = { model, input, voice, response_format };
  if (typeof speed === 'number' && speed !== 1) body.speed = speed;

  const started = Date.now();
  const upstream = await fetch(`${OPENROUTER}/audio/speech`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${API_KEY}`,
      'content-type': 'application/json',
      'http-referer': `http://localhost:${PORT}`,
      'x-title': 'TTS Test Bench',
    },
    body: JSON.stringify(body),
  });

  if (!upstream.ok) {
    const text = await upstream.text();
    let message = text;
    try {
      message = JSON.parse(text).error?.message ?? text;
    } catch {
      /* upstream sent a non-JSON error; use it as-is */
    }
    return json(res, upstream.status, { error: message });
  }

  const audio = Buffer.from(await upstream.arrayBuffer());
  res.writeHead(200, {
    'content-type': upstream.headers.get('content-type') || 'application/octet-stream',
    'content-length': audio.length,
    'x-latency-ms': String(Date.now() - started),
    'x-generation-id': upstream.headers.get('x-generation-id') || '',
  });
  res.end(audio);
}

function serveStatic(req, res) {
  const urlPath = new URL(req.url, 'http://localhost').pathname;
  const rel = urlPath === '/' ? 'index.html' : urlPath.slice(1);
  const publicDir = path.join(__dirname, 'public');
  const file = path.join(publicDir, rel);

  // Keep requests inside ./public
  if (!file.startsWith(publicDir)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
      return;
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/api/models') return await handleModels(res);
    if (req.method === 'POST' && req.url === '/api/speech') return await handleSpeech(req, res);
    return serveStatic(req, res);
  } catch (err) {
    json(res, 500, { error: err.message });
  }
});

server.listen(PORT, () => {
  console.log(`\n  TTS test bench  ->  http://localhost:${PORT}`);
  if (!API_KEY) console.log('  ! OPENROUTER_API_KEY not set - copy .env.example to .env first\n');
  else console.log('');
});
