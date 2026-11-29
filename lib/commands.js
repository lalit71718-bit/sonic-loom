'use strict';

// Works out what the shopkeeper wants from a spoken sentence.
// Returns one of: undo, balance, payment, udhaar, total, sale.
// Plain sales fall through to parseSale() so the existing flow still works.

const { toNumber, parseSale } = require('./parse');

const MARKERS = new Set(['ko', 'ne', 'ka', 'ke']);
const KEYWORDS = new Set([
  'ko', 'ne', 'ka', 'ke', 'ki', 'aur', 'and', 'aaj', 'kitna', 'kitne', 'hisaab', 'total',
  'becha', 'bika', 'sale', 'sales', 'udhaar', 'udhar', 'baaki', 'balance', 'diye', 'diya',
  'wapas', 'return', 'mila', 'jama', 'last', 'wali', 'wala', 'pichli', 'undo', 'cancel',
  'hatao', 'delete', 'kya', 'hai', 'hain', 'me', 'mein', 'today', 'de', 'liye', 'advance',
]);

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/₹/g, ' rs ')
    .replace(/[,।.!?;:]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

// A customer name is a plain word that is not a number or a keyword.
function isNameWord(token) {
  return Boolean(token)
    && toNumber(token) === null
    && !KEYWORDS.has(token)
    && /^[a-zऀ-ॿ]+$/i.test(token);
}

function parseCommand(text) {
  const tokens = tokenize(text);
  const has = (...words) => words.some((w) => tokens.includes(w));
  const numberToken = tokens.find((t) => toNumber(t) !== null);
  const amount = numberToken !== undefined ? toNumber(numberToken) : null;

  // Customer = the name word right before a marker like "ko", "ne" or "ka".
  const markerIndex = tokens.findIndex((t, i) => MARKERS.has(t) && i > 0 && isNameWord(tokens[i - 1]));
  const marker = markerIndex >= 0 ? tokens[markerIndex] : null;
  const customer = markerIndex >= 0 ? tokens[markerIndex - 1] : null;

  if (has('undo') || (has('cancel', 'hatao', 'delete') && has('last', 'pichli', 'wali', 'wala'))) {
    return { type: 'undo' };
  }

  if (customer && (marker === 'ka' || marker === 'ke')) {
    if (has('baaki', 'balance', 'udhaar', 'udhar') && amount === null) {
      return { type: 'balance', customer };
    }
  }

  if (customer && marker === 'ne' && amount !== null && has('diye', 'diya', 'wapas', 'return', 'mila', 'de', 'jama')) {
    return { type: 'payment', customer, amount };
  }

  if (customer && marker === 'ko' && amount !== null && has('udhaar', 'udhar')) {
    return { type: 'udhaar', customer, amount };
  }

  if (has('hisaab', 'total') || (has('kitna', 'kitne') && has('becha', 'bika', 'sale', 'sales', 'aaj', 'today'))) {
    return { type: 'total' };
  }

  return { type: 'sale', ...parseSale(text) };
}

module.exports = { parseCommand, isNameWord };
