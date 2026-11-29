// Vercel serverless function for the copilot (the Gemini key stays on the server).
//   POST /api/gemini  -> forwards the conversation to Google Gemini
//   GET  /api/gemini  -> health check: open it in a browser to see if the key and model work
// Self-contained on purpose (no imports) so it runs on Vercel without module-resolution issues.
export const config = { maxDuration: 60 };

const MODELS = ['gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-2.5-flash'];
const PER_CALL_MS = 20000;

function modelList() {
  return [process.env.GEMINI_MODEL, ...MODELS].filter((m, i, a) => m && a.indexOf(m) === i) as string[];
}

async function callGemini(key: string, model: string, payload: any, fast: boolean) {
  const gen = { temperature: 0.2, ...(payload.generationConfig || {}) };
  if (fast) gen.thinkingConfig = model.startsWith('gemini-2.5') ? { thinkingBudget: 0 } : { thinkingLevel: 'low' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PER_CALL_MS);
  const started = Date.now();
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: payload.contents, systemInstruction: payload.systemInstruction, tools: payload.tools, generationConfig: gen }),
    });
    const json: any = await r.json().catch(() => ({}));
    return { status: r.status, ok: r.ok, json, ms: Date.now() - started };
  } catch (e: any) {
    const timedOut = e?.name === 'AbortError';
    return { status: timedOut ? 504 : 502, ok: false, json: { error: { message: timedOut ? `${model} took longer than ${PER_CALL_MS / 1000}s` : `Network error: ${e?.message || e}` } }, ms: Date.now() - started };
  } finally { clearTimeout(timer); }
}

async function run(key: string, payload: any) {
  const tried: any[] = [];
  for (const model of modelList()) {
    let r = await callGemini(key, model, payload, true);
    // If the "fast thinking" setting is not accepted by this model, retry once without it.
    if (r.status === 400 && /thinking/i.test(JSON.stringify(r.json))) r = await callGemini(key, model, payload, false);
    tried.push({ model, status: r.status, ms: r.ms, error: r.ok ? undefined : r.json?.error?.message });
    if (r.ok) return { status: 200, json: { ...r.json, _model: model, _tried: tried } };
    const retry = [404, 429, 500, 503, 504, 502].includes(r.status) || (r.status === 400 && /model/i.test(JSON.stringify(r.json)));
    if (!retry) return { status: r.status, json: { error: { message: r.json?.error?.message || `Gemini error ${r.status}` }, _tried: tried } };
  }
  return { status: 502, json: { error: { message: 'No Gemini model answered: ' + tried.map(t => `${t.model} → ${t.status} ${t.error || ''}`).join('; ') }, _tried: tried } };
}

export default async function handler(req: any, res: any) {
  try {
    const key = process.env.GEMINI_API_KEY;
    if (req.method === 'GET') {
      if (!key) return res.status(200).json({ ok: false, problem: 'GEMINI_API_KEY is not set in Vercel → Settings → Environment Variables (then redeploy).' });
      const out = await run(key, { contents: [{ role: 'user', parts: [{ text: 'Reply with the single word OK.' }] }] });
      const text = out.json?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || '').join('').trim();
      return res.status(200).json({ ok: out.status === 200, reply: text, model: out.json?._model, tried: out.json?._tried, error: out.json?.error?.message });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: { message: 'Use POST' } });
    if (!key) return res.status(503).json({ error: { code: 'no_key', message: 'GEMINI_API_KEY is not set on the server.' } });
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    if (!body || !Array.isArray(body.contents)) return res.status(400).json({ error: { message: 'contents[] is required' } });
    const out = await run(key, body);
    return res.status(out.status).json(out.json);
  } catch (e: any) {
    return res.status(500).json({ error: { message: `Proxy error: ${e?.message || e}` } });
  }
}
