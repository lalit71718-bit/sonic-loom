'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCommand } = require('../lib/commands');

test('"send money" phrases become a pay request, in Hindi and English', () => {
  assert.deepEqual(parseCommand('Ramesh ko 250 rupaye bhejo'), { type: 'pay', name: 'ramesh', amount: 250 });
  assert.deepEqual(parseCommand('रमेश को 250 रुपये भेजो'), { type: 'pay', name: 'रमेश', amount: 250 });
});

test('pay requests work in regional languages too', () => {
  assert.equal(parseCommand('ರಮೇಶ್ ಗೆ 250 ಕಳುಹಿಸು').type, 'pay');
  assert.equal(parseCommand('ரமேஷ்க்கு 250 அனுப்பு').type, 'pay');
});

test('a plain payment received is still a payment, not a pay request', () => {
  assert.equal(parseCommand('Ramesh ne 50 diye').type, 'payment');
});

test('a pay request without an amount is not treated as a payment', () => {
  assert.notEqual(parseCommand('Ramesh ko bhejo').type, 'pay');
});
