// ──────────────────────────────────────────────
// CATEGORY COLORS  (used by charts.js and app.js)
// ──────────────────────────────────────────────
const CATEGORY_COLORS = {
  Produce:   '#22c55e',
  Dairy:     '#60a5fa',
  Meat:      '#f43f5e',
  Bakery:    '#f59e0b',
  Beverages: '#06b6d4',
  Snacks:    '#a78bfa',
  Frozen:    '#38bdf8',
  Pantry:    '#fb923c',
  Household: '#94a3b8',
  Other:     '#cbd5e1',
};

const ALL_CATEGORIES = Object.keys(CATEGORY_COLORS);

// ──────────────────────────────────────────────
// HELPERS
// ──────────────────────────────────────────────
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload  = () => resolve(reader.result.split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function getMediaType(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  const map = {
    pdf:  'application/pdf',
    jpg:  'image/jpeg',
    jpeg: 'image/jpeg',
    png:  'image/png',
    webp: 'image/webp',
    gif:  'image/gif',
    heic: 'image/heic',
  };
  return map[ext] || file.type || 'application/octet-stream';
}

// ──────────────────────────────────────────────
// PARSE CLAUDE'S JSON RESPONSE
// ──────────────────────────────────────────────
function parseClaudeResponse(text, filename) {
  // Strip any accidental markdown fences Claude might add
  const clean = text.replace(/```(?:json)?\n?/g, '').replace(/```/g, '').trim();

  let parsed;
  try {
    parsed = JSON.parse(clean);
  } catch {
    // Try to extract JSON object if there's surrounding text
    const match = clean.match(/\{[\s\S]*\}/);
    if (!match) throw new Error('Claude did not return valid JSON. Raw response:\n' + text.slice(0, 400));
    parsed = JSON.parse(match[0]);
  }

  const items = (parsed.items || [])
    .map(item => ({
      name:     String(item.name || '').toUpperCase().trim(),
      price:    Math.round(parseFloat(item.price || 0) * 100) / 100,
      category: ALL_CATEGORIES.includes(item.category) ? item.category : 'Other',
    }))
    .filter(item => item.name.length > 0 && item.price > 0);

  // Apply user-defined custom rules on top of Claude's categorisation
  const ruledItems = items.map(item => {
    const lower = item.name.toLowerCase();
    for (const rule of (window.CUSTOM_RULES || [])) {
      if (lower.includes(rule.keyword.toLowerCase())) {
        return { ...item, category: rule.category };
      }
    }
    return item;
  });

  const itemsTotal = ruledItems.reduce((s, i) => s + i.price, 0);
  const total      = parseFloat(parsed.total)    || itemsTotal;
  const subtotal   = parseFloat(parsed.subtotal) || itemsTotal;
  const tax        = parseFloat(parsed.tax)       || 0;

  let date    = null;
  let dateAuto = true;
  if (parsed.date) {
    const d = new Date(parsed.date);
    if (!isNaN(d.getTime())) { date = d; dateAuto = false; }
  }

  return {
    id:          `rcpt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    filename,
    storeName:   (parsed.storeName || 'Unknown Store').trim(),
    date:        date ? date.toISOString() : new Date().toISOString(),
    dateAuto,
    items:       ruledItems,
    itemCount:   ruledItems.length,
    subtotal,
    tax,
    total,
    processedAt: new Date().toISOString(),
  };
}

// ──────────────────────────────────────────────
// CALL LOCAL SERVER → GEMINI
// ──────────────────────────────────────────────
async function callServer(body, onProgress) {
  onProgress?.('Sending to Gemini…');
  const res = await fetch('/api/parse-receipt', {
    method:  'POST',
    headers: { 'content-type': 'application/json' },
    body:    JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Server error ${res.status}`);
  if (data.error) throw new Error(data.error);
  return data.content[0].text;
}

// ──────────────────────────────────────────────
// PUBLIC: process a File (PDF or image)
// Gemini reads PDFs and images natively — send raw base64 directly
// ──────────────────────────────────────────────
async function processReceiptFile(file, onProgress) {
  onProgress?.('Reading file…');
  const [fileBase64, mediaType] = await Promise.all([
    fileToBase64(file),
    Promise.resolve(getMediaType(file)),
  ]);
  const text = await callServer({ fileBase64, mediaType, filename: file.name }, onProgress);
  onProgress?.('Parsing response…');
  return parseClaudeResponse(text, file.name);
}

// ──────────────────────────────────────────────
// PUBLIC: process pasted plain text
// ──────────────────────────────────────────────
async function processReceiptText(rawText, storeName, dateStr, onProgress) {
  const text = await callServer({ rawText }, onProgress);
  const receipt = parseClaudeResponse(text, 'pasted-receipt.txt');

  // Override store/date if user provided them
  if (storeName) receipt.storeName = storeName.trim();
  if (dateStr) {
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) { receipt.date = d.toISOString(); receipt.dateAuto = false; }
  }
  return receipt;
}
