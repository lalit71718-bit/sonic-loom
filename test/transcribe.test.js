'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { speechEnabled, transcribe, fileNameFor, enabledProviders } = require('../lib/transcribe');

const KEYS = ['GROQ_API_KEY', 'GEMINI_API_KEY'];

// Runs a test with the given keys set, then restores the environment and fetch.
async function withEnv(env, fn) {
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  const savedFetch = global.fetch;
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, env);
  try {
    await fn();
  } finally {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    global.fetch = savedFetch;
  }
}

const reply = (status, body = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('speech is off when no key is set, so the app still runs without keys', () =>
  withEnv({}, () => {
    assert.equal(speechEnabled(), false);
    assert.deepEqual(enabledProviders(), []);
  }));

test('providers are tried in order: Groq first, then Gemini', () =>
  withEnv({ GROQ_API_KEY: 'a', GEMINI_API_KEY: 'b' }, () => {
    assert.deepEqual(enabledProviders(), ['groq', 'gemini']);
  }));

test('transcribe without any key fails with a clear code', () =>
  withEnv({}, async () => {
    await assert.rejects(transcribe(Buffer.from('audio')), (err) => err.code === 'NO_KEY');
  }));

test('when Groq hits its free limit (429), the request moves on to Gemini', () =>
  withEnv({ GROQ_API_KEY: 'g', GEMINI_API_KEY: 'k' }, async () => {
    const calls = [];
    global.fetch = async (url) => {
      calls.push(url);
      if (url.includes('groq.com')) return reply(429);
      return reply(200, { candidates: [{ content: { parts: [{ text: 'ramesh ko 200 udhaar' }] } }] });
    };
    const result = await transcribe(Buffer.from('audio'), 'audio/webm');
    assert.equal(result.provider, 'gemini');
    assert.equal(result.text, 'ramesh ko 200 udhaar');
    assert.equal(calls.length, 2);
  }));

test('when Groq succeeds, Gemini is not called', () =>
  withEnv({ GROQ_API_KEY: 'g', GEMINI_API_KEY: 'k' }, async () => {
    const calls = [];
    global.fetch = async (url) => {
      calls.push(url);
      return reply(200, { text: ' teen chai ', language: 'hi' });
    };
    const result = await transcribe(Buffer.from('audio'), 'audio/webm');
    assert.equal(result.provider, 'groq');
    assert.equal(result.text, 'teen chai');
    assert.equal(result.language, 'hi');
    assert.equal(calls.length, 1);
  }));

test('when every provider is over its limit, the error says to try later or type', () =>
  withEnv({ GROQ_API_KEY: 'g', GEMINI_API_KEY: 'k' }, async () => {
    global.fetch = async () => reply(429);
    await assert.rejects(transcribe(Buffer.from('audio')), (err) => /Try again later/.test(err.message));
  }));

test('file name extension follows the recorded audio type', () => {
  assert.equal(fileNameFor('audio/webm;codecs=opus'), 'speech.webm');
  assert.equal(fileNameFor('audio/mp4'), 'speech.mp4');
  assert.equal(fileNameFor('audio/ogg'), 'speech.ogg');
  assert.equal(fileNameFor(''), 'speech.webm');
});
