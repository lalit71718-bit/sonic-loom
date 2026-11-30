'use strict';

const LEX = require('./lexicon');

// Rule-based parser for a spoken sale, e.g.
//   "teen chai, do samosa, 150 rupaye"  -> items: chai x3, samosa x2, amount 150
//   "paanch chai udhaar"                -> items: chai x5, status: credit
// No external AI or API key is needed, so the app always starts and works.

const NUMBER_WORDS = {
  // Hindi
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5,
  chhe: 6, che: 6, chhah: 6, saat: 7, saath: 7, aath: 8, nau: 9, das: 10,
  // English
  one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  // Hindi written in Devanagari (the speech model can return this script)
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'छः': 6,
  'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10,
};

const RUPEE_WORDS = new Set([
  'rs', 'rupaye', 'rupay', 'rupya', 'rupee', 'rupees', 'rupaiye', 'rupiye',
  'रुपये', 'रुपए', 'रुपया', 'रुपे', 'रु', 'रू',
]);
const CREDIT_WORDS = new Set(['udhaar', 'udhar', 'baaki', 'credit', 'khata', 'उधार', 'उधारी', 'बाकी', 'बकाया']);
const FILLER_WORDS = new Set([
  'ki', 'ka', 'ke', 'ko', 'ne', 'se', 'mein', 'me', 'hai', 'hain', 'aur', 'and', 'ya', 'or',
  'aaj', 'today', 'maine', 'main', 'mujhe', 'mere', 'bech', 'becha', 'becha', 'bika', 'sold',
  'diya', 'liya', 'mila', 'kuch', 'bhi', 'the', 'a', 'of', 'for', 'ek', 'bahut', 'wala', 'wali',
  // Devanagari filler words
  'की', 'का', 'के', 'को', 'ने', 'से', 'में', 'है', 'हैं', 'और', 'या', 'आज', 'मैंने', 'मैं', 'मुझे',
  'मेरे', 'बेच', 'बेचा', 'बेची', 'बिका', 'दिया', 'दिए', 'लिया', 'मिला', 'मिले', 'कुछ', 'भी',
  'वाला', 'वाली', 'बहुत', 'एक', 'कितना', 'कितने', 'ये', 'वो',
]);

// Add the words for the other languages (Kannada, Tamil, Telugu, Marathi, Bengali, Gujarati, Punjabi, Malayalam).
Object.assign(NUMBER_WORDS, LEX.NUMBER_WORDS);
LEX.RUPEE_WORDS.forEach((w) => RUPEE_WORDS.add(w));
LEX.CREDIT_WORDS.forEach((w) => CREDIT_WORDS.add(w));
LEX.FILLER_WORDS.forEach((w) => FILLER_WORDS.add(w));

// Devanagari digits (०-९) become normal digits, so "१५०" works like "150".
function normaliseDigits(text) {
  return String(text).replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
}

const MAX_NAME_LENGTH = 40;

function toNumber(token) {
  if (/^\d+$/.test(token)) return Number(token);
  if (Object.prototype.hasOwnProperty.call(NUMBER_WORDS, token)) return NUMBER_WORDS[token];
  return null;
}

function isItemWord(token) {
  if (!token) return false;
  if (toNumber(token) !== null) return false;
  if (RUPEE_WORDS.has(token) || CREDIT_WORDS.has(token) || FILLER_WORDS.has(token)) return false;
  // Must contain at least one letter (Latin or Devanagari)
  return /[\p{L}\p{M}]/u.test(token);
}

function parseSale(rawText) {
  const text = String(rawText || '').trim();
  const normalised = normaliseDigits(text)
    .toLowerCase()
    .replace(/₹/g, ' rs ')
    .replace(/[,।،۔.!?;:]/g, ' ');
  const tokens = normalised.split(/\s+/).filter(Boolean);

  const items = [];
  let amount = null;

  for (let i = 0; i < tokens.length; i++) {
    const qty = toNumber(tokens[i]);
    if (qty === null) continue;

    const next = tokens[i + 1];
    const prev = tokens[i - 1];

    // "150 rupaye" or "rs 150" -> the amount received
    if (next && RUPEE_WORDS.has(next)) {
      amount = qty;
      i++;
      continue;
    }
    if (prev && RUPEE_WORDS.has(prev)) {
      amount = qty;
      continue;
    }

    // "3 chai" -> item with quantity
    if (isItemWord(next)) {
      items.push({ name: next.slice(0, MAX_NAME_LENGTH), qty });
      i++;
    }
  }

  const status = tokens.some((t) => CREDIT_WORDS.has(t)) ? 'credit' : 'paid';

  const warnings = [];
  if (items.length === 0) warnings.push('No item heard. Try saying "two tea" or "teen chai".');
  if (amount === null) warnings.push('Amount not heard. Add it below or say "150 rupees".');

  return {
    text,
    items,
    amount,
    status,
    warnings,
    understood: items.length > 0,
  };
}

// Totals for a list of saved entries.
function summarize(entries) {
  const totals = { count: 0, paid: 0, credit: 0, received: 0, items: {} };
  for (const entry of entries) {
    if (entry.kind === 'payment') {
      totals.received += entry.amount || 0;
      continue;
    }
    totals.count += 1;
    if (entry.status === 'credit') totals.credit += entry.amount || 0;
    else totals.paid += entry.amount || 0;
    for (const item of entry.items) {
      totals.items[item.name] = (totals.items[item.name] || 0) + item.qty;
    }
  }
  totals.items = Object.entries(totals.items)
    .sort((a, b) => b[1] - a[1])
    .map(([name, qty]) => ({ name, qty }));
  return totals;
}

module.exports = { parseSale, summarize, toNumber, normaliseDigits };
