'use strict';

// Bol Khata, browser side. No build step, no API keys.
// One tap starts a conversation: the app listens, understands, answers aloud and listens again.
// Voice uses the Web Speech API (Chrome and Edge). Typing works everywhere.

const $ = (id) => document.getElementById(id);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
// The app's features. Bol Khata is the first one and holds its own sections.
// Add the other features to this list; each one gets its own page automatically.
const FEATURES = [
  {
    id: 'bolkhata', name: 'Bol Khata', icon: '📒', group: 'OVERVIEW',
    children: [
      { view: 'voice', name: 'Conversation', icon: '🎙️' },
      { view: 'today', name: "Today's sales", icon: '🧾' },
      { view: 'udhaar', name: 'Udhaar', icon: '📒' },
      { view: 'payments', name: 'Payments', icon: '💸' },
      { view: 'reports', name: 'Reports', icon: '📊' },
    ],
  },
  // Placeholders for the other features. Rename them to the real feature names.
  ...Array.from({ length: 14 }, (_, i) => ({ id: `f-${i + 2}`, name: `Feature ${i + 2}`, icon: '✨', group: 'MORE FEATURES', children: [] })),
];
const BOL_VIEWS = FEATURES[0].children.map((c) => c.view);
FEATURES[1].name = 'Zero-Hunting Launcher'; // Feature 2 is the first Voice App-Bridge feature (payments first)
const expanded = new Set(['bolkhata']); // which features are open in the sidebar

const storage = {
  get(key, fallback) {
    try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch { /* private mode: keep working */ }
  },
};

const state = {
  // One listening language for everyone: it understands Hindi words written in English letters
  // (Hinglish, how the commands are spoken) as well as English. The browser cannot switch languages by itself.
  lang: 'en-IN',         // the browser's own voice (used when the server engine is not set up)
  engine: 'browser',     // 'server' (multilingual, via /api/transcribe) or 'browser'
  session: false,        // conversation is on
  listening: false,      // microphone open right now
  speaking: false,       // app is talking
  busy: false,           // a command is being processed
  recognition: null,
  pending: null,         // a sale waiting for "haan" / "nahi" or the buttons
  pendingCommand: null,  // a udhaar or payment waiting on the trust card (Haan, sahi hai / Badlo)
  days: new Map(),       // date -> { entries, summary } cache, cleared after every change
  generation: 0,         // bumped on every change, so old answers are not cached
  todayFilter: 'all',    // Today's sales filter: all, sale (paid) or credit (udhaar)
};

// ---------- small helpers ----------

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
  return iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '';
}

function isoDate(daysAgo = 0) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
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
    throw new Error('Cannot reach the Bol Khata server. Start it with "docker compose up" or "npm start".');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

// Data for one day, cached until something changes.
async function loadDay(date) {
  if (state.days.has(date)) return state.days.get(date);
  const generation = state.generation;
  const data = await api(`/api/entries?date=${date}`);
  if (generation === state.generation) state.days.set(date, data); // ignore answers from before a change
  return data;
}

// Data for the last n days, newest first.
function loadDays(n) {
  const dates = Array.from({ length: n }, (_, i) => isoDate(i));
  return Promise.all(dates.map(async (date) => ({ date, ...(await loadDay(date)) })));
}

function toast(message, kind = 'info') {
  const node = el('div', { className: `toast ${kind}`, text: message });
  $('toasts').append(node);
  setTimeout(() => node.remove(), 3600);
}

// ---------- status, speech and the conversation thread ----------

function setStatus(key, label) {
  document.body.dataset.state = key;
  $('status-pill').textContent = label;
  const on = state.session;
  for (const button of $$('[data-session-toggle]')) {
    button.setAttribute('aria-pressed', String(on));
  }
  for (const label of $$('[data-session-label]')) {
    label.textContent = on ? 'End conversation' : 'Start conversation';
  }
  for (const button of $$('.big-mic, .tab-mic')) {
    button.setAttribute('aria-label', on ? 'End conversation' : 'Start conversation');
  }
}

function refreshStatus() {
  if (!state.session) {
    if (state.busy) return setStatus('busy', 'Working on it…');
    if (state.speaking) return setStatus('speaking', 'Speaking…');
    return setStatus('idle', 'Tap to start');
  }
  if (state.speaking) return setStatus('speaking', 'Speaking…');
  if (state.listening) return setStatus('listening', 'Listening… say your command');
  if (state.busy) return setStatus('busy', 'Working on it…');
  if (state.pending) return setStatus('confirm', 'Say "haan" to save, "nahi" to cancel');
  return setStatus('idle', 'Ready, go ahead');
}

function addBubble(role, text) {
  const thread = $('thread');
  thread.querySelector('.placeholder')?.remove();
  thread.append(el('div', { className: `bubble ${role}`, text }));
  thread.scrollTop = thread.scrollHeight;
}

// Speaks a message and resolves when it has finished (or cannot be spoken).
// Makes the spoken reply sound polite and calm. The text on screen is not changed.
// Questions and the sale confirmation are spoken as they are, because the answer is expected next.
function calmSpeech(message) {
  const text = String(message || '').trim();
  if (!text || text.includes('?') || /^(haan|ji|sale:)/i.test(text)) return text;
  return `Ji. ${text} Dhanyavaad.`;
}

let speechId = 0; // lets a late "finished" callback from an older message be ignored

function speak(message) {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window) || !message) return resolve();
    if (state.recognition) {
      try { state.recognition.abort(); } catch { /* already stopped */ }
    }
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(calmSpeech(message));
    utterance.lang = state.lang;
    utterance.rate = 0.9; // a little slower feels calmer and easier to follow
    const id = ++speechId;
    let done = false;
    const finish = () => {
      if (done || id !== speechId) return resolve();
      done = true;
      state.speaking = false;
      refreshStatus();
      setTimeout(resolve, 400); // short pause so the mic does not pick up the end of the reply
      if (state.session) setTimeout(listen, 500); // keep the conversation going after a reply
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    setTimeout(finish, 4000 + message.length * 120); // safety net: some browsers never fire onend
    state.speaking = true;
    refreshStatus();
    speechSynthesis.speak(utterance);
  });
}

// ---------- conversation loop ----------

function toggleSession() {
  if (state.session) endSession();
  else startSession();
}

function startSession() {
  if (!SR && state.engine !== 'server') {
    toast('Voice needs Chrome or Edge. You can still type below.', 'warn');
    location.hash = '#voice';
    $('text').focus();
    return;
  }
  state.session = true;
  location.hash = '#voice';
  addBubble('assistant', 'Haan, bolo. Sale, udhaar, payment ya balance.');
  speak('Haan, bolo.').then(() => { if (state.session) listen(); });
  refreshStatus();
}

function endSession() {
  state.session = false;
  state.pending = null;
  if (state.recognition) {
    try { state.recognition.abort(); } catch { /* already stopped */ }
  }
  state.recognition = null;   // do not wait for onend: some browsers never send it after an error
  state.listening = false;
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  state.speaking = false;
  closeConfirm();
  addBubble('assistant', 'Conversation band kar di. Phir se start karne ke liye tap karo.');
  refreshStatus();
}

// Opens the microphone for one utterance. When it ends, the text is handled and the loop continues.
function listen() {
  if (!state.session || state.listening || state.speaking || state.busy) return;
  if (state.engine === 'server') return listenServer();
  if (!SR) return;
  const recognition = new SR();
  recognition.lang = state.lang;
  recognition.interimResults = true;
  recognition.continuous = true; // keep listening through pauses; we decide when the phrase is over

  // The phrase ends only after a real pause, not at the first short silence.
  const PAUSE_MS = 2000;
  let quietTimer = null;
  const armQuietTimer = () => {
    clearTimeout(quietTimer);
    quietTimer = setTimeout(() => { try { recognition.stop(); } catch { /* already stopped */ } }, PAUSE_MS);
  };

  let heard = '';
  recognition.onresult = (event) => {
    heard = Array.from(event.results).map((r) => r[0].transcript).join(' ');
    $('live').textContent = heard;
    armQuietTimer();
  };
  recognition.onerror = (event) => {
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      toast('Microphone is blocked. Allow it in the browser settings, or type below.', 'warn');
      endSession();
    }
  };
  recognition.onend = () => {
    clearTimeout(quietTimer);
    state.recognition = null;
    state.listening = false;
    $('live').textContent = '';
    const text = heard.trim();
    if (!state.session) return; // conversation ended while we were listening
    if (text) handle(text);
    else setTimeout(listen, 250); // silence: keep listening
    refreshStatus();
  };

  try {
    recognition.start();
  } catch {
    return;
  }
  state.recognition = recognition;
  state.listening = true;
  refreshStatus();
}

// Server engine (multilingual): records one phrase, stops after a short silence, and sends it to /api/transcribe.
// The server detects the language (Hindi, English, and others), so the shopkeeper never picks one.
function pickRecordingType() {
  if (!window.MediaRecorder) return '';
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
}

async function listenServer() {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    toast('Microphone is blocked. Allow it in the browser settings, or type below.', 'warn');
    endSession();
    return;
  }

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const audioCtx = new AudioCtx();
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 512;
  audioCtx.createMediaStreamSource(stream).connect(analyser);
  const samples = new Uint8Array(analyser.fftSize);

  const type = pickRecordingType();
  const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  const chunks = [];
  recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };

  const SPEECH_LEVEL = 0.02;   // quietest loudness that can count as speech
  const SILENCE_MS = 2000;     // a pause this long ends the phrase (the shopkeeper can pause mid-sentence)
  const WAIT_MS = 12000;       // give up waiting for speech after this long
  const MAX_MS = 30000;        // longest phrase we send
  let noiseFloor = 0;          // loudness of the room, measured at the start
  let calibrationSamples = 0;
  const startedAt = performance.now();
  let heardSpeech = false;
  let lastSpeechAt = startedAt;
  let timer = null;

  const stopRecording = () => {
    clearInterval(timer);
    if (recorder.state !== 'inactive') recorder.stop();
  };

  recorder.onstop = async () => {
    stream.getTracks().forEach((track) => track.stop());
    audioCtx.close();
    state.recognition = null;
    state.listening = false;
    refreshStatus();

    if (!heardSpeech || !state.session) {
      if (state.session) setTimeout(listen, 200);
      return;
    }

    state.busy = true;
    refreshStatus();
    try {
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      const res = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': blob.type },
        body: blob,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not understand that. Please try again.');
      state.busy = false;
      if (data.text) {
        handle(data.text); // handle() resumes listening when it is done
        return;
      }
      toast('Did not catch that. Please say it again.', 'warn');
    } catch (err) {
      toast(err.message, 'warn');
    }
    state.busy = false;
    refreshStatus();
    if (state.session) setTimeout(listen, 300);
  };

  // Keeps a handle so that speak() and endSession() can stop the recording.
  state.recognition = { abort: () => { heardSpeech = false; stopRecording(); } };

  timer = setInterval(() => {
    analyser.getByteTimeDomainData(samples);
    let sum = 0;
    for (const sample of samples) {
      const value = (sample - 128) / 128;
      sum += value * value;
    }
    const level = Math.sqrt(sum / samples.length);
    const now = performance.now();
    if (now - startedAt < 600) {
      // First listen to the room, then judge speech against its noise level (shops are noisy).
      noiseFloor = (noiseFloor * calibrationSamples + level) / (calibrationSamples + 1);
      calibrationSamples += 1;
      return;
    }
    const threshold = Math.max(SPEECH_LEVEL, noiseFloor * 2.5);
    if (level > threshold) {
      heardSpeech = true;
      lastSpeechAt = now;
    }
    const quietFor = now - lastSpeechAt;
    if ((heardSpeech && quietFor > SILENCE_MS) || (!heardSpeech && now - startedAt > WAIT_MS) || now - startedAt > MAX_MS) {
      stopRecording();
    }
  }, 100);

  recorder.start();
  state.listening = true;
  refreshStatus();
}

// Handles one utterance, typed or spoken. Always resumes listening if the conversation is still on.
async function handle(rawText) {
  const text = rawText.trim();
  if (!text) return;
  if (state.busy) {
    toast('One moment, still working on the last command.', 'warn');
    return;
  }
  state.busy = true;
  refreshStatus();
  addBubble('user', text);
  $('text').value = '';

  try {
    // A udhaar or payment waiting on the trust card: "haan" saves it, anything else cancels it.
    if (state.pendingCommand) {
      const word = text.toLowerCase();
      if (/\b(haan|ha|han|yes|theek|ok|sahi|kar do|save)\b/.test(word)) {
        await confirmTrust(false); // by voice: a pay request still needs the button tap
        return;
      }
      if (/\b(nahi|no|cancel|badlo|ruko|mat)\b/.test(word)) {
        cancelTrust();
        return;
      }
      closeTrust(); // anything else is a new command
    }

    // A pending sale can be confirmed by voice.
    if (state.pending) {
      const word = text.toLowerCase();
      if (/\b(haan|ha|han|yes|save|theek|ok|kar do|sahi)\b/.test(word)) {
        const message = await commitSale();
        addBubble('assistant', message);
        speak(message);
        return;
      }
      if (/\b(nahi|no|cancel|ruko|mat)\b/.test(word)) {
        closeConfirm();
        addBubble('assistant', 'Theek hai, cancel kar diya.');
        speak('Theek hai, cancel kar diya.');
        return;
      }
      closeConfirm(); // anything else is a new command
    }

    const result = await api('/api/command', { method: 'POST', body: { text } });
    if (result.preview) {
      // Udhaar or payment: show the trust card and read it back before anything is saved.
      openTrust(result, text);
      addBubble('assistant', result.message);
      speak(result.message);
      return;
    }
    if (result.type === 'sale') {
      state.pending = result;
      openConfirm(result);
      const message = saleSentence(result);
      addBubble('assistant', message);
      speak(message);
      return;
    }

    addBubble('assistant', result.message);
    dataChanged(); // refresh before speaking, so the screen never waits on the voice
    speak(result.message);
  } catch (err) {
    addBubble('assistant', err.message);
    toast(err.message, 'error');
    speak('Kuch gadbad ho gayi.');
  } finally {
    state.busy = false;
    refreshStatus();
    if (state.session) listen();
  }
}

// Plain-language summary of a parsed sale, read aloud before saving.
function saleSentence(sale) {
  const items = sale.items.map((i) => `${i.qty} ${i.name}`).join(', ') || 'koi item nahi';
  const amount = sale.amount !== null ? `, ${rupees(sale.amount)}` : '';
  return `Sale: ${items}${amount}. Save karun? Haan bolo ya nahi.`;
}

// Something changed on the server: forget cached days and redraw the current screen.
function dataChanged() {
  state.generation += 1;
  state.days.clear();
  renderView(currentView());
}

// ---------- confirm sheet ----------

function openConfirm(sale) {
  $('sale-items').replaceChildren(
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
  if (!$('confirm').open) $('confirm').showModal();
  refreshStatus();
}

function closeConfirm() {
  state.pending = null;
  if ($('confirm').open) $('confirm').close();
}

// Saves the pending sale using whatever is on the confirm sheet. Throws a readable message on problems.
async function commitSale() {
  const sale = state.pending;
  if (!sale) throw new Error('Nothing to save.');
  const items = sale.items.map((item) => ({ ...item }));
  if (items.length === 0) throw new Error('Add at least one item before saving.');

  const customer = $('customer').value.trim();
  const amountValue = $('amount').value.trim();
  const status = document.querySelector('input[name="kind"]:checked')?.value || 'paid';
  if (status === 'credit' && !customer) throw new Error('Udhaar needs a customer name, so the balance can be tracked.');

  await api('/api/entries', {
    method: 'POST',
    body: {
      text: sale.text,
      items,
      amount: amountValue === '' ? null : Number(amountValue),
      status,
      ...(customer ? { customer } : {}),
    },
  });
  closeConfirm();
  dataChanged();
  toast(customer ? `Saved for ${capitalise(customer)}.` : 'Saved in khata.', 'good');
  return customer ? `${capitalise(customer)} ke khate mein save ho gaya.` : 'Khata mein save ho gaya.';
}

// ---------- feature: Conversation glance ----------

function statCard(value, label, tone = '') {
  return el('div', { className: `stat ${tone}` }, [el('strong', { text: value }), el('span', { text: label })]);
}

function summaryCards(summary) {
  return [
    statCard(rupees(summary.paid), 'Paid sales', 'good'),
    statCard(rupees(summary.credit), 'Udhaar given', 'credit'),
    statCard(rupees(summary.received), 'Payments in', 'pay'),
    statCard(String(summary.count), 'Sales'),
  ];
}

async function renderGlance() {
  try {
    const { summary } = await loadDay(isoDate(0));
    $('glance').replaceChildren(...summaryCards(summary));
    $('greet-sub').textContent = `${summary.count} sales today · ${rupees(summary.credit)} udhaar given · ${rupees(summary.received)} received`;
  } catch (err) {
    $('glance').replaceChildren(el('p', { className: 'empty', text: err.message }));
  }
}

// ---------- feature: Today's sales ----------

function rowFor(entry) {
  const who = capitalise(entry.customer);
  const items = (entry.items || []).map((i) => `${i.name} × ${i.qty}`).join(', ');
  if (entry.kind === 'payment') {
    return { kind: 'payment', badge: '₹', title: `${who} paid ${rupees(entry.amount)}`, meta: `Payment · ${clock(entry.createdAt)}`, amount: `+${rupees(entry.amount)}` };
  }
  const amount = entry.amount !== null ? rupees(entry.amount) : 'No amount';
  if (entry.status === 'credit') {
    return {
      kind: 'credit', badge: 'UD', title: who ? `Udhaar for ${who}` : 'Udhaar',
      meta: [items || 'Credit sale', clock(entry.createdAt)].filter(Boolean).join(' · '), amount,
    };
  }
  return { kind: 'sale', badge: '✓', title: items || 'Sale', meta: [who, clock(entry.createdAt)].filter(Boolean).join(' · '), amount };
}

function entryRow(entry, row) {
  const del = el('button', {
    className: 'del', text: '🗑',
    attrs: { type: 'button', 'aria-label': `Delete ${row.title}` },
    onClick: () => deleteEntry(entry.id, row.title),
  });
  return el('li', { className: `row ${row.kind}` }, [
    el('div', { className: 'badge', text: row.badge, attrs: { 'aria-hidden': 'true' } }),
    el('div', { className: 'info' }, [el('div', { className: 'title', text: row.title }), el('div', { className: 'meta', text: row.meta })]),
    el('div', { className: 'amount', text: row.amount }),
    del,
  ]);
}

async function deleteEntry(id, title) {
  if (!confirm(`Delete "${title}"? This cannot be undone.`)) return;
  try {
    await api(`/api/entries/${id}`, { method: 'DELETE' });
    toast('Entry deleted.', 'warn');
    dataChanged();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function renderToday() {
  const { entries, summary } = await loadDay(isoDate(0));
  $('today-stats').replaceChildren(...summaryCards(summary));
  const sales = entries
    .filter((e) => e.kind !== 'payment')
    .filter((e) => state.todayFilter === 'all' || (state.todayFilter === 'credit' ? e.status === 'credit' : e.status !== 'credit'))
    .sort(byNewest);
  $('today-list').replaceChildren(...sales.map((e) => entryRow(e, rowFor(e))));
  $('today-empty').hidden = sales.length > 0;
}

function byNewest(a, b) {
  return String(b.createdAt).localeCompare(String(a.createdAt));
}

// ---------- feature: Udhaar ----------

// Every customer seen in the last 30 days, with their live balance from the server.
async function renderUdhaar() {
  const days = await loadDays(30);
  const names = new Map();
  for (const day of days) {
    for (const entry of day.entries) {
      if (!entry.customer) continue;
      const key = entry.customer.trim().toLowerCase();
      if (!names.has(key)) names.set(key, entry.customer);
    }
  }

  const balances = await Promise.all([...names.values()].map(async (name) => {
    const result = await api('/api/command', { method: 'POST', body: { text: `${name} ka baaki kitna hai` } });
    return { name, balance: Number(result.balance) || 0 };
  }));
  balances.sort((a, b) => b.balance - a.balance);

  const total = balances.reduce((sum, c) => sum + Math.max(c.balance, 0), 0);
  $('udhaar-total').textContent = rupees(total);
  $('udhaar-empty').hidden = balances.length > 0;
  $('customers').replaceChildren(...balances.map(customerCard));
}

function customerCard({ name, balance }) {
  const owes = balance > 0 ? el('div', { className: 'owes', text: rupees(balance) })
    : el('div', { className: 'owes clear', text: balance < 0 ? `Advance ${rupees(-balance)}` : 'Clear ✓' });
  const amountInput = el('input', { attrs: { type: 'number', min: '1', step: '1', placeholder: '₹ received', 'aria-label': `Amount received from ${capitalise(name)}` } });
  const form = el('form', { className: 'pay-form' }, [
    amountInput,
    el('button', { className: 'btn primary', text: 'Received', attrs: { type: 'submit' } }),
  ]);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const amount = Number(amountInput.value);
    if (!amount || amount < 1) return toast('Enter the amount received.', 'warn');
    await runAndRefresh(`${name} ne ${amount} diye`);
  });
  return el('li', { className: 'customer' }, [
    el('div', { className: 'top' }, [el('div', { className: 'who', text: capitalise(name) }), el('span', { className: 'muted', text: balance > 0 ? 'owes you' : '' })]),
    owes,
    el('div', { className: 'sub', text: balance > 0 ? 'Tap Received after they pay part or all' : 'Nothing to collect' }),
    form,
  ]);
}

// Sends a command typed on a form (not by voice) and refreshes the screen.
async function runAndRefresh(text) {
  try {
    const result = await api('/api/command', { method: 'POST', body: { text } });
    if (result.preview) {
      openTrust(result, text);
      speak(result.message);
      return;
    }
    toast(result.message, result.type === 'undo' ? 'warn' : 'good');
    dataChanged();
    speak(result.message);
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ---------- trust card: udhaar and payments are confirmed before they are saved ----------

const LAUNCH_LABELS = {
  call: '✓ Haan, call karo',
  whatsapp: '✓ Haan, WhatsApp kholo',
  maps: '✓ Haan, Maps kholo',
  gov: '✓ Haan, website kholo',
};

function openTrust(result, text) {
  state.pendingCommand = { text, result };
  if (result.type === 'pay') {
    const payee = getPayee(result.name);
    $('trust-summary').textContent = payee && payee.upi
      ? `${result.message} UPI: ${payee.upi}`
      : `${result.message} Is naam ka UPI ID pehle Zero-Hunting Launcher page par save karein.`;
    $('trust-yes').textContent = '✓ Haan, UPI app kholo';
  } else if (result.type === 'launch') {
    let summary = result.message;
    if (result.kind === 'whatsapp') {
      const payee = getPayee(result.name);
      if (!payee || !payee.phone) summary += ' Is naam ka WhatsApp number pehle Zero-Hunting Launcher page par save karein.';
    }
    $('trust-summary').textContent = summary;
    $('trust-yes').textContent = LAUNCH_LABELS[result.kind] || '✓ Haan';
  } else {
    $('trust-summary').textContent = result.message;
    $('trust-yes').textContent = '✓ Haan, sahi hai';
  }
  if (!$('trust').open) $('trust').showModal();
}

function closeTrust() {
  state.pendingCommand = null;
  if ($('trust').open) $('trust').close();
}

// byButton is false when the answer came by voice. Browsers open the UPI app only after a tap.
async function confirmTrust(byButton = true) {
  const pending = state.pendingCommand;
  if (!pending) return;

  if (pending.result.type === 'pay') {
    if (!byButton) {
      const message = 'Neeche button dabakar UPI app kholiye.';
      addBubble('assistant', message);
      speak(message);
      return;
    }
    const payee = getPayee(pending.result.name);
    closeTrust();
    if (!payee || !payee.upi) {
      const message = 'Pehle is naam ka UPI ID save karein.';
      addBubble('assistant', message);
      toast(message, 'warn');
      speak(message);
      return;
    }
    addBubble('assistant', `${capitalise(payee.name)} ko ₹${pending.result.amount}. UPI app khul rahi hai.`);
    window.location.href = upiLink(payee.upi, payee.name, pending.result.amount);
    return;
  }

  if (pending.result.type === 'launch') {
    const r = pending.result;
    if (!byButton) {
      const message = 'Neeche button dabakar khulne dijiye.';
      addBubble('assistant', message);
      speak(message);
      return;
    }
    closeTrust();
    if (r.kind === 'call') {
      addBubble('assistant', `${r.label} (${r.number}) ko call kar rahe hain.`);
      window.location.href = `tel:${r.number}`;
      return;
    }
    if (r.kind === 'maps' || r.kind === 'gov') {
      addBubble('assistant', r.kind === 'maps' ? 'Google Maps khul raha hai.' : `${r.name} khul rahi hai.`);
      window.open(r.url, '_blank', 'noopener');
      return;
    }
    if (r.kind === 'whatsapp') {
      const payee = getPayee(r.name);
      if (!payee || !payee.phone) {
        const message = 'Pehle is naam ka WhatsApp number save karein.';
        addBubble('assistant', message);
        toast(message, 'warn');
        speak(message);
        return;
      }
      addBubble('assistant', `${capitalise(payee.name)} ko WhatsApp par message khul raha hai.`);
      window.open(`https://wa.me/${payee.phone}?text=${encodeURIComponent(r.text)}`, '_blank', 'noopener');
      return;
    }
  }

  closeTrust();
  try {
    const result = await api('/api/command', { method: 'POST', body: { text: pending.text, confirm: true } });
    addBubble('assistant', result.message);
    toast(result.message, 'good');
    dataChanged(); // refresh before speaking
    speak(result.message);
  } catch (err) {
    addBubble('assistant', err.message);
    toast(err.message, 'error');
  }
}

function cancelTrust() {
  closeTrust();
  const message = 'Theek hai, cancel kar diya.';
  addBubble('assistant', message);
  speak(message);
}

$('trust-yes').addEventListener('click', () => confirmTrust(true));
$('trust-no').addEventListener('click', cancelTrust);
$('trust').addEventListener('cancel', () => { state.pendingCommand = null; });

// ---------- feature: Payments ----------

async function renderPayments() {
  const days = await loadDays(30);
  const payments = days.flatMap((d) => d.entries.filter((e) => e.kind === 'payment'))
    .sort(byNewest);
  const received = payments.reduce((sum, p) => sum + (p.amount || 0), 0);
  $('payments-total').textContent = rupees(received);
  $('payment-list').replaceChildren(...payments.map((p) => entryRow(p, {
    ...rowFor(p),
    meta: `${capitalise(p.customer)} · ${p.date} · ${clock(p.createdAt)}`,
  })));
  $('payments-empty').hidden = payments.length > 0;
}

// ---------- feature: Reports ----------

async function renderReports() {
  const days = (await loadDays(7)).reverse(); // oldest first for the chart
  const totals = days.reduce((t, d) => ({
    paid: t.paid + d.summary.paid,
    credit: t.credit + d.summary.credit,
    received: t.received + d.summary.received,
    count: t.count + d.summary.count,
  }), { paid: 0, credit: 0, received: 0, count: 0 });
  $('report-stats').replaceChildren(...summaryCards(totals));

  $('chart').innerHTML = barChart(days);

  const items = new Map();
  for (const d of days) for (const item of d.summary.items) items.set(item.name, (items.get(item.name) || 0) + item.qty);
  const top = [...items.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const max = top[0]?.[1] || 1;
  $('top-items').replaceChildren(...top.map(([name, qty]) => el('li', {}, [
    el('div', { className: 'bar-top' }, [el('span', { text: capitalise(name) }), el('span', { text: `${qty} sold` })]),
    el('div', { className: 'track' }, [el('div', { className: 'fill', attrs: { style: `width:${Math.round((qty / max) * 100)}%` } })]),
  ])));
  $('items-empty').hidden = top.length > 0;
}

// Stacked bars (paid + udhaar) with a dot for payments received. Built as SVG text.
function barChart(days) {
  const W = 640, H = 260, pad = { l: 44, r: 12, t: 16, b: 34 };
  const innerW = W - pad.l - pad.r, innerH = H - pad.t - pad.b;
  const values = days.map((d) => d.summary.paid + d.summary.credit);
  const received = days.map((d) => d.summary.received);
  const max = Math.max(1, ...values, ...received);
  const slot = innerW / Math.max(days.length, 1);
  const barW = Math.min(44, slot * 0.55);
  const y = (v) => pad.t + innerH - (v / max) * innerH;

  let svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;
  for (let i = 0; i <= 4; i++) {
    const value = Math.round((max / 4) * i);
    const yy = y(value);
    svg += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${yy}" y2="${yy}" stroke="currentColor" stroke-opacity=".12"/>`;
    svg += `<text x="${pad.l - 8}" y="${yy + 4}" text-anchor="end" font-size="11" fill="currentColor" fill-opacity=".6">₹${value}</text>`;
  }
  days.forEach((d, i) => {
    const cx = pad.l + slot * i + slot / 2;
    const paidTop = y(d.summary.paid);
    const creditTop = y(d.summary.paid + d.summary.credit);
    const paidHeight = pad.t + innerH - paidTop;
    const creditHeight = paidTop - creditTop;
    svg += `<rect x="${cx - barW / 2}" y="${paidTop}" width="${barW}" height="${Math.max(paidHeight, 0)}" rx="6" fill="#1d7a4c"/>`;
    svg += `<rect x="${cx - barW / 2}" y="${creditTop}" width="${barW}" height="${Math.max(creditHeight, 0)}" rx="6" fill="#b45309"/>`;
    if (d.summary.received > 0) svg += `<circle cx="${cx}" cy="${y(d.summary.received)}" r="5" fill="#1d4ed8" stroke="#fff" stroke-width="2"/>`;
    const label = new Date(`${d.date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' });
    svg += `<text x="${cx}" y="${H - 10}" text-anchor="middle" font-size="12" fill="currentColor" fill-opacity=".75">${label}</text>`;
  });
  return `${svg}</svg>`;
}

// ---------- routing ----------

// Current screen: a Bol Khata section ("voice", "today", ...) or "feature" for the other features.
function route() {
  const hash = location.hash.slice(1);
  const other = FEATURES.find((f) => f.id === hash && f.children.length === 0);
  if (other) return { view: 'feature', feature: other };
  const view = BOL_VIEWS.includes(hash) ? hash : 'voice';
  return { view, feature: FEATURES[0] };
}

function currentView() {
  return route().view;
}

function viewName(view) {
  return FEATURES[0].children.find((c) => c.view === view)?.name || 'Bol Khata';
}

function showView() {
  const r = route();
  for (const section of $$('[data-view]')) section.hidden = section.dataset.view !== r.view;
  for (const link of $$('[data-nav]')) link.setAttribute('aria-current', link.dataset.nav === r.view ? 'page' : 'false');
  if (r.feature.children.length) expanded.add(r.feature.id); // opening a section opens its feature
  renderNav(r);
  updateBell();
  closeMenu();
  document.title = `${r.view === 'feature' ? r.feature.name : viewName(r.view)} · Bol Khata`;
  renderView(r.view);
}

// Sidebar: Bol Khata expands to its sections; the other features sit below it.
function renderNav(r) {
  $('feature-nav').replaceChildren(...FEATURES.map((feature) => {
    const active = r.feature.id === feature.id;
    if (feature.children.length === 0) {
      return el('a', {
        className: `feature-link${active ? ' active' : ''}`,
        attrs: { href: `#${feature.id}` },
      }, [el('span', { className: 'nav-ico', text: feature.icon, attrs: { 'aria-hidden': 'true' } }), el('span', { text: feature.name })]);
    }
    const open = expanded.has(feature.id);
    const header = el('button', {
      className: `feature-btn${active ? ' active' : ''}`,
      attrs: { type: 'button', 'aria-expanded': String(open) },
      onClick: () => {
        if (open) expanded.delete(feature.id);
        else expanded.add(feature.id);
        if (!active) location.hash = `#${feature.children[0].view}`;
        else renderNav(route());
      },
    }, [
      el('span', { className: 'nav-ico', text: feature.icon, attrs: { 'aria-hidden': 'true' } }),
      el('span', { className: 'grow', text: feature.name }),
      el('span', { className: 'caret', text: open ? '▾' : '▸', attrs: { 'aria-hidden': 'true' } }),
    ]);
    const items = open ? el('div', { className: 'sub-nav' }, feature.children.map((child) => el('a', {
      className: `sub-link${r.view === child.view ? ' active' : ''}`,
      attrs: { href: `#${child.view}` },
    }, [el('span', { className: 'nav-ico small', text: child.icon, attrs: { 'aria-hidden': 'true' } }), el('span', { text: child.name })]))) : null;
    return el('div', { className: 'feature-group' }, items ? [header, items] : [header]);
  }));
  // Group labels (OVERVIEW, MORE FEATURES) sit above the first feature of each group.
  const nodes = [...$('feature-nav').children];
  let lastGroup = '';
  FEATURES.forEach((feature, index) => {
    if (feature.group === lastGroup) return;
    lastGroup = feature.group;
    nodes[index].before(el('p', { className: 'nav-label', text: feature.group }));
  });
}

function renderFeature(feature) {
  if (feature.id === 'f-2') return renderLauncher();
  $('feature-page').replaceChildren(
    el('p', { className: 'eyebrow', text: 'Feature' }),
    el('h1', { text: feature.name }),
    el('div', { className: 'card coming' }, [
      el('p', { className: 'lede', text: 'This feature is ready for its own section. Tell me what it should do and it will be built here.' }),
    ]),
  );
}

// ---------- Zero-Hunting Launcher (Feature 2): pay by voice through the UPI app ----------
// Payee UPI IDs are kept on this device only (localStorage), never on the server.

const PAYEES_KEY = 'bk-payees';

function loadPayees() {
  try { return JSON.parse(localStorage.getItem(PAYEES_KEY) || '{}'); } catch { return {}; }
}

function savePayees(map) {
  try {
    localStorage.setItem(PAYEES_KEY, JSON.stringify(map));
  } catch {
    toast('Could not save on this device.', 'warn');
  }
}

function getPayee(name) {
  return loadPayees()[String(name || '').trim().toLowerCase()] || null;
}

// The UPI link that opens the user's UPI app with the receiver and amount already filled in.
function upiLink(upi, name, amount) {
  const enc = (value) => encodeURIComponent(value).replace(/%40/g, '@');
  return `upi://pay?pa=${enc(upi)}&pn=${enc(name)}&am=${Number(amount)}&cu=INR&tn=${enc('Bol Khata payment')}`;
}

function renderLauncher() {
  const payees = loadPayees();
  const rows = Object.values(payees).map((p) => el('li', { className: 'row' }, [
    el('div', { className: 'badge', text: capitalise(p.name).slice(0, 2).toUpperCase(), attrs: { 'aria-hidden': 'true' } }),
    el('div', { className: 'info' }, [el('div', { className: 'title', text: capitalise(p.name) }), el('div', { className: 'meta', text: [p.upi, p.phone && `WhatsApp ${p.phone}`].filter(Boolean).join(' · ') || 'No details' })]),
    el('button', {
      className: 'del', text: '🗑',
      attrs: { type: 'button', 'aria-label': `Remove ${p.name}` },
      onClick: () => {
        const map = loadPayees();
        delete map[p.name.trim().toLowerCase()];
        savePayees(map);
        renderLauncher();
      },
    }),
  ]));

  const nameInput = el('input', { attrs: { type: 'text', maxlength: '40', placeholder: 'Name, e.g. Ramesh', 'aria-label': 'Name', required: '' } });
  const upiInput = el('input', { attrs: { type: 'text', placeholder: 'UPI ID (for paying), e.g. ramesh@ybl', 'aria-label': 'UPI ID' } });
  const phoneInput = el('input', { attrs: { type: 'tel', placeholder: 'WhatsApp number, e.g. 919876543210', 'aria-label': 'WhatsApp number' } });
  // Fill the name and number from the phone's contacts (Android Chrome only). The user picks the contact.
  const supportsPicker = 'contacts' in navigator && 'ContactsManager' in window;
  const pickFromContacts = async () => {
    try {
      const [contact] = await navigator.contacts.select(['name', 'tel'], { multiple: false });
      if (!contact) return;
      if (contact.name && contact.name[0]) nameInput.value = contact.name[0];
      if (contact.tel && contact.tel[0]) phoneInput.value = contact.tel[0];
      toast('Contact filled in. Check it, then tap Save.', 'good');
    } catch {
      toast('No contact was picked.', 'warn');
    }
  };
  const pickRow = supportsPicker
    ? el('button', { className: 'btn ghost', text: '📇 Pick from phone contacts', attrs: { type: 'button' }, onClick: pickFromContacts })
    : el('p', { className: 'lede', text: 'Picking from contacts works on Android Chrome. Type the name and number instead.' });

  const addForm = el('form', { className: 'card inline-form' }, [
    el('div', { className: 'card-head' }, [el('h2', { text: 'Add a person' })]),
    pickRow,
    el('div', { className: 'form-row' }, [nameInput, upiInput, phoneInput]),
    el('div', {}, [el('button', { className: 'btn primary', text: 'Save', attrs: { type: 'submit' } })]),
  ]);
  addForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = nameInput.value.trim();
    const upi = upiInput.value.trim();
    // Phone numbers are stored as digits with the country code: "98765 43210" -> "919876543210".
    let phone = phoneInput.value.replace(/\D/g, '');
    if (phone.length === 10) phone = `91${phone}`;
    if (!name) return;
    if (!upi && !phone) {
      toast('Add a UPI ID, a WhatsApp number, or both.', 'warn');
      return;
    }
    if (upi && !/^[\w.-]+@[\w.-]+$/.test(upi)) {
      toast('UPI ID looks wrong. Example: ramesh@ybl', 'warn');
      return;
    }
    const map = loadPayees();
    map[name.toLowerCase()] = { name, upi, phone };
    savePayees(map);
    toast('Payee saved.', 'good');
    renderLauncher();
  });

  $('feature-page').replaceChildren(
    el('p', { className: 'eyebrow', text: 'Feature 2' }),
    el('h1', { text: 'Zero-Hunting Launcher' }),
    el('p', { className: 'lede', text: 'Say what you want. The app opens the right app for you. You tap once and approve with your fingerprint or PIN.' }),
    el('div', { className: 'card' }, [
      el('h2', { text: 'Pay by voice' }),
      el('p', { className: 'lede', text: 'Save the receiver\'s UPI ID below. Then say "Ramesh ko 250 rupaye bhejo" in Start conversation.' }),
    ]),
    addForm,
    el('div', { className: 'card' }, [
      el('div', { className: 'card-head' }, [el('h2', { text: 'Saved payees' })]),
      rows.length ? el('ul', { className: 'rows' }, rows) : el('p', { className: 'empty', text: 'No payees yet. Add one above.' }),
    ]),
  );
}

function renderView(view) {
  const jobs = {
    voice: renderGlance,
    today: renderToday,
    udhaar: renderUdhaar,
    payments: renderPayments,
    reports: renderReports,
    feature: () => renderFeature(route().feature),
  };
  const job = jobs[view];
  if (!job) return;
  Promise.resolve().then(job).then(applySearch).catch((err) => toast(err.message, 'error'));
}

// Bell: how many udhaar sales were given today.
async function updateBell() {
  try {
    const { entries } = await loadDay(isoDate(0));
    const count = entries.filter((e) => e.kind !== 'payment' && e.status === 'credit').length;
    $('bell-count').textContent = count;
    $('bell-count').dataset.zero = String(count === 0);
  } catch {
    // the bell is decoration; a failed load should not interrupt the page
  }
}

// Search: hides rows and customer cards on the current page that do not match.
function applySearch() {
  const query = $('search').value.trim().toLowerCase();
  $('search-clear').hidden = $('search').value === '';
  for (const item of document.querySelectorAll('[data-view]:not([hidden]) .row, [data-view]:not([hidden]) .customer')) {
    item.hidden = query !== '' && !item.textContent.toLowerCase().includes(query);
  }
}
$('search').addEventListener('input', applySearch);
$('search-form').addEventListener('submit', (event) => event.preventDefault());
$('search-clear').addEventListener('click', () => {
  $('search').value = '';
  applySearch();
  $('search').focus();
});
$('search').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    $('search').value = '';
    applySearch();
  }
});
$('bell').addEventListener('click', () => { location.hash = '#udhaar'; });
$('close-menu').addEventListener('click', closeMenu);
for (const chip of $$('#today-filter .chip')) {
  chip.addEventListener('click', () => {
    state.todayFilter = chip.dataset.filter;
    for (const other of $$('#today-filter .chip')) other.setAttribute('aria-pressed', String(other === chip));
    renderView('today');
  });
}

// Phone: the sidebar opens as a drawer from the menu button.
function closeMenu() {
  document.body.classList.remove('menu-open');
}
$('menu-btn').addEventListener('click', () => document.body.classList.toggle('menu-open'));
$('scrim').addEventListener('click', closeMenu);

// ---------- wiring ----------

$('today-label').textContent = new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

function applyTheme(theme) {
  if (theme) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}
function toggleTheme() {
  const next = storage.get('bk-theme', 'light') === 'dark' ? 'light' : 'dark';
  storage.set('bk-theme', next);
  applyTheme(next);
}
applyTheme(storage.get('bk-theme', ''));
$('theme').addEventListener('click', toggleTheme);
$('theme-mobile').addEventListener('click', toggleTheme);


for (const button of $$('[data-session-toggle]')) button.addEventListener('click', toggleSession);

$('command-form').addEventListener('submit', (event) => {
  event.preventDefault();
  handle($('text').value);
});
for (const chip of $$('[data-example]')) {
  chip.addEventListener('click', () => {
    $('text').value = chip.dataset.example;
    $('text').focus();
  });
}
$('clear-thread').addEventListener('click', () => {
  $('thread').replaceChildren(el('p', { className: 'placeholder', text: 'Conversation saaf kar di. Phir se bolo.' }));
});
for (const button of $$('[data-refresh]')) button.addEventListener('click', dataChanged);

$('new-udhaar').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const name = form.elements.name.value.trim();
  const amount = Number(form.elements.amount.value);
  if (!name || !amount) return;
  await runAndRefresh(`${name} ko ${amount} udhaar`);
  form.reset();
});
$('new-payment').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const name = form.elements.name.value.trim();
  const amount = Number(form.elements.amount.value);
  if (!name || !amount) return;
  await runAndRefresh(`${name} ne ${amount} diye`);
  form.reset();
});

$('confirm-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('save').disabled = true;
  try {
    const message = await commitSale();
    addBubble('assistant', message);
    speak(message);
  } catch (err) {
    $('confirm-error').textContent = err.message;
    $('confirm-error').hidden = false;
  } finally {
    $('save').disabled = false;
  }
});
$('cancel').addEventListener('click', () => {
  closeConfirm();
  addBubble('assistant', 'Cancel kar diya.');
  refreshStatus();
});
$('confirm-close').addEventListener('click', () => { closeConfirm(); refreshStatus(); });
$('confirm').addEventListener('cancel', () => { state.pending = null; refreshStatus(); });

// Keyboard: Space starts or ends the conversation, "/" jumps to the typed command box.
document.addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const tag = document.activeElement?.tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  if (typing || document.querySelector('dialog[open]')) return;
  if (event.key === ' ') {
    event.preventDefault();
    toggleSession();
  } else if (event.key === '/') {
    event.preventDefault();
    $('search').focus();
  }
});

window.addEventListener('hashchange', showView);

// Ask the server which voice engine to use. If it can't be reached, use the browser's voice.
api('/api/speech-status')
  .then((status) => { state.engine = status.engine; })
  .catch(() => { state.engine = 'browser'; })
  .finally(() => {
    if (state.engine !== 'server' && !SR) {
      $('status-pill').textContent = 'Voice needs Chrome or Edge. Type below.';
    }
  });

if (!$('thread').children.length) {
  $('thread').append(el('p', { className: 'placeholder', text: 'Tap Start conversation, then just talk. Or type a command below.' }));
}
refreshStatus();
showView();
