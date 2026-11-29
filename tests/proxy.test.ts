import { describe, it, expect } from 'vitest';
import { proxyGemini } from '../server/geminiProxy';
describe('gemini proxy', () => {
  it('needs a key', async () => { expect((await proxyGemini({ contents: [] }, {})).status).toBe(503); });
  it('falls back when a model is missing, keeps the key in a header', async () => {
    const urls: string[] = []; const heads: any[] = [];
    const fake: any = async (url: string, init: any) => { urls.push(url); heads.push(init.headers);
      if (url.includes('gemini-3.8-flash')) return new Response(JSON.stringify({ error: { message: 'model not found' } }), { status: 404 });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'hi' }] } }] }), { status: 200 }); };
    const r = await proxyGemini({ contents: [{ role: 'user', parts: [{ text: 'x' }] }] }, { GEMINI_API_KEY: 'k' }, fake);
    expect(r.status).toBe(200); expect(r.json._model).toBe('gemini-3-flash-preview');
    expect(urls[0]).not.toContain('key='); expect(heads[0]['x-goog-api-key']).toBe('k');
  });
  it('does not retry on a bad request', async () => {
    let n = 0; const fake: any = async () => { n++; return new Response(JSON.stringify({ error: { message: 'Invalid argument' } }), { status: 400 }); };
    const r = await proxyGemini({ contents: [] }, { GEMINI_API_KEY: 'k' }, fake); expect(r.status).toBe(400); expect(n).toBe(1);
  });
  it('moves on when a model stalls, then skips it', async () => {
    const urls: string[] = [];
    const fake: any = (url: string, init: any) => { urls.push(url);
      if (url.includes('/slow-model:')) return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))));
      return Promise.resolve(new Response(JSON.stringify({ candidates: [] }), { status: 200 })); };
    const call = () => proxyGemini({ contents: [] }, { GEMINI_API_KEY: 'k', GEMINI_MODEL: 'slow-model' }, fake, 30);
    const first = await call(); expect(first.status).toBe(200); expect(urls).toHaveLength(2);
    urls.length = 0; await call(); expect(urls).toHaveLength(1); expect(urls[0]).not.toContain('slow-model');
  });
});
