# Bol Khata: speak a sale, save it to the khata

A voice-first ledger for small shops and street vendors in India (Livelihoods and small business theme).
The shopkeeper starts a conversation with one tap, says a sale, udhaar, payment or balance in Hindi or English,
and the app writes it in the khata and answers aloud.

Examples:

- "teen chai, do samosa, 150 rupaye" becomes 3 chai, 2 samosa, amount ₹150. The app reads it back and asks "Save karun?". Say "haan" to save or "nahi" to cancel.
- "Ramesh ko 200 udhaar" records ₹200 credit for Ramesh.
- "Ramesh ne 50 diye" records a ₹50 payment from Ramesh.
- "Ramesh ka baaki kitna hai" tells Ramesh's balance.

## Run with Docker (one command)

```
docker compose up
```

Then open http://localhost:3001

## Run without Docker

Requires Node.js 18 or newer.

```
npm start
```

Then open http://localhost:3001

No API keys are needed. The app starts without a `.env` file. Set `PORT` only if you want a different port.

## The app

The sidebar lists the features. **Bol Khata** expands to its sections; the other features sit below it as placeholders, ready to be built.

| Section | What it does |
| --- | --- |
| Conversation | Start the conversation with one tap (or press Space). The chat shows every command and reply. |
| Today's sales | Every sale today, filterable by All, Paid or Udhaar. Entries can be deleted. |
| Udhaar | Customers from the last 30 days with their live balance. Record a payment or add udhaar from the form. |
| Payments | Payments received in the last 30 days, with a total. |
| Reports | The last 7 days as a bar chart, totals, and the top-selling items. |

The top bar has a search box (press `/` to focus it; it filters the page you are on) and a bell that shows how many udhaar sales were given today.

## Voice commands

| Say | Result |
| --- | --- |
| "teen chai, do samosa, 150 rupaye" | A sale. Confirm with "haan" or "nahi", or with the buttons. |
| "Ramesh ko 200 udhaar" | Udhaar for Ramesh. |
| "Ramesh ne 50 diye" | Payment from Ramesh. |
| "Ramesh ka baaki kitna hai" | Ramesh's balance. |
| "aaj kitna becha" | Today's total. |
| "last wali cancel karo" | Removes the last entry of today. |

Voice uses the browser's speech recognition. Use Chrome or Edge on desktop or Android, and allow microphone access when the browser asks. Choose Hindi or English before you start. Every browser can type the command instead.

## Tests

```
npm test
```

## API

| Method and path | Purpose |
| --- | --- |
| `GET /api/health` | Server check |
| `GET /api/entries?date=YYYY-MM-DD` | Entries and totals for a day (default: today) |
| `POST /api/entries` | Save a confirmed sale or udhaar entry |
| `DELETE /api/entries/:id` | Delete an entry |
| `POST /api/command` | Run a spoken or typed command: undo, total, balance, udhaar, payment, or a sale to confirm |
| `POST /api/parse` | Parse a sale without saving it |

## Project layout

| Part | File |
| --- | --- |
| Sale parser (Hindi and English number words, rupee amount, udhaar) | `lib/parse.js` |
| Command rules (udhaar, payment, balance, total, undo) | `lib/commands.js` |
| Ledger helpers (balances, last entry, descriptions) | `lib/ledger.js` |
| HTTP server, JSON storage, validation, static files | `server.js` |
| Screen structure | `public/index.html` |
| Behaviour: conversation loop, confirm sheet, features, search | `public/app.js` |
| Look and layout (desktop sidebar, phone tab bar and drawer, light and dark theme) | `public/styles.css` |
| Tests | `test/parse.test.js`, `test/commands.test.js` |
| Docker setup | `Dockerfile`, `docker-compose.yml` |

To add a feature to the sidebar, add an entry to the `FEATURES` list at the top of `public/app.js`.

Saved entries go to `data/entries.json` (mounted as a volume in Docker). That folder is git-ignored.

## Limits of this prototype

- Parsing is rule-based. It handles simple "quantity item" phrases and the command patterns above, not full sentences.
- Speech accuracy depends on the browser and background noise. Voice cannot be tested without a microphone.
- Udhaar and payment lists cover the last 30 days, and reports cover the last 7 days. Balances are all-time.
- Storage is a single JSON file, which suits one shop on one device.
- There is no sign-in yet. Authentication is planned for later.
