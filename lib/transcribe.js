'use strict';

// Speech to text, multilingual. The language is detected automatically (Hindi, English and other
// Indian languages), so the shopkeeper never picks one.
//
// Providers are tried in this order. A provider with no key is skipped. If one is over its free
// limit, out of credit, or fails, the next one is tried:
//   1. Sarvam AI  (SARVAM_API_KEY)  built for Indian languages
//   2. Gemini     (GEMINI_API_KEY)  Google transcription model
//   3. Groq       (GROQ_API_KEY)    Whisper model
// With no keys at all, the app uses the browser's own voice instead.

const SARVAM_URL = 'https://api.sarvam.ai/speech-to-text';
const SARVAM_MODEL = process.env.SARVAM_STT_MODEL || 'saaras:v4';

const GEMINI_MODEL = process.env.GEMINI_STT_MODEL || 'gemini-3.5-transcribe';
const GEMINI_URL = (model) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const GROQ_MODEL = process.env.GROQ_STT_MODEL || 'whisper-large-v3-turbo';

// Shop words the speech model should expect. Helps it spell them correctly.
const SHOP_WORDS = ['chai', 'samosa', 'udhaar', 'baaki', 'rupaye', 'diye', 'becha', 'Ramesh', 'Sita'];
// Written as Roman-letter Hinglish, so the output matches what the parser understands.
const SHOP_HINT =
  'Shop khata in Hinglish, written in Roman letters: teen chai, do samosa, 150 rupaye. ' +
  'Ramesh ko 200 udhaar. Ramesh ne 50 diye. Ramesh ka baaki kitna hai. aaj kitna becha. last wali cancel karo.';

const EXTENSIONS = { webm: 'webm', ogg: 'ogg', mp4: 'mp4', mpeg: 'mp3', wav: 'wav', flac: 'flac', m4a: 'm4a' };

function fail(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

// Providers that have a key set, in the order they are tried.
function enabledProviders() {
  const list = [];
  if (process.env.SARVAM_API_KEY) list.push('sarvam');
  if (process.env.GEMINI_API_KEY) list.push('gemini');
  if (process.env.GROQ_API_KEY) list.push('groq');
  return list;
}

function speechEnabled() {
  return enabledProviders().length > 0;
}

// Picks a file name ending that matches the audio type, because some services read the extension.
function fileNameFor(mimeType) {
  const type = String(mimeType || '').split(';')[0].split('/')[1] || 'webm';
  return `speech.${EXTENSIONS[type] || 'webm'}`;
}

// Reads a provider's response, turning "limit reached" into a code the caller can act on.
function checkStatus(res, name, limitStatuses) {
  if (limitStatuses.includes(res.status)) throw fail('LIMIT', `${name} free limit reached.`);
  if (!res.ok) throw fail('UPSTREAM', `${name} returned an error (${res.status}).`);
}

async function send(name, url, options) {
  try {
    return await fetch(url, options);
  } catch {
    throw fail('UNREACHABLE', `Could not reach ${name}.`);
  }
}

async function viaSarvam(audio, mimeType) {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: mimeType }), fileNameFor(mimeType));
  form.append('model', SARVAM_MODEL);
  form.append('mode', 'transcribe');
  form.append('language_code', 'unknown'); // Sarvam detects the language itself
  form.append('keyterms', JSON.stringify(SHOP_WORDS)); // expected shop words

  const res = await send('Sarvam AI', SARVAM_URL, {
    method: 'POST',
    headers: { 'api-subscription-key': process.env.SARVAM_API_KEY },
    body: form,
  });
  checkStatus(res, 'Sarvam AI', [429, 402]); // 402 = out of credit

  const data = await res.json();
  return { text: String(data.transcript || '').trim(), language: data.language_code || null, provider: 'sarvam' };
}

async function viaGemini(audio, mimeType) {
  const body = {
    contents: [{
      parts: [
        { text: 'Transcribe this audio. Write Hindi words in Roman letters (Hinglish) and numbers as digits, for example: teen chai, do samosa, 150 rupaye. Reply with only the transcript.' },
        { inline_data: { mime_type: mimeType.split(';')[0], data: audio.toString('base64') } },
      ],
    }],
  };

  const res = await send('Gemini', GEMINI_URL(GEMINI_MODEL), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify(body),
  });
  checkStatus(res, 'Gemini', [429]);

  const data = await res.json();
  const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
  return { text, language: null, provider: 'gemini' };
}

async function viaGroq(audio, mimeType) {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: mimeType }), fileNameFor(mimeType));
  form.append('model', GROQ_MODEL);
  form.append('response_format', 'verbose_json'); // includes the detected language
  form.append('prompt', SHOP_HINT);

  const res = await send('Groq', GROQ_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    body: form,
  });
  checkStatus(res, 'Groq', [429]);

  const data = await res.json();
  return { text: String(data.text || '').trim(), language: data.language || null, provider: 'groq' };
}

const RUNNERS = { sarvam: viaSarvam, gemini: viaGemini, groq: viaGroq };

// Tries each provider in turn. Moves on when one is over its limit or fails.
async function transcribe(audio, mimeType = 'audio/webm') {
  const providers = enabledProviders();
  if (providers.length === 0) throw fail('NO_KEY', 'Server speech is not set up.');

  let lastError = null;
  for (const name of providers) {
    try {
      return await RUNNERS[name](audio, mimeType);
    } catch (err) {
      lastError = err;
    }
  }
  throw fail(lastError.code, `${lastError.message} Try again later, or type the command.`);
}

module.exports = { speechEnabled, transcribe, fileNameFor, enabledProviders };
