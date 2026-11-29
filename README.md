# Bol Khata: speak a sale, save it to the khata

A voice-first ledger for small shops and street vendors in India (Livelihoods and small business theme).
The shopkeeper taps the mic, says a sale in Hindi or English, checks the parsed result, and saves it.

Example: "teen chai, do samosa, 150 rupaye" becomes 3 chai, 2 samosa, amount ₹150.
"Paanch chai udhaar" records 5 chai as credit (udhaar), with the amount to be filled in.

## Run with Docker (one command)

```
docker compose up
```

Then open http://localhost:3000

No API keys are needed. The app starts without a `.env` file.

## Run without Docker

Requires Node.js 18 or newer.

```
npm start
```

Then open http://localhost:3000

## Using voice

- Use Chrome or Edge on desktop or Android. Voice input uses the browser's built-in speech recognition.
- Allow microphone access when the browser asks.
- Choose Hindi or English before tapping the mic.
- Other browsers can still type the sale in the text box.

## Tests

```
npm test
```

## How it works

| Part | File |
| --- | --- |
| Sale parser (Hindi and English number words, rupee amount, udhaar) | `lib/parse.js` |
| HTTP server, JSON storage, validation | `server.js` |
| Voice UI and confirmation screen | `public/index.html`, `public/app.js`, `public/styles.css` |
| Docker setup | `Dockerfile`, `docker-compose.yml` |

Saved entries go to `data/entries.json` (mounted as a volume in Docker).

## Limits of this prototype

- Parsing is rule-based. It handles simple "quantity item" phrases, not full sentences.
- Speech accuracy depends on the browser and background noise.
- Storage is a single JSON file, which suits one shop on one device.
