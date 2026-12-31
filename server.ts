import 'dotenv/config';
import express, { type Request } from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface StoredContactMessage {
  id: string;
  name: string;
  email: string;
  message: string;
  createdAt: string;
  emailed: boolean;
}

interface StoreData {
  contactMessages: StoredContactMessage[];
}

let store: StoreData = { contactMessages: [] };
let writeChain: Promise<void> = Promise.resolve();

async function loadStore(): Promise<void> {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STORE_PATH)) {
    store = { contactMessages: [] };
    await persistStore();
    return;
  }
  try {
    const raw = await fsp.readFile(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    store = {
      contactMessages: Array.isArray(parsed.contactMessages) ? parsed.contactMessages : [],
    };
  } catch (err) {
    console.error('[store] Nie udało się odczytać data/store.json, tworzę świeży stan:', err);
    store = { contactMessages: [] };
    await persistStore();
  }
}

function persistStore(): Promise<void> {
  const snapshot = JSON.stringify(store, null, 2);
  writeChain = writeChain
    .then(async () => {
      await fsp.mkdir(DATA_DIR, { recursive: true });
      const tmpPath = `${STORE_PATH}.tmp`;
      await fsp.writeFile(tmpPath, snapshot, 'utf8');
      await fsp.rename(tmpPath, STORE_PATH);
    })
    .catch((err) => {
      console.error('[store] Błąd zapisu data/store.json:', err);
    });
  return writeChain;
}

const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

function pruneExpiredRateLimits(now: number): void {
  if (rateLimitBuckets.size < 500) return;
  for (const [key, entry] of rateLimitBuckets) {
    if (now > entry.resetAt) rateLimitBuckets.delete(key);
  }
}

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function consumeRateLimit(scope: string, key: string, maxRequests: number, windowSeconds: number): boolean {
  const bucketKey = `${scope}:${key}`;
  const now = Date.now();
  pruneExpiredRateLimits(now);
  const entry = rateLimitBuckets.get(bucketKey);
  if (!entry || now > entry.resetAt) {
    rateLimitBuckets.set(bucketKey, { count: 1, resetAt: now + windowSeconds * 1000 });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

function getSmtpTransporter() {
  const host = String(process.env.SMTP_HOST || '').trim();
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '').trim();
  if (!host || !user || !pass) return null;
  const port = Number(process.env.SMTP_PORT || 587);
  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  });
}

async function sendContactEmailIfConfigured(name: string, email: string, message: string): Promise<boolean> {
  const transporter = getSmtpTransporter();
  const to = String(process.env.CONTACT_TO_EMAIL || process.env.ADMIN_EMAIL || '').trim();
  if (!transporter || !to) return false;
  try {
    await transporter.sendMail({
      from: String(process.env.SMTP_FROM || process.env.SMTP_USER || '').trim(),
      to,
      replyTo: email,
      subject: `Rozkrój Pro — wiadomość od ${name || email}`,
      text: `Nadawca: ${name || '—'} <${email}>\n\n${message}`,
    });
    return true;
  } catch (err) {
    console.warn('[smtp] Błąd wysyłki wiadomości:', err);
    return false;
  }
}

async function bootstrap() {
  await loadStore();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, mode: 'invite-only', engine: 'client-side' });
  });

  app.get('/api/config/public', (_req, res) => {
    res.json({
      ok: true,
      mode: 'invite-only',
      engine: 'client-side',
      smtpEnabled: Boolean(getSmtpTransporter()),
    });
  });

  app.post('/api/contact', async (req, res) => {
    const ip = getClientIp(req);
    if (!consumeRateLimit('contact', ip, 6, 3600)) {
      res.status(429).json({ ok: false, error: 'Zbyt wiele wiadomości. Spróbuj ponownie później.' });
      return;
    }
    const name = String(req.body?.name || '').trim().slice(0, 100);
    const email = String(req.body?.email || '').trim().slice(0, 254);
    const message = String(req.body?.message || '').trim().slice(0, 5000);
    if (!email || !EMAIL_REGEX.test(email) || !message) {
      res.status(400).json({ ok: false, error: 'Podaj poprawny adres e-mail i treść wiadomości.' });
      return;
    }
    const emailed = await sendContactEmailIfConfigured(name, email, message);
    store.contactMessages.unshift({
      id: `msg_${crypto.randomBytes(8).toString('hex')}`,
      name,
      email,
      message,
      createdAt: new Date().toISOString(),
      emailed,
    });
    if (store.contactMessages.length > 500) {
      store.contactMessages = store.contactMessages.slice(0, 500);
    }
    await persistStore();
    res.json({ ok: true, emailed });
  });

  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(hmrDisabled ? { hmr: false, ws: false } : { ws: { server: httpServer } }),
      },
      plugins: hmrDisabled
        ? [
            {
              name: 'disable-vite-hmr-client-connect',
              enforce: 'post',
              transform(code, id) {
                if (id.replace(/\\/g, '/').includes('/vite/dist/client/client.mjs')) {
                  return code
                    .replace(
                      '}, transport, async function importUpdatedModule(',
                      '}, { async connect() {}, async disconnect() {}, send() { return Promise.resolve(); } }, async function importUpdatedModule(',
                    )
                    .replace(
                      'transport.connect(createHMRHandler(handleMessage));',
                      '/* HMR disabled: skip WebSocket connect */',
                    )
                    .replace(
                      'setupForwardConsoleHandler(transport, forwardConsole);',
                      '/* HMR disabled: skip forwardConsole */',
                    );
                }
              },
            },
          ]
        : [],
      appType: 'spa',
    });
    app.get(['/admin', '/admin.html'], async (req, res, next) => {
      try {
        const htmlPath = path.resolve(__dirname, 'admin.html');
        const template = await fsp.readFile(htmlPath, 'utf8');
        const html = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.get('/admin', (_req, res) => {
      res.sendFile(path.join(distDir, 'admin.html'));
    });
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[server] Rozkrój Pro działa na http://localhost:${PORT} (tryb: invite-only, silnik: client-side)`);
  });
}

bootstrap().catch((err) => {
  console.error('[server] Krytyczny błąd startu serwera:', err);
  process.exit(1);
});
