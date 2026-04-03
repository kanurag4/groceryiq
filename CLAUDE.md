# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Running the App

```
# In C:\Expenses (Node.js 18+ required)
set GEMINI_API_KEY=your-key && node server.js
```

Then open **http://localhost:3001** in a browser. Free API key at https://aistudio.google.com → Get API Key.

There are no build steps, no bundler, no compilation. All frontend files are served as static assets directly from `C:\Expenses`.

## Architecture

**Backend (`server.js`)** — tiny Express server with two endpoints:
- `GET /api/health` — pings Ollama at `http://localhost:11434/api/tags` to verify it's running
- `POST /api/parse-receipt` — receives either `{ images: string[] }` (base64 JPEGs, one per PDF page) or `{ rawText: string }` (paste mode), forwards to Ollama's `llava` model via `/api/generate`, returns `{ content: [{ text: string }] }` containing a JSON receipt object

**Frontend (plain HTML/JS, no framework)** — script load order matters:
1. `js/parser.js` — defines `CATEGORY_COLORS`, `ALL_CATEGORIES`, PDF→image conversion via PDF.js, and the two public functions: `processReceiptFile(file, onProgress)` and `processReceiptText(rawText, store, date, onProgress)`
2. `js/charts.js` — Chart.js wrappers; reads `CATEGORY_COLORS` from `parser.js` scope
3. `js/app.js` — all UI state, localStorage, event wiring; reads `CATEGORY_COLORS` and `ALL_CATEGORIES` from `parser.js` scope

**Data flow for a PDF upload:**
1. Browser renders PDF pages to JPEG canvases via PDF.js (`pdfToImages` in `parser.js`)
2. Base64 images POSTed to `/api/parse-receipt`
3. Server sends images + structured prompt to Ollama `llava`
4. Ollama returns JSON; `parseClaudeResponse()` normalises it into a receipt object
5. Receipt stored in `localStorage` under key `groceryiq_receipts`

## Key Globals

`window.CUSTOM_RULES` — array of `{ keyword, category }` loaded from `localStorage` (`groceryiq_rules`) by `app.js` at boot. `parser.js` checks this array in `parseClaudeResponse` after Ollama categorises items — custom rules take priority.

## Changing the AI Backend

The Gemini model is set via the URL constant at the top of `server.js` (`gemini-1.5-flash`). The prompt is inline in the `POST /api/parse-receipt` handler. The response shape the server returns (`{ content: [{ text }] }`) is intentionally kept identical to the Anthropic API shape so `parser.js` doesn't need to change if the backend is swapped.

## Data Persistence

All data lives in the browser's `localStorage` — nothing is written to disk on the server side. Receipts survive page refreshes but are browser/profile-specific.

- `groceryiq_receipts` — array of receipt objects
- `groceryiq_rules` — array of custom categorisation rules
