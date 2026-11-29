'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { speechEnabled, transcribe, fileNameFor, enabledProviders } = require('../lib/transcribe');

const KEYS = ['SARVAM_API_KEY', 'GEMINI_API_KEY', 'GROQ_API_KEY'];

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

const SARVAM_OK = { transcript: 'teen chai', language_code: 'hi-IN' };
const GEMINI_OK = { candidates: [{ content: { parts: [{ text: 'ramesh ko 200 udhaar' }] } }] };
const GROQ_OK = { text: 'aaj kitna becha', language: 'hi' };

test('speech is off when no key is set, so the app still runs without keys', () =>
  withEnv({}, () => {
    assert.equal(speechEnabled(), false);
    assert.deepEqual(enabledProviders(), []);
  }));

test('providers are tried in order: Sarvam, then Gemini, then Groq', () =>
  withEnv({ GROQ_API_KEY: 'c', GEMINI_API_KEY: 'b', SARVAM_API_KEY: 'a' }, () => {
    assert.deepEqual(enabledProviders(), ['sarvam', 'gemini', 'groq']);
  }));

test('transcribe without any key fails with a clear code', () =>
  withEnv({}, async () => {
    await assert.rejects(transcribe(Buffer.from('audio')), (err) => err.code === 'NO_KEY');
  }));

test('Sarvam is used first and Gemini and Groq are not called when it works', () =>
  withEnv({ SARVAM_API_KEY: 's', GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' }, async () => {
    const calls = [];
    global.fetch = async (url, options) => {
      calls.push(url);
      return reply(200, SARVAM_OK);
    };
    const result = await transcribe(Buffer.from('audio'), 'audio/webm');
    assert.equal(result.provider, 'sarvam');
    assert.equal(result.text, 'teen chai');
    assert.equal(result.language, 'hi-IN');
    assert.equal(calls.length, 1);
    assert.ok(calls[0].includes('api.sarvam.ai'));
  }));

test('when Sarvam hits its limit (429), the request moves on to Gemini', () =>
  withEnv({ SARVAM_API_KEY: 's', GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' }, async () => {
    global.fetch = async (url) => (url.includes('sarvam') ? reply(429) : reply(200, GEMINI_OK));
    const result = await transcribe(Buffer.from('audio'), 'audio/webm');
    assert.equal(result.provider, 'gemini');
    assert.equal(result.text, 'ramesh ko 200 udhaar');
  }));

test('when Sarvam is out of credit (402), the request moves on to Gemini', () =>
  withEnv({ SARVAM_API_KEY: 's', GEMINI_API_KEY: 'g' }, async () => {
    global.fetch = async (url) => (url.includes('sarvam') ? reply(402) : reply(200, GEMINI_OK));
    const result = await transcribe(Buffer.from('audio'), 'audio/webm');
    assert.equal(result.provider, 'gemini');
  }));

test('when Sarvam and Gemini are over their limits, Groq is used', () =>
  withEnv({ SARVAM_API_KEY: 's', GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' }, async () => {
    global.fetch = async (url) => {
      if (url.includes('sarvam') || url.includes('googleapis')) return reply(429);
      return reply(200, GROQ_OK);
    };
    const result = await transcribe(Buffer.from('audio'), 'audio/webm');
    assert.equal(result.provider, 'groq');
    assert.equal(result.text, 'aaj kitna becha');
  }));

test('when every provider is over its limit, the error says to try later or type', () =>
  withEnv({ SARVAM_API_KEY: 's', GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' }, async () => {
    global.fetch = async () => reply(429);
    await assert.rejects(transcribe(Buffer.from('audio')), (err) => /Try again later/.test(err.message));
  }));

test('file name extension follows the recorded audio type', () => {
  assert.equal(fileNameFor('audio/webm;codecs=opus'), 'speech.webm');
  assert.equal(fileNameFor('audio/mp4'), 'speech.mp4');
  assert.equal(fileNameFor('audio/ogg'), 'speech.ogg');
  assert.equal(fileNameFor(''), 'speech.webm');
});
