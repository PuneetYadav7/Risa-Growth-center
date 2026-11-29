// Server-side Gemini proxy core (used by the Vercel function and the local dev server).
// Keeps GEMINI_API_KEY on the server. Tries the configured model first, then fallbacks.
export const DEFAULT_MODELS = ['gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-2.5-flash'];

export interface ProxyBody { contents: any[]; systemInstruction?: any; tools?: any[]; generationConfig?: any }

// A model that stalls must not hang the chat: give each one a time limit, then skip it for a while.
export const MODEL_TIMEOUT_MS = 25_000;
const SKIP_FOR_MS = 10 * 60_000;
const stalled = new Map<string, number>();

export async function proxyGemini(body: ProxyBody, env: Record<string, string | undefined>, fetchImpl: typeof fetch = fetch, timeoutMs = MODEL_TIMEOUT_MS) {
  const key = env.GEMINI_API_KEY;
  if (!key) return { status: 503, json: { error: { code: 'no_key', message: 'GEMINI_API_KEY is not set on the server.' } } };
  if (!body || !Array.isArray(body.contents)) return { status: 400, json: { error: { code: 'bad_request', message: 'contents[] is required' } } };
  const size = JSON.stringify(body).length;
  if (size > 900_000) return { status: 413, json: { error: { code: 'too_large', message: 'Conversation too long; start a new chat.' } } };
  const all = [...new Set([env.GEMINI_MODEL, ...DEFAULT_MODELS].filter(Boolean) as string[])];
  const isStalled = (m: string) => (stalled.get(m) || 0) > Date.now();
  const models = [...all.filter(m => !isStalled(m)), ...all.filter(isStalled)];
  let last: any = null;
  for (const model of models) {
    let r: Response, json: any;
    try {
      const signal = AbortSignal.timeout(timeoutMs);
      r = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, signal,
        body: JSON.stringify({ contents: body.contents, systemInstruction: body.systemInstruction, tools: body.tools, generationConfig: body.generationConfig ?? { temperature: 0.2 } }),
      });
      json = await r.json().catch(e => { if (signal.aborted) throw e; return {}; });
    } catch {
      stalled.set(model, Date.now() + SKIP_FOR_MS);
      // Keep an earlier, more useful error (such as a rate limit) over this one.
      last ||= { status: 504, json: { error: { code: 'timeout', message: 'The AI service did not reply in time. Please retry.' }, _model: model } };
      continue;
    }
    if (r.status === 503) stalled.set(model, Date.now() + SKIP_FOR_MS);
    if (r.ok) return { status: 200, json: { ...json, _model: model } };
    last = { status: r.status, json: { ...json, _model: model } };
    // try the next model only if this one is unavailable or rate-limited
    if (![404, 429, 503].includes(r.status) && !(r.status === 400 && /model/i.test(JSON.stringify(json)))) break;
  }
  return last;
}
