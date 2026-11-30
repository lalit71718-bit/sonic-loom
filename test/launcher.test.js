'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseLaunch } = require('../lib/launcher');

test('WhatsApp: "Papa ko bolo ..." carries the name and the message', () => {
  const r = parseLaunch('Papa ko bolo main 10 minute mein ghar pahunch raha hoon');
  assert.equal(r.kind, 'whatsapp');
  assert.equal(r.name, 'papa');
  assert.equal(r.text, 'main 10 minute mein ghar pahunch raha hoon');
});

test('WhatsApp works in Hindi script', () => {
  const r = parseLaunch('पापा को बोलो मैं 10 मिनट में घर पहुंच रहा हूँ');
  assert.equal(r.kind, 'whatsapp');
  assert.equal(r.name, 'पापा');
});

test('Maps: nearest place opens a search near the user', () => {
  const r = parseLaunch('nearest medical store ka rasta dikhao');
  assert.equal(r.kind, 'maps');
  assert.equal(r.mode, 'nearest');
  assert.ok(r.url.startsWith('https://www.google.com/maps/search/'));
});

test('Maps: a named place opens directions', () => {
  const r = parseLaunch('Indra Nagar ka rasta dikhao');
  assert.equal(r.kind, 'maps');
  assert.equal(r.mode, 'directions');
  assert.ok(r.url.includes('destination=indra'));
});

test('Helplines: a spoken number or a helpline name gives the right call', () => {
  assert.deepEqual(
    [parseLaunch('1930 cybercrime pe call lagao').number, parseLaunch('police ko call karo').number],
    ['1930', '100'],
  );
  assert.equal(parseLaunch('ambulance ko call karo').number, '108');
});

test('Government sites open their official address', () => {
  const r = parseLaunch('IRCTC kholo');
  assert.equal(r.kind, 'gov');
  assert.equal(r.url, 'https://www.irctc.co.in');
});

test('Payments and shop commands are not taken as launcher requests', () => {
  assert.equal(parseLaunch('Ramesh ko 250 rupaye bhejo'), null);
  assert.equal(parseLaunch('aaj kitna becha'), null);
  assert.equal(parseLaunch('Ramesh ko 200 udhaar'), null);
});
