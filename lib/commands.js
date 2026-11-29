'use strict';

// Works out what the shopkeeper wants from a spoken sentence.
// Returns one of: undo, balance, payment, udhaar, total, sale.
// Plain sales fall through to parseSale() so the existing flow still works.
// Words are listed in Roman letters and in Devanagari, because speech can come back in either script.

const { toNumber, parseSale, normaliseDigits } = require('./parse');

const MARKERS = new Set(['ko', 'ne', 'ka', 'ke', 'को', 'ने', 'का', 'के']);

const UNDO_WORDS = ['undo', 'cancel', 'hatao', 'delete', 'कैंसल', 'हटाओ', 'डिलीट'];
const LAST_WORDS = ['last', 'pichli', 'wali', 'wala', 'पिछली', 'पिछला', 'आखिरी'];
const PAYMENT_WORDS = ['diye', 'diya', 'wapas', 'return', 'mila', 'de', 'jama', 'दिए', 'दिया', 'वापस', 'मिला', 'मिले', 'जमा'];
const UDHAAR_WORDS = ['udhaar', 'udhar', 'उधार', 'उधारी'];
const BALANCE_WORDS = ['baaki', 'balance', 'bakaya', 'बाकी', 'बकाया'];
const TOTAL_WORDS = ['hisaab', 'total', 'हिसाब', 'कुल'];
const SALES_WORDS = ['becha', 'bika', 'sale', 'sales', 'aaj', 'today', 'बेचा', 'बेची', 'बिका', 'आज'];
const HOW_MUCH_WORDS = ['kitna', 'kitne', 'कितना', 'कितने'];

const KEYWORDS = new Set([
  'ko', 'ne', 'ka', 'ke', 'ki', 'aur', 'and', 'aaj', 'kitna', 'kitne', 'hisaab', 'total',
  'becha', 'bika', 'sale', 'sales', 'udhaar', 'udhar', 'baaki', 'balance', 'diye', 'diya',
  'wapas', 'return', 'mila', 'jama', 'last', 'wali', 'wala', 'pichli', 'undo', 'cancel',
  'hatao', 'delete', 'kya', 'hai', 'hain', 'me', 'mein', 'today', 'de', 'liye', 'advance',
  // Devanagari
  'को', 'ने', 'का', 'के', 'की', 'और', 'आज', 'कितना', 'कितने', 'हिसाब', 'कुल', 'बेचा', 'बेची', 'बिका',
  'उधार', 'उधारी', 'बाकी', 'बकाया', 'दिए', 'दिया', 'वापस', 'मिला', 'मिले', 'जमा', 'है', 'हैं', 'में',
  'कैंसल', 'हटाओ', 'डिलीट', 'पिछली', 'पिछला', 'आखिरी',
]);

function tokenize(text) {
  return normaliseDigits(String(text || ''))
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
  const isKa = marker === 'ka' || marker === 'ke' || marker === 'का' || marker === 'के';
  const isNe = marker === 'ne' || marker === 'ने';
  const isKo = marker === 'ko' || marker === 'को';

  if (has(...UNDO_WORDS) || (has('cancel', 'hatao', 'delete', 'कैंसल', 'हटाओ', 'डिलीट') && has(...LAST_WORDS))) {
    return { type: 'undo' };
  }

  if (customer && isKa) {
    if (has(...BALANCE_WORDS, ...UDHAAR_WORDS) && amount === null) {
      return { type: 'balance', customer };
    }
  }

  if (customer && isNe && amount !== null && has(...PAYMENT_WORDS)) {
    return { type: 'payment', customer, amount };
  }

  if (customer && isKo && amount !== null && has(...UDHAAR_WORDS)) {
    return { type: 'udhaar', customer, amount };
  }

  if (has(...TOTAL_WORDS) || (has(...HOW_MUCH_WORDS) && has(...SALES_WORDS))) {
    return { type: 'total' };
  }

  return { type: 'sale', ...parseSale(text) };
}

module.exports = { parseCommand, isNameWord };
