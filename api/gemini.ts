// Vercel serverless function: POST /api/gemini  →  Google Gemini generateContent (key stays server-side).
import { proxyGemini } from '../server/geminiProxy';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') { res.status(405).json({ error: { message: 'POST only' } }); return; }
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const out = await proxyGemini(body, process.env as any);
    res.status(out.status).json(out.json);
  } catch (e: any) {
    res.status(500).json({ error: { message: e?.message || 'Proxy error' } });
  }
}
