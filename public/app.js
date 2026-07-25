const $ = (id) => document.getElementById(id);
const els = {
  model: $('model'), voice: $('voice'), text: $('text'), format: $('format'),
  rate: $('rate'), rateField: $('rate-field'), speed: $('speed'), speedOut: $('speed-out'),
  go: $('go'), meta: $('meta'), error: $('error'), results: $('results'), clips: $('clips'),
};

const DEFAULT_MODEL = 'qwen/qwen-audio-3.0-tts-flash';
let models = [];

function showError(message) {
  els.error.textContent = message || '';
  els.error.hidden = !message;
}

function currentModel() {
  return models.find((m) => m.id === els.model.value);
}

function updateMeta() {
  const chars = els.text.value.length;
  const cost = chars * (currentModel()?.pricePerChar ?? 0);
  els.meta.textContent = `${chars} chars · est. $${cost.toFixed(4)}`;
}

function fillVoices() {
  const voices = currentModel()?.voices ?? [];
  els.voice.innerHTML = voices.length
    ? voices.map((v) => `<option value="${v}">${v}</option>`).join('')
    : '<option value="">no voices listed</option>';
  els.voice.disabled = voices.length === 0;
}

async function loadModels() {
  const res = await fetch('/api/models');
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not load models');

  // Put the model under test first, keep the rest as comparison options.
  models = data.models.sort((a, b) =>
    (b.id === DEFAULT_MODEL) - (a.id === DEFAULT_MODEL) || a.name.localeCompare(b.name));

  els.model.innerHTML = models
    .map((m) => `<option value="${m.id}">${m.name}</option>`).join('');
  if (models.some((m) => m.id === DEFAULT_MODEL)) els.model.value = DEFAULT_MODEL;
  fillVoices();
  updateMeta();
}

// Raw PCM can't go straight into <audio>; wrap it in a RIFF/WAVE header.
// The endpoint returns 16-bit mono little-endian, so sample rate is the only unknown.
function pcmToWav(pcm, sampleRate) {
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const str = (offset, s) => [...s].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));

  str(0, 'RIFF');
  view.setUint32(4, 36 + pcm.byteLength, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  view.setUint32(16, 16, true);           // PCM chunk size
  view.setUint16(20, 1, true);            // format: PCM
  view.setUint16(22, 1, true);            // channels: mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate (mono, 2 bytes/sample)
  view.setUint16(32, 2, true);            // block align
  view.setUint16(34, 16, true);           // bits per sample
  str(36, 'data');
  view.setUint32(40, pcm.byteLength, true);

  return new Blob([header, pcm], { type: 'audio/wav' });
}

function addClip({ url, ext, said, voice, model, latency, bytes }) {
  const stamp = new Date().toLocaleTimeString();
  const li = document.createElement('li');
  li.innerHTML = `
    <div class="line">
      <strong>${voice}</strong>
      <span class="meta">${model} · ${latency} ms · ${(bytes / 1024).toFixed(1)} KB · ${stamp}</span>
    </div>
    <div class="said">${said.length > 120 ? `${said.slice(0, 120)}…` : said}</div>
    <audio controls src="${url}"></audio>
    <a href="${url}" download="tts-${Date.now()}.${ext}">Download .${ext}</a>`;
  els.clips.prepend(li);
  els.results.hidden = false;
  li.querySelector('audio').play().catch(() => { /* autoplay blocked; user can hit play */ });
}

async function generate() {
  const input = els.text.value.trim();
  if (!input) return showError('Enter some text first.');

  showError('');
  els.go.disabled = true;
  els.go.textContent = 'Generating…';

  try {
    const format = els.format.value;
    const res = await fetch('/api/speech', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: els.model.value,
        voice: els.voice.value,
        input,
        response_format: format,
        speed: Number(els.speed.value),
      }),
    });

    if (!res.ok) {
      const { error } = await res.json().catch(() => ({ error: `Request failed (${res.status})` }));
      throw new Error(error);
    }

    const buffer = await res.arrayBuffer();
    const isPcm = format === 'pcm';
    const blob = isPcm
      ? pcmToWav(buffer, Number(els.rate.value))
      : new Blob([buffer], { type: 'audio/mpeg' });

    addClip({
      url: URL.createObjectURL(blob),
      ext: isPcm ? 'wav' : 'mp3',
      said: input,
      voice: els.voice.value,
      model: els.model.value,
      latency: res.headers.get('x-latency-ms') ?? '?',
      bytes: buffer.byteLength,
    });
  } catch (err) {
    showError(err.message);
  } finally {
    els.go.disabled = false;
    els.go.textContent = 'Generate speech';
  }
}

els.model.addEventListener('change', () => { fillVoices(); updateMeta(); });
els.text.addEventListener('input', updateMeta);
els.format.addEventListener('change', () => { els.rateField.hidden = els.format.value !== 'pcm'; });
els.speed.addEventListener('input', () => { els.speedOut.textContent = `${Number(els.speed.value).toFixed(2)}×`; });
els.go.addEventListener('click', generate);
els.text.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') generate();
});

loadModels().catch((err) => showError(err.message));
