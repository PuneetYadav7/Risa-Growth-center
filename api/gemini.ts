// Vercel serverless function: POST /api/gemini -> Google Gemini (the key stays on the server).
// Self-contained on purpose: no imports, so it runs on Vercel without module-resolution issues.
const MODELS = ['gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-2.5-flash'];

export default async function handler(req: any, res: any) {
  try {
    if (req.method !== 'POST') return res.status(405).json({ error: { message: 'POST only' } });
    const key = process.env.GEMINI_API_KEY;
    if (!key) return res.status(503).json({ error: { code: 'no_key', message: 'GEMINI_API_KEY is not set on the server.' } });
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    if (!body || !Array.isArray(body.contents)) return res.status(400).json({ error: { message: 'contents[] is required' } });
    const models = [process.env.GEMINI_MODEL, ...MODELS].filter((m, i, a) => m && a.indexOf(m) === i) as string[];
    let last: any = { status: 500, json: { error: { message: 'No model answered.' } } };
    for (const model of models) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: body.contents, systemInstruction: body.systemInstruction, tools: body.tools, generationConfig: body.generationConfig ?? { temperature: 0.2 } }),
      });
      const json: any = await r.json().catch(() => ({}));
      if (r.ok) return res.status(200).json({ ...json, _model: model });
      last = { status: r.status, json: { ...json, _model: model } };
      const retry = [404, 429, 503].includes(r.status) || (r.status === 400 && /model/i.test(JSON.stringify(json)));
      if (!retry) break;
    }
    return res.status(last.status).json(last.json);
  } catch (e: any) {
    return res.status(500).json({ error: { message: `Proxy error: ${e?.message || e}` } });
  }
}
