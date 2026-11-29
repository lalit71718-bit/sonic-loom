'use strict';

// Speech to text through Groq's hosted Whisper model. Whisper works out the spoken language itself
// (Hindi, English and other Indian languages), so the user never has to choose one.
// Needs GROQ_API_KEY in the environment. Without it the app uses the browser's own voice input.

const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const MODEL = process.env.GROQ_STT_MODEL || 'whisper-large-v3-turbo';

const EXTENSIONS = { webm: 'webm', ogg: 'ogg', mp4: 'mp4', mpeg: 'mp3', wav: 'wav', flac: 'flac', m4a: 'm4a' };

function speechEnabled() {
  return Boolean(process.env.GROQ_API_KEY);
}

// Picks a file name ending that matches the audio type, because the service reads the extension.
function fileNameFor(mimeType) {
  const type = String(mimeType || '').split(';')[0].split('/')[1] || 'webm';
  return `speech.${EXTENSIONS[type] || 'webm'}`;
}

async function transcribe(audio, mimeType = 'audio/webm') {
  const key = process.env.GROQ_API_KEY;
  if (!key) {
    const err = new Error('Server speech is not set up.');
    err.code = 'NO_KEY';
    throw err;
  }

  const form = new FormData();
  form.append('file', new Blob([audio], { type: mimeType }), fileNameFor(mimeType));
  form.append('model', MODEL);
  form.append('response_format', 'verbose_json'); // includes the detected language

  let res;
  try {
    res = await fetch(GROQ_URL, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
  } catch {
    const err = new Error('Could not reach the speech service. Check the internet connection.');
    err.code = 'UNREACHABLE';
    throw err;
  }
  if (!res.ok) {
    const err = new Error(`Speech service returned an error (${res.status}). Try again or type the command.`);
    err.code = 'UPSTREAM';
    throw err;
  }

  const data = await res.json();
  return { text: String(data.text || '').trim(), language: data.language || null };
}

module.exports = { speechEnabled, transcribe, fileNameFor };
