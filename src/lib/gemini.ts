// Browser side of the copilot loop: send the conversation to /api/gemini, run any tool calls locally
// against live data, send results back, repeat until the model answers in text.
import { TOOL_DECLARATIONS, systemPrompt, runTool, ToolCtx, PendingAction } from './copilot';

export interface GeminiPart { text?: string; functionCall?: { name: string; args?: any; id?: string }; functionResponse?: any; thoughtSignature?: string; thought?: boolean }
export interface GeminiContent { role: 'user' | 'model'; parts: GeminiPart[] }
export interface ToolTrace { name: string; args: any; ok: boolean; summary: string }

const BYO_KEY = 'risa-gemini-key';
export const getUserKey = () => { try { return localStorage.getItem(BYO_KEY) || ''; } catch { return ''; } };
export const setUserKey = (k: string) => { try { k ? localStorage.setItem(BYO_KEY, k) : localStorage.removeItem(BYO_KEY); } catch { /* ignore */ } };

async function callModel(body: any): Promise<any> {
  let r: Response | null = null;
  try { r = await fetch('/api/gemini', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch { r = null; }
  if (r && r.ok) return r.json();
  const err = r ? await r.json().catch(() => ({})) : {};
  // Fallback: a key the user pasted in Settings (used only from this browser).
  const key = getUserKey();
  if (key && (!r || r.status === 404 || r.status === 503 || r.status === 405)) {
    const model = 'gemini-3.8-flash';
    let g: Response;
    try { g = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) }); }
    catch { throw new Error('Could not reach the AI service. Check your connection and retry.'); }
    if (g.ok) return { ...(await g.json()), _model: model };
    const ge = await g.json().catch(() => ({}));
    throw new Error(ge?.error?.message || `Gemini error ${g.status}`);
  }
  if (r?.status === 503 && err?.error?.code === 'no_key') throw new Error('The AI copilot needs a Gemini API key: set GEMINI_API_KEY on the server, or paste a key in Settings.');
  if (r?.status === 429) throw new Error('The Gemini free tier is rate-limited right now. Wait a minute and try again.');
  throw new Error(err?.error?.message || (r ? `AI service error ${r.status}` : 'Could not reach the AI service.'));
}

export interface TurnResult { contents: GeminiContent[]; text: string; traces: ToolTrace[]; pending: PendingAction[]; model?: string }

export async function runTurn(history: GeminiContent[], userText: string, getCtx: () => ToolCtx, onProgress?: (traces: ToolTrace[]) => void): Promise<TurnResult> {
  const contents: GeminiContent[] = [...history, { role: 'user', parts: [{ text: userText }] }];
  const traces: ToolTrace[] = []; const pending: PendingAction[] = [];
  let model: string | undefined;
  for (let step = 0; step < 8; step++) {
    const ctx = getCtx();
    const resp = await callModel({ systemInstruction: { parts: [{ text: systemPrompt(ctx.asOf, ctx.pageContext) }] }, contents, tools: [{ functionDeclarations: TOOL_DECLARATIONS }], generationConfig: { temperature: 0.2 } });
    model = resp._model || model;
    const cand = resp?.candidates?.[0];
    const parts: GeminiPart[] = cand?.content?.parts || [];
    if (!parts.length) {
      const why = cand?.finishReason || resp?.promptFeedback?.blockReason || 'empty response';
      return { contents, text: `I couldn't produce an answer (${why}). Try rephrasing the question.`, traces, pending, model };
    }
    contents.push({ role: 'model', parts });
    const calls = parts.filter(p => p.functionCall);
    if (!calls.length) {
      const text = parts.filter(p => p.text && !p.thought).map(p => p.text).join('').trim();
      return { contents, text: text || 'No answer was returned.', traces, pending, model };
    }
    const responses: GeminiPart[] = calls.map(p => {
      const fc = p.functionCall!;
      try {
        const out = runTool(fc.name, fc.args, ctx);
        if (out.pending) pending.push(out.pending);
        traces.push({ name: fc.name, args: fc.args, ok: true, summary: summarise(out.result) });
        return { functionResponse: { name: fc.name, id: fc.id, response: { result: out.result } } };
      } catch (e: any) {
        traces.push({ name: fc.name, args: fc.args, ok: false, summary: e.message });
        return { functionResponse: { name: fc.name, id: fc.id, response: { error: e.message } } };
      }
    });
    contents.push({ role: 'user', parts: responses });
    onProgress?.([...traces]);
  }
  return { contents, text: 'I stopped after several tool calls without a final answer. Try a narrower question.', traces, pending, model };
}

function summarise(r: any): string {
  if (r == null) return 'ok';
  if (r.error) return `error: ${r.error}`;
  if (r.value !== undefined) return `= ${r.value}`;
  if (r.status === 'awaiting_user_confirmation') return 'drafted, awaiting your confirmation';
  if (Array.isArray(r.campaigns)) return `${r.campaigns.length} campaign(s)`;
  if (Array.isArray(r.segments)) return `${r.segments.length} segments`;
  if (Array.isArray(r.weeks)) return `${r.weeks.length} weeks`;
  if (r.count !== undefined) return `${r.count} rows`;
  return 'ok';
}
