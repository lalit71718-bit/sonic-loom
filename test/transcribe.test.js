'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { speechEnabled, transcribe, fileNameFor } = require('../lib/transcribe');

test('speech is off when no GROQ_API_KEY is set, so the app still runs without keys', () => {
  const saved = process.env.GROQ_API_KEY;
  delete process.env.GROQ_API_KEY;
  assert.equal(speechEnabled(), false);
  if (saved !== undefined) process.env.GROQ_API_KEY = saved;
});

test('transcribe without a key fails with a clear code instead of calling the service', async () => {
  const saved = process.env.GROQ_API_KEY;
  delete process.env.GROQ_API_KEY;
  await assert.rejects(transcribe(Buffer.from('audio')), (err) => err.code === 'NO_KEY');
  if (saved !== undefined) process.env.GROQ_API_KEY = saved;
});

test('file name extension follows the recorded audio type', () => {
  assert.equal(fileNameFor('audio/webm;codecs=opus'), 'speech.webm');
  assert.equal(fileNameFor('audio/mp4'), 'speech.mp4');
  assert.equal(fileNameFor('audio/ogg'), 'speech.ogg');
  assert.equal(fileNameFor(''), 'speech.webm');
});
