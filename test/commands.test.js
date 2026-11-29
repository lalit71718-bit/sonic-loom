'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCommand } = require('../lib/commands');
const { balanceFor, lastEntryOn, describeEntry } = require('../lib/ledger');

test('udhaar: "Ramesh ko 200 udhaar" records credit for Ramesh', () => {
  const c = parseCommand('Ramesh ko 200 udhaar');
  assert.deepEqual(c, { type: 'udhaar', customer: 'ramesh', amount: 200 });
});

test('payment: "ramesh ne 100 diye" records a payment', () => {
  assert.deepEqual(parseCommand('ramesh ne 100 diye'), { type: 'payment', customer: 'ramesh', amount: 100 });
});

test('balance: "Ramesh ka baaki kitna hai" asks the balance', () => {
  assert.deepEqual(parseCommand('Ramesh ka baaki kitna hai'), { type: 'balance', customer: 'ramesh' });
});

test('undo: "last wali cancel karo" and "undo"', () => {
  assert.equal(parseCommand('last wali cancel karo').type, 'undo');
  assert.equal(parseCommand('undo').type, 'undo');
});

test('total: "aaj kitna becha" and "aaj ka hisaab"', () => {
  assert.equal(parseCommand('aaj kitna becha').type, 'total');
  assert.equal(parseCommand('aaj ka hisaab').type, 'total');
});

test('plain sale falls through to sale parsing', () => {
  const c = parseCommand('teen chai, do samosa, 150 rupaye');
  assert.equal(c.type, 'sale');
  assert.equal(c.amount, 150);
  assert.equal(c.items[0].qty, 3);
});

test('a sale with "ke liye" is not mistaken for a customer', () => {
  const c = parseCommand('teen chai ke liye');
  assert.equal(c.type, 'sale');
});

test('balance = credit owed minus payments, case-insensitive', () => {
  const entries = [
    { kind: 'sale', status: 'credit', customer: 'Ramesh', amount: 200, date: '2026-11-29', createdAt: '1' },
    { kind: 'payment', customer: 'ramesh', amount: 50, date: '2026-11-29', createdAt: '2' },
    { kind: 'sale', status: 'paid', amount: 999, items: [], date: '2026-11-29', createdAt: '3' },
  ];
  assert.equal(balanceFor(entries, 'RAMESH'), 150);
  assert.equal(balanceFor(entries, 'sita'), 0);
});

test('lastEntryOn picks the latest entry for the given day', () => {
  const entries = [
    { id: 'a', date: '2026-11-29', createdAt: '2026-11-29T10:00:00Z' },
    { id: 'b', date: '2026-11-29', createdAt: '2026-11-29T11:00:00Z' },
    { id: 'c', date: '2026-11-28', createdAt: '2026-11-28T23:00:00Z' },
  ];
  assert.equal(lastEntryOn(entries, '2026-11-29').id, 'b');
  assert.equal(lastEntryOn(entries, '2026-01-01'), null);
});

test('describeEntry gives a short spoken label', () => {
  assert.equal(describeEntry({ kind: 'payment', customer: 'ramesh', amount: 100 }), 'ramesh se ₹100 payment');
  assert.equal(describeEntry({ status: 'paid', amount: 30, items: [{ name: 'chai', qty: 3 }] }), '3 chai (₹30)');
});

test('Devanagari Hindi: udhaar, payment and balance are understood', () => {
  assert.deepEqual(parseCommand('रमेश को 200 उधार'), { type: 'udhaar', customer: 'रमेश', amount: 200 });
  assert.deepEqual(parseCommand('रमेश ने 50 दिए'), { type: 'payment', customer: 'रमेश', amount: 50 });
  assert.deepEqual(parseCommand('रमेश का बाकी कितना है'), { type: 'balance', customer: 'रमेश' });
});

test('Devanagari Hindi sale with Devanagari digits fills items and amount', () => {
  const c = parseCommand('तीन चाय, दो समोसा, १५० रुपये');
  assert.equal(c.type, 'sale');
  assert.equal(c.amount, 150);
  assert.deepEqual(c.items, [{ name: 'चाय', qty: 3 }, { name: 'समोसा', qty: 2 }]);
});
