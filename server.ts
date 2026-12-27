import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAdminServices } from './api/_lib/firebaseAdmin.js';
import {
  ExtractExpensesError,
  extractExpensesFromImage,
} from './api/_lib/extractExpenses.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10mb' }));

  app.post('/api/extract-expenses', async (req, res) => {
    const authHeader = req.headers.authorization;
    const bearer = Array.isArray(authHeader) ? authHeader[0] : authHeader;
    const idToken = bearer?.startsWith('Bearer ') ? bearer.slice(7).trim() : '';

    if (!idToken) {
      res.status(401).json({ error: '로그인이 필요합니다.' });
      return;
    }

    try {
      const { auth } = getAdminServices();
      const decoded = await auth.verifyIdToken(idToken);
      if (!decoded.email_verified) {
        res.status(403).json({ error: '이메일 인증이 완료된 계정만 사용할 수 있습니다.' });
        return;
      }
    } catch (err) {
      console.error('extract-expenses auth error:', err);
      res.status(401).json({ error: '인증 정보를 확인하지 못했습니다. 다시 로그인해 주세요.' });
      return;
    }

    const body =
      typeof req.body === 'object' && req.body !== null
        ? (req.body as Record<string, unknown>)
        : {};

    try {
      const result = await extractExpensesFromImage({
        mimeType: body.mimeType,
        imageBase64: body.imageBase64,
        accounts: body.accounts,
        tags: body.tags,
        todayISO: body.todayISO,
      });
      res.status(200).json(result);
    } catch (err) {
      if (err instanceof ExtractExpensesError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('extract-expenses error:', err);
      res.status(500).json({ error: '사진 분석 처리 중 서버 오류가 발생했습니다.' });
    }
  });

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(disableHmr
          ? { ws: false, hmr: false }
          : { ws: { server: httpServer } }),
      },
      appType: 'spa',
    });
    if (disableHmr) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed) {
            next();
            return;
          }
          // Vite 8 still invokes transport.connect() even when ws/hmr are false.
          const code = transformed.code.replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR disabled: WebSocket connect skipped */'
          );
          res
            .setHeader('Cache-Control', 'no-cache')
            .type('application/javascript')
            .send(code);
        } catch (err) {
          next(err);
        }
      });
    }
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
