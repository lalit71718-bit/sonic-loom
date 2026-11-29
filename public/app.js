'use strict';

// Browser side of Bol Khata. Voice uses the Web Speech API (Chrome and Edge).
// No API key is needed anywhere. Browsers without speech input can type the sale.

const $ = (id) => document.getElementById(id);
const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
const MIC_IDLE = '🎤 Tap and speak';
const MIC_LISTENING = '● Listening… tap to stop';

let pending = null;   // a parsed sale waiting for confirmation
let recognition = null;

function setStatus(message) {
  $('status').textContent = message;
}

// The reply to a spoken or typed command, shown big so it is easy to read.
function showReply(message) {
  const reply = $('reply');
  reply.textContent = message;
  reply.hidden = !message;
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function capitalise(name) {
  const clean = String(name || '').trim();
  return clean ? clean[0].toUpperCase() + clean.slice(1) : '';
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
    throw new Error('Cannot reach the Bol Khata server. Start it with "docker compose up" or "npm start", then reload.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function speak(message) {
  if (!('speechSynthesis' in window) || !message) return;
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(message);
  utterance.lang = $('lang').value;
  speechSynthesis.speak(utterance);
}

// ---------- voice input ----------

function setListening(on) {
  $('mic').classList.toggle('listening', on);
  $('mic').textContent = on ? MIC_LISTENING : MIC_IDLE;
}

function startListening() {
  recognition = new SpeechRecognitionAPI();
  recognition.lang = $('lang').value;
  recognition.interimResults = true;
  recognition.continuous = false;

  recognition.onresult = (event) => {
    $('text').value = Array.from(event.results).map((r) => r[0].transcript).join(' ');
  };
  recognition.onerror = (event) => {
    setStatus(event.error === 'not-allowed'
      ? 'Microphone permission was blocked. Allow it in the browser settings, or type the sale below.'
      : `Could not hear clearly (${event.error}). Try again or type.`);
  };
  recognition.onend = () => {
    recognition = null;
    setListening(false);
    if ($('text').value.trim()) runText();
    else setStatus('Did not hear anything. Tap and try again.');
  };

  recognition.start();
  setListening(true);
  setStatus('Speak now. Example: "do chai, ek samosa, 30 rupaye".');
}

function toggleMic() {
  if (!SpeechRecognitionAPI) {
    setStatus('Voice is not supported in this browser. Type the command below instead.');
    return;
  }
  if (recognition) recognition.stop(); // onend then runs the command
  else startListening();
}

// ---------- running a command or confirming a sale ----------

// Sends what was said or typed to /api/command. A plain sale comes back for confirmation;
// everything else is answered on screen and spoken aloud.
async function runText() {
  const text = $('text').value.trim();
  if (!text) {
    setStatus('Say or type a sale or command first.');
    return;
  }
  try {
    const result = await api('/api/command', { method: 'POST', body: { text } });
    if (result.type === 'sale') {
      pending = result;
      showReply('');
      renderPreview();
      setStatus(pending.understood ? 'Check the sale, then save it.' : 'I did not catch an item. Please check.');
      return;
    }
    $('text').value = '';
    showReply(result.message);
    setStatus('');
    speak(result.message);
    await loadToday();
  } catch (err) {
    setStatus(err.message);
  }
}

function renderPreview() {
  const list = $('items');
  list.replaceChildren();
  for (const item of pending.items) {
    const li = el('li');
    li.append(el('span', item.name), el('strong', `× ${item.qty}`));
    list.append(li);
  }
  if (pending.items.length === 0) list.append(el('li', 'No items yet. Add one by speaking or typing.'));

  $('customer').value = '';
  $('amount').value = pending.amount ?? '';
  $('status-select').value = pending.status;

  const warnings = $('warnings');
  warnings.replaceChildren(...pending.warnings.map((w) => el('li', w)));
  $('preview').hidden = false;
  $('preview').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function save() {
  if (!pending) return;
  const items = pending.items.map((item) => ({ ...item }));
  if (items.length === 0) {
    setStatus('Add at least one item before saving.');
    return;
  }
  const amountValue = $('amount').value.trim();
  const customer = $('customer').value.trim();
  const status = $('status-select').value;
  if (status === 'credit' && !customer) {
    setStatus('Udhaar needs a customer name, so the balance can be tracked. Add it or change the type to Paid.');
    return;
  }
  $('save').disabled = true;
  try {
    await api('/api/entries', {
      method: 'POST',
      body: {
        text: pending.text,
        items,
        amount: amountValue === '' ? null : Number(amountValue),
        status,
        ...(customer ? { customer } : {}),
      },
    });
    const message = customer ? `Saved for ${capitalise(customer)}.` : 'Saved in khata.';
    speak(message);
    setStatus('');
    showReply(message);
    resetInput();
    await loadToday();
  } catch (err) {
    setStatus(err.message);
  } finally {
    $('save').disabled = false;
  }
}

function resetInput() {
  pending = null;
  $('text').value = '';
  $('preview').hidden = true;
}

// ---------- today's khata ----------

async function deleteEntry(id) {
  try {
    await api(`/api/entries/${id}`, { method: 'DELETE' });
    showReply('Entry deleted.');
    await loadToday();
  } catch (err) {
    setStatus(err.message);
  }
}

// Words and colour for one row of the khata.
function describeRow(entry) {
  const who = capitalise(entry.customer);
  const items = (entry.items || []).map((i) => `${i.name} × ${i.qty}`).join(', ');

  if (entry.kind === 'payment') {
    return { title: `${who} paid ₹${entry.amount}`, meta: 'Payment received', cls: 'payment' };
  }
  const amount = entry.amount !== null ? `₹${entry.amount}` : 'no amount';
  if (entry.status === 'credit') {
    const title = who ? `Udhaar for ${who}: ${amount}` : `Udhaar: ${amount}`;
    return { title, meta: items || 'Credit sale', cls: 'credit' };
  }
  const title = items || 'Sale';
  const meta = who ? `${who} · ${amount}` : amount;
  return { title, meta, cls: 'paid' };
}

async function loadToday() {
  try {
    const { entries, summary } = await api('/api/entries');

    $('totals').replaceChildren(
      statBox(`₹${summary.paid}`, 'Paid sales'),
      statBox(`₹${summary.credit}`, 'Udhaar given'),
      statBox(`₹${summary.received}`, 'Payments in'),
      statBox(String(summary.count), 'Sales'),
    );

    const list = $('entries');
    list.replaceChildren();
    for (const entry of entries) {
      const row = describeRow(entry);
      const li = el('li', undefined, row.cls);
      const info = el('div', undefined, 'info');
      info.append(el('div', row.title, 'title'), el('small', row.meta, 'meta'));
      const del = el('button', 'Delete', 'del');
      del.type = 'button';
      del.setAttribute('aria-label', `Delete entry: ${row.title}`);
      del.addEventListener('click', () => deleteEntry(entry.id));
      li.append(info, del);
      list.append(li);
    }

    const empty = $('empty');
    empty.textContent = 'No entries yet today. Tap the mic and say a sale, or type one above.';
    empty.hidden = entries.length > 0;
  } catch (err) {
    $('entries').replaceChildren();
    const empty = $('empty');
    empty.textContent = `Today's khata could not be loaded. ${err.message}`;
    empty.hidden = false;
  }
}

function statBox(value, label) {
  const box = el('div');
  box.append(el('strong', value), el('span', label));
  return box;
}

// ---------- wiring ----------

if (!SpeechRecognitionAPI) {
  $('mic').textContent = 'Voice not available here. Type below.';
  $('mic').disabled = true;
  setStatus('Voice input needs Chrome or Edge. You can still type the command below.');
}
if (!('speechSynthesis' in window)) {
  setStatus('Spoken replies are not available in this browser; results are shown on screen.');
}

$('mic').addEventListener('click', toggleMic);
$('run').addEventListener('click', runText);
$('save').addEventListener('click', save);
$('cancel').addEventListener('click', () => {
  resetInput();
  setStatus('Cancelled.');
});
$('text').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    runText();
  }
});
$('status-select').addEventListener('change', () => {
  if ($('status-select').value === 'credit' && !$('customer').value.trim()) {
    setStatus('Udhaar works best with a customer name. Add it below.');
  }
});

loadToday();
