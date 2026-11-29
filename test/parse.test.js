'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSale, summarize } = require('../lib/parse');
const { validateEntry } = require('../server');

test('understands Hindi number words with items and rupee amount', () => {
  const r = parseSale('teen chai, do samosa, 150 rupaye');
  assert.deepEqual(r.items, [
    { name: 'chai', qty: 3 },
    { name: 'samosa', qty: 2 },
  ]);
  assert.equal(r.amount, 150);
  assert.equal(r.status, 'paid');
  assert.equal(r.understood, true);
});

test('understands English words and digits, rs prefix', () => {
  const r = parseSale('two tea and 4 biscuit rs 40');
  assert.deepEqual(r.items, [
    { name: 'tea', qty: 2 },
    { name: 'biscuit', qty: 4 },
  ]);
  assert.equal(r.amount, 40);
});

test('marks sale as udhaar (credit) when the word is said', () => {
  const r = parseSale('paanch chai udhaar');
  assert.equal(r.status, 'credit');
  assert.equal(r.items[0].qty, 5);
  assert.equal(r.amount, null);
  assert.ok(r.warnings.some((w) => w.includes('Amount')));
});

test('reports nothing understood for empty or filler-only speech', () => {
  const r = parseSale('aaj maine ki');
  assert.equal(r.understood, false);
  assert.ok(r.warnings.length > 0);
});

test('summarize totals paid, credit and item counts', () => {
  const s = summarize([
    { status: 'paid', amount: 100, items: [{ name: 'chai', qty: 3 }] },
    { status: 'credit', amount: 50, items: [{ name: 'chai', qty: 1 }, { name: 'samosa', qty: 2 }] },
  ]);
  assert.equal(s.paid, 100);
  assert.equal(s.credit, 50);
  assert.equal(s.count, 2);
  assert.deepEqual(s.items[0], { name: 'chai', qty: 4 });
});

test('validateEntry rejects missing items and bad amounts', () => {
  assert.ok(validateEntry({ items: [] }).errors.length > 0);
  assert.ok(validateEntry({ items: [{ name: 'chai', qty: 0 }] }).errors.length > 0);
  assert.ok(validateEntry({ items: [{ name: 'chai', qty: 1 }], amount: -5 }).errors.length > 0);
  assert.equal(validateEntry({ items: [{ name: 'chai', qty: 1 }], amount: 20 }).errors.length, 0);
});
