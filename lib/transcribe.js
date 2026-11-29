'use strict';

// Speech to text, multilingual. The language is detected by the model itself (Hindi, English and other
// Indian languages), so the shopkeeper never picks one.
//
// Providers are tried in order. If one is missing a key, or hits its free-tier limit or fails,
// the next one is tried. With no keys at all, the app uses the browser's own voice instead.
//   1. Groq   (GROQ_API_KEY)   Whisper model
//   2. Gemini (GEMINI_API_KEY) Gemini transcription model

const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const GROQ_MODEL = process.env.GROQ_STT_MODEL || 'whisper-large-v3-turbo';

const GEMINI_MODEL = process.env.GEMINI_STT_MODEL || 'gemini-3.5-transcribe';
const GEMINI_URL = (model) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

// Hint for the speech model: the shop's everyday words and phrases, written in Roman letters.
// It helps the model spell Hindi shop words correctly and keeps the output in a form the parser understands.
const SHOP_HINT =
  'Shop khata in Hinglish, written in Roman letters: teen chai, do samosa, 150 rupaye. ' +
  'Ramesh ko 200 udhaar. Ramesh ne 50 diye. Ramesh ka baaki kitna hai. aaj kitna becha. last wali cancel karo.';

const EXTENSIONS ={ webm: 'webm', ogg: 'ogg', mp4: 'mp4', mpeg: 'mp3', wav: 'wav', flac: 'flac', m4a: 'm4a' };

function fail(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

// Providers that have a key set, in the order they are tried.
function enabledProviders() {
  const list = [];
  if (process.env.GROQ_API_KEY) list.push('groq');
  if (process.env.GEMINI_API_KEY) list.push('gemini');
  return list;
}

function speechEnabled() {
  return enabledProviders().length > 0;
}

// Picks a file name ending that matches the audio type, because the service reads the extension.
function fileNameFor(mimeType) {
  const type = String(mimeType || '').split(';')[0].split('/')[1] || 'webm';
  return `speech.${EXTENSIONS[type] || 'webm'}`;
}

async function viaGroq(audio, mimeType) {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: mimeType }), fileNameFor(mimeType));
  form.append('model', GROQ_MODEL);
  form.append('response_format', 'verbose_json'); // includes the detected language
  form.append('prompt', SHOP_HINT);

  let res;
  try {
    res = await fetch(GROQ_URL, { method: 'POST', headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` }, body: form });
  } catch {
    throw fail('UNREACHABLE', 'Could not reach the Groq speech service.');
  }
  if (res.status === 429) throw fail('LIMIT', 'Groq free limit reached.');
  if (!res.ok) throw fail('UPSTREAM', `Groq returned an error (${res.status}).`);

  const data = await res.json();
  return { text: String(data.text || '').trim(), language: data.language || null, provider: 'groq' };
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

  let res;
  try {
    res = await fetch(GEMINI_URL(GEMINI_MODEL), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify(body),
    });
  } catch {
    throw fail('UNREACHABLE', 'Could not reach the Gemini speech service.');
  }
  if (res.status === 429) throw fail('LIMIT', 'Gemini free limit reached.');
  if (!res.ok) throw fail('UPSTREAM', `Gemini returned an error (${res.status}).`);

  const data = await res.json();
  const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
  return { text, language: null, provider: 'gemini' };
}

const RUNNERS = { groq: viaGroq, gemini: viaGemini };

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
  const err = fail(lastError.code, `${lastError.message} Try again later, or type the command.`);
  throw err;
}

module.exports = { speechEnabled, transcribe, fileNameFor, enabledProviders };
