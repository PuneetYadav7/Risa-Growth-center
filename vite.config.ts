import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { proxyGemini } from './server/geminiProxy';

// Local dev: serve POST /api/gemini with the same proxy the Vercel function uses.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), {
      name: 'local-gemini-api',
      configureServer(server) {
        server.middlewares.use('/api/gemini', async (req, res) => {
          if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
          let raw = ''; for await (const c of req) raw += c;
          const out = await proxyGemini(JSON.parse(raw || '{}'), { ...process.env, ...env });
          res.statusCode = out.status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(out.json));
        });
      },
    }],
  };
});
