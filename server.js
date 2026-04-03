const express = require('express');
const app  = express();
const port = 3001;

app.use(express.json({ limit: '60mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: !!process.env.GEMINI_API_KEY });
});

app.post('/api/parse-receipt', async (req, res) => {
  console.log('Received request to /api/parse-receipt');

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'GEMINI_API_KEY not set' });
  }

  try {
    const { fileBase64, mediaType, rawText } = req.body;

    const PROMPT = `You are a grocery receipt parser. Extract every purchased item.
Return ONLY a valid JSON object — no markdown, no explanation:
{
  "storeName": "store name or Unknown",
  "date": "YYYY-MM-DD or null",
  "items": [{ "name": "ITEM NAME", "price": 0.00, "category": "Category" }],
  "subtotal": 0.00,
  "tax": 0.00,
  "total": 0.00
}
Category must be one of: Produce, Dairy, Meat, Bakery, Beverages, Snacks, Frozen, Pantry, Household, Other
Do NOT include totals, taxes, discounts, or payment lines as items. Return ONLY the JSON.`;

    const parts = rawText
      ? [{ text: `Receipt text:\n${rawText}\n\n${PROMPT}` }]
      : [{ inline_data: { mime_type: mediaType, data: fileBase64 } }, { text: PROMPT }];

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
        }),
      }
    );

    const data = await geminiRes.json();
    if (!geminiRes.ok) {
      return res.status(geminiRes.status).json({ error: data.error?.message || JSON.stringify(data) });
    }

    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return res.status(500).json({ error: 'Empty response from Gemini' });

    res.status(200).json({ content: [{ text }] });

  } catch (error) {
    console.error('Error processing receipt:', error);
    res.status(500).json({ error: error.message });
  }
});

app.use(express.static(__dirname));

app.listen(port, () => {
  console.log(`\n  GroceryIQ running at http://localhost:${port}\n`);
});
