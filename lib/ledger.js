'use strict';

// Pure helpers for the udhaar ledger. Entries are stored in one list:
//   sale    -> { kind: 'sale' | missing, status: 'paid' | 'credit', amount, customer?, items }
//   payment -> { kind: 'payment', customer, amount }
// Balance = credit sales owed minus payments received, per customer.

const key = (name) => String(name || '').trim().toLowerCase();

function balanceFor(entries, customer) {
  const wanted = key(customer);
  let owed = 0;
  for (const entry of entries) {
    if (!entry.customer || key(entry.customer) !== wanted) continue;
    if (entry.kind === 'payment') owed -= entry.amount || 0;
    else if (entry.status === 'credit') owed += entry.amount || 0;
  }
  return owed;
}

// The most recent entry saved on a given date (by createdAt).
function lastEntryOn(entries, date) {
  return entries
    .filter((e) => e.date === date)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
    .pop() || null;
}

function describeEntry(entry) {
  if (entry.kind === 'payment') return `${entry.customer} se ₹${entry.amount} payment`;
  if (entry.status === 'credit' && entry.customer) return `${entry.customer} ka ₹${entry.amount} udhaar`;
  const items = (entry.items || []).map((i) => `${i.qty} ${i.name}`).join(', ');
  return items ? `${items}${entry.amount !== null ? ` (₹${entry.amount})` : ''}` : `sale ₹${entry.amount ?? 0}`;
}

function capitalise(name) {
  const clean = String(name || '').trim();
  return clean ? clean[0].toUpperCase() + clean.slice(1) : clean;
}

module.exports = { balanceFor, lastEntryOn, describeEntry, capitalise };
