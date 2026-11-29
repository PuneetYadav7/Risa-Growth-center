// Server-side Gemini proxy core (used by the Vercel function and the local dev server).
// Keeps GEMINI_API_KEY on the server. Tries the configured model first, then fallbacks.
export const DEFAULT_MODELS = ['gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-2.5-flash'];

export interface ProxyBody { contents: any[]; systemInstruction?: any; tools?: any[]; generationConfig?: any }

export async function proxyGemini(body: ProxyBody, env: Record<string, string | undefined>, fetchImpl: typeof fetch = fetch) {
  const key = env.GEMINI_API_KEY;
  if (!key) return { status: 503, json: { error: { code: 'no_key', message: 'GEMINI_API_KEY is not set on the server.' } } };
  if (!body || !Array.isArray(body.contents)) return { status: 400, json: { error: { code: 'bad_request', message: 'contents[] is required' } } };
  const size = JSON.stringify(body).length;
  if (size > 900_000) return { status: 413, json: { error: { code: 'too_large', message: 'Conversation too long; start a new chat.' } } };
  const models = [...new Set([env.GEMINI_MODEL, ...DEFAULT_MODELS].filter(Boolean) as string[])];
  let last: any = null;
  for (const model of models) {
    const r = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: body.contents, systemInstruction: body.systemInstruction, tools: body.tools, generationConfig: body.generationConfig ?? { temperature: 0.2 } }),
    });
    const json = await r.json().catch(() => ({}));
    if (r.ok) return { status: 200, json: { ...json, _model: model } };
    last = { status: r.status, json: { ...json, _model: model } };
    // try the next model only if this one is unavailable or rate-limited
    if (![404, 429, 503].includes(r.status) && !(r.status === 400 && /model/i.test(JSON.stringify(json)))) break;
  }
  return last;
}
