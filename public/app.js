'use strict';

// Bol Khata, browser side. No build step, no API keys.
// Voice uses the Web Speech API (Chrome and Edge). Every browser can type the command instead.

const $ = (id) => document.getElementById(id);
const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;

const REPLY_LABELS = {
  udhaar: 'Udhaar added',
  payment: 'Payment received',
  balance: 'Balance',
  total: "Today's total",
  undo: 'Entry removed',
  sale: 'Sale',
  error: 'Something went wrong',
};

// Small helpers ---------------------------------------------------------------

const storage = {
  get(key, fallback) {
    try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch { /* private mode: keep working without it */ }
  },
};

const state = {
  lang: storage.get('bk-lang', 'hi-IN'),
  recognition: null,   // active SpeechRecognition, if listening
  pending: null,       // parsed sale waiting in the confirm sheet
  busy: false,
  entries: [],
};

function el(tag, options = {}, children = []) {
  const node = document.createElement(tag);
  if (options.text !== undefined) node.textContent = options.text;
  if (options.className) node.className = options.className;
  if (options.attrs) for (const [k, v] of Object.entries(options.attrs)) node.setAttribute(k, v);
  if (options.onClick) node.addEventListener('click', options.onClick);
  node.append(...children);
  return node;
}

function capitalise(name) {
  const clean = String(name || '').trim();
  return clean ? clean[0].toUpperCase() + clean.slice(1) : '';
}

function rupees(value) {
  return `₹${Number(value || 0).toLocaleString('en-IN')}`;
}

function clock(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

async function api(path, options = {}) {
  let res;
  try {
    res = await fetch(path, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new Error('Cannot reach the Bol Khata server. Start it with "docker compose up" or "npm start", then try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

// Feedback ---------------------------------------------------------------------

function toast(message, kind = 'info') {
  const node = el('div', { className: `toast ${kind}`, text: message });
  $('toasts').append(node);
  setTimeout(() => node.remove(), 3800);
}

function showReply(type, message) {
  const box = $('reply');
  box.dataset.type = type;
  box.replaceChildren(
    el('strong', { text: REPLY_LABELS[type] || 'Done' }),
    el('span', { text: message }),
  );
  box.hidden = false;
}

function speak(message) {
  if (!('speechSynthesis' in window) || !message) return;
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(message);
  utterance.lang = state.lang;
  speechSynthesis.speak(utterance);
}

function setBusy(on) {
  state.busy = on;
  $('run').disabled = on;
}

// Theme and language -----------------------------------------------------------

function applyTheme(theme) {
  if (theme) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}

function currentTheme() {
  const saved = storage.get('bk-theme', '');
  if (saved) return saved;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function setLang(lang) {
  state.lang = lang;
  storage.set('bk-lang', lang);
  for (const button of document.querySelectorAll('[data-lang]')) {
    button.setAttribute('aria-checked', String(button.dataset.lang === lang));
  }
}

// Voice ------------------------------------------------------------------------

function setMicUI(listening) {
  const mic = $('mic');
  mic.classList.toggle('listening', listening);
  mic.setAttribute('aria-pressed', String(listening));
  mic.setAttribute('aria-label', listening ? 'Stop listening' : 'Start voice input');
  $('mic-label').textContent = listening ? 'Listening… tap to stop' : 'Tap and speak';
}

function startListening() {
  const recognition = new SpeechRecognitionAPI();
  recognition.lang = state.lang;
  recognition.interimResults = true;
  recognition.continuous = false;

  recognition.onresult = (event) => {
    $('text').value = Array.from(event.results).map((r) => r[0].transcript).join(' ');
  };
  recognition.onerror = (event) => {
    toast(event.error === 'not-allowed'
      ? 'Microphone is blocked. Allow it in the browser settings, or type the command.'
      : `Could not hear clearly (${event.error}). Try again or type.`, 'warn');
  };
  recognition.onend = () => {
    state.recognition = null;
    setMicUI(false);
    if ($('text').value.trim()) runCommand();
    else toast('Did not hear anything. Tap the mic and try again.', 'warn');
  };

  try {
    recognition.start();
    state.recognition = recognition;
    setMicUI(true);
  } catch {
    toast('Voice could not start. Type the command instead.', 'warn');
  }
}

function toggleMic() {
  if (!SpeechRecognitionAPI) {
    toast('Voice needs Chrome or Edge. Type the command in the box instead.', 'warn');
    $('text').focus();
    return;
  }
  if (state.recognition) state.recognition.stop(); // onend then runs the command
  else startListening();
}

// Commands ---------------------------------------------------------------------

// Sends a spoken or typed line to the server. A sale opens the confirm sheet;
// everything else is answered on screen and spoken aloud.
async function runCommand(textOverride) {
  if (state.busy) return;
  const input = $('text');
  const text = (textOverride ?? input.value).trim();
  if (!text) {
    toast('Say or type a sale or command first.', 'warn');
    input.focus();
    return;
  }
  setBusy(true);
  try {
    const result = await api('/api/command', { method: 'POST', body: { text } });
    if (result.type === 'sale') {
      openConfirm(result);
      return;
    }
    input.value = '';
    showReply(result.type, result.message);
    speak(result.message);
    await loadToday();
  } catch (err) {
    showReply('error', err.message);
    toast(err.message, 'error');
  } finally {
    setBusy(false);
  }
}

// Confirm sheet -----------------------------------------------------------------

function openConfirm(sale) {
  state.pending = sale;
  const list = $('sale-items');
  list.replaceChildren(
    ...(sale.items.length
      ? sale.items.map((item) => el('li', {}, [el('span', { text: item.name }), el('strong', { text: `× ${item.qty}` })]))
      : [el('li', { text: 'No items heard. Add a name below or try again.' })]),
  );
  $('customer').value = '';
  $('amount').value = sale.amount ?? '';
  for (const radio of document.querySelectorAll('input[name="kind"]')) {
    radio.checked = radio.value === sale.status;
  }
  $('warnings').replaceChildren(...sale.warnings.map((w) => el('li', { text: w })));
  $('confirm-error').hidden = true;
  $('confirm').showModal();
  $('customer').focus();
}

function closeConfirm() {
  state.pending = null;
  $('confirm').close();
}

async function saveSale(event) {
  event.preventDefault();
  if (!state.pending) return;

  const items = state.pending.items.map((item) => ({ ...item }));
  const customer = $('customer').value.trim();
  const amountValue = $('amount').value.trim();
  const status = document.querySelector('input[name="kind"]:checked')?.value || 'paid';
  const error = $('confirm-error');

  if (items.length === 0) {
    error.textContent = 'Add at least one item before saving.';
    error.hidden = false;
    return;
  }
  if (status === 'credit' && !customer) {
    error.textContent = 'Udhaar needs a customer name, so the balance can be tracked.';
    error.hidden = false;
    $('customer').focus();
    return;
  }

  $('save').disabled = true;
  try {
    await api('/api/entries', {
      method: 'POST',
      body: {
        text: state.pending.text,
        items,
        amount: amountValue === '' ? null : Number(amountValue),
        status,
        ...(customer ? { customer } : {}),
      },
    });
    const message = customer ? `Saved for ${capitalise(customer)}.` : 'Saved in khata.';
    closeConfirm();
    $('text').value = '';
    showReply(status === 'credit' ? 'udhaar' : 'sale', message);
    speak(message);
    toast(message, 'good');
    await loadToday();
  } catch (err) {
    error.textContent = err.message;
    error.hidden = false;
  } finally {
    $('save').disabled = false;
  }
}

// Today's khata -----------------------------------------------------------------

function setListState(kind, message = '') {
  const box = $('state');
  box.className = `state ${kind === 'error' ? 'error' : ''}`;
  box.replaceChildren();
  if (kind === 'loading') {
    box.hidden = true;
    return;
  }
  if (kind === 'error') {
    box.append(el('span', { text: `Today's khata could not be loaded. ${message}` }),
      el('button', { className: 'btn ghost', text: 'Try again', onClick: loadToday }));
  } else if (kind === 'empty') {
    box.append(el('span', { text: 'No entries yet today. Tap the mic and say a sale, or type one above.' }));
  }
  box.hidden = kind === 'none';
}

function renderStats(summary) {
  $('stats').replaceChildren(
    statCard(rupees(summary.paid), 'Paid sales', 'good'),
    statCard(rupees(summary.credit), 'Udhaar given', 'credit'),
    statCard(rupees(summary.received), 'Payments in', 'pay'),
    statCard(String(summary.count), 'Sales today', ''),
  );
}

function statCard(value, label, tone) {
  return el('div', { className: `stat ${tone}` }, [el('strong', { text: value }), el('span', { text: label })]);
}

// One row of the khata, described in plain words.
function describeEntry(entry) {
  const who = capitalise(entry.customer);
  const items = (entry.items || []).map((i) => `${i.name} × ${i.qty}`).join(', ');
  if (entry.kind === 'payment') {
    return { kind: 'payment', badge: '₹', title: `${who} paid ${rupees(entry.amount)}`, meta: `Payment · ${clock(entry.createdAt)}`, amount: `+${rupees(entry.amount)}` };
  }
  if (entry.status === 'credit') {
    return {
      kind: 'credit', badge: 'UD',
      title: who ? `Udhaar for ${who}` : 'Udhaar',
      meta: [items || 'Credit sale', clock(entry.createdAt)].filter(Boolean).join(' · '),
      amount: entry.amount !== null ? rupees(entry.amount) : 'No amount',
    };
  }
  return {
    kind: 'sale', badge: '✓',
    title: items || 'Sale',
    meta: [who, clock(entry.createdAt)].filter(Boolean).join(' · '),
    amount: entry.amount !== null ? rupees(entry.amount) : 'No amount',
  };
}

function renderEntries(entries) {
  const list = $('entries');
  const newestFirst = [...entries].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  list.replaceChildren(...newestFirst.map((entry) => {
    const row = describeEntry(entry);
    const del = el('button', {
      className: 'del',
      text: '🗑',
      attrs: { type: 'button', 'aria-label': `Delete: ${row.title}` },
      onClick: () => deleteEntry(entry.id, row.title),
    });
    return el('li', { className: `entry ${row.kind}` }, [
      el('div', { className: 'kind', text: row.badge, attrs: { 'aria-hidden': 'true' } }),
      el('div', {}, [el('div', { className: 'title', text: row.title }), el('div', { className: 'meta', text: row.meta })]),
      el('div', { className: 'amount', text: row.amount }),
      del,
    ]);
  }));
}

// Customers seen today, with a button that asks the server for the all-time balance.
function renderCustomers(entries) {
  const byName = new Map();
  for (const entry of entries) {
    if (!entry.customer) continue;
    const key = entry.customer.trim().toLowerCase();
    const row = byName.get(key) || { name: entry.customer, udhaar: 0, paid: 0 };
    if (entry.kind === 'payment') row.paid += entry.amount || 0;
    else if (entry.status === 'credit') row.udhaar += entry.amount || 0;
    byName.set(key, row);
  }
  const block = $('customers-block');
  block.hidden = byName.size === 0;
  $('customers').replaceChildren(...[...byName.values()].map((c) => el('li', { className: 'customer' }, [
    el('div', {}, [
      el('div', { className: 'who', text: capitalise(c.name) }),
      el('small', { text: `Udhaar ${rupees(c.udhaar)} · Paid back ${rupees(c.paid)} today` }),
    ]),
    el('button', {
      className: 'btn ghost',
      text: 'Balance',
      attrs: { type: 'button', 'aria-label': `Check balance for ${capitalise(c.name)}` },
      onClick: () => runCommand(`${c.name} ka baaki kitna hai`),
    }),
  ])));
}

async function deleteEntry(id, title) {
  if (!confirm(`Delete "${title}" from today's khata? This cannot be undone.`)) return;
  try {
    await api(`/api/entries/${id}`, { method: 'DELETE' });
    showReply('undo', 'Entry deleted.');
    toast('Entry deleted.', 'warn');
    await loadToday();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function loadToday() {
  setListState('loading');
  $('entries').replaceChildren(...Array.from({ length: 3 }, () => el('li', { className: 'skeleton', attrs: { 'aria-hidden': 'true' } })));
  try {
    const { entries, summary } = await api('/api/entries');
    state.entries = entries;
    renderStats(summary);
    renderCustomers(entries);
    renderEntries(entries);
    setListState(entries.length ? 'none' : 'empty');
  } catch (err) {
    $('entries').replaceChildren();
    $('stats').replaceChildren();
    $('customers-block').hidden = true;
    setListState('error', err.message);
  }
}

// Wiring -----------------------------------------------------------------------

$('today').textContent = new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

applyTheme(storage.get('bk-theme', ''));
$('theme').addEventListener('click', () => {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  storage.set('bk-theme', next);
  applyTheme(next);
});

setLang(state.lang);
for (const button of document.querySelectorAll('[data-lang]')) {
  button.addEventListener('click', () => setLang(button.dataset.lang));
}

$('mic').addEventListener('click', toggleMic);
$('command-form').addEventListener('submit', (event) => {
  event.preventDefault();
  runCommand();
});
$('text').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    runCommand();
  }
});
for (const chip of document.querySelectorAll('[data-example]')) {
  chip.addEventListener('click', () => {
    $('text').value = chip.dataset.example;
    $('text').focus();
  });
}
$('refresh').addEventListener('click', loadToday);

$('confirm-form').addEventListener('submit', saveSale);
$('cancel').addEventListener('click', closeConfirm);
$('confirm-close').addEventListener('click', closeConfirm);
$('confirm').addEventListener('cancel', () => { state.pending = null; });
for (const radio of document.querySelectorAll('input[name="kind"]')) {
  radio.addEventListener('change', () => {
    $('confirm-error').hidden = true;
  });
}

// "/" jumps to the command box from anywhere on the page.
document.addEventListener('keydown', (event) => {
  if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.querySelector('dialog[open]')) return;
  event.preventDefault();
  $('text').focus();
});

if (!SpeechRecognitionAPI) {
  $('mic').setAttribute('aria-label', 'Voice not available in this browser');
  $('mic-label').textContent = 'Voice needs Chrome or Edge. Type below.';
}

loadToday();
