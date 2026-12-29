import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import { createServer as createViteServer } from 'vite';
import { verifyFirebaseIdToken, checkUserAllowlisted } from './server/auth.ts';
import { runServerOptimization } from './server/solver.ts';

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

// ── Rate limiter ───────────────────────────────────────────────────────────
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

function consumeRateLimit(scope: string, key: string, maxRequests: number, windowSeconds: number): boolean {
  const bucketKey = `${scope}:${key}`;
  const now = Date.now();
  const entry = rateLimitBuckets.get(bucketKey);
  if (!entry || now > entry.resetAt) {
    rateLimitBuckets.set(bucketKey, { count: 1, resetAt: now + windowSeconds * 1000 });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

// ── Opcjonalna wysyłka e-mail SMTP ─────────────────────────────────────────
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

function extractBearerToken(req: Request): string {
  const authHeader = String(req.headers.authorization || '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

async function bootstrap() {
  await loadStore();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '4mb' }));

  // Dodatkowe nagłówki bezpieczeństwa + blokada dostępu do katalogu server/
  app.use((req, res, next) => {
    const p = req.path.toLowerCase();
    if (p.startsWith('/server') || p.includes('/engine/')) {
      res.status(404).end();
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, mode: 'invite-only', engine: 'server-side' });
  });

  app.get('/api/config/public', (_req, res) => {
    res.json({
      ok: true,
      mode: 'invite-only',
      engine: 'server-side',
      smtpEnabled: Boolean(getSmtpTransporter()),
    });
  });

  // ── Weryfikacja dostępu (biala lista Google / Firebase) ──────────────────
  app.get('/api/access/status', async (req, res) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ ok: false, allowed: false, error: 'Zaloguj się kontem Google.' });
      return;
    }
    try {
      const user = await verifyFirebaseIdToken(token);
      const access = await checkUserAllowlisted(user);
      res.json({
        ok: true,
        uid: user.uid,
        email: user.email,
        emailVerified: user.emailVerified,
        allowed: access.allowed,
        isAdmin: access.isAdmin,
      });
    } catch (err) {
      res.status(401).json({
        ok: false,
        allowed: false,
        error: err instanceof Error ? err.message : 'Nieprawidłowa sesja.',
      });
    }
  });

  // ── Chroniony silnik rozkroju (działa WYŁĄCZNIE na serwerze) ─────────────
  app.post('/api/calculate', async (req, res) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        ok: false,
        code: 'AUTH_REQUIRED',
        error: 'Zaloguj się kontem Google, aby obliczyć rozkrój.',
      });
      return;
    }

    let user;
    try {
      user = await verifyFirebaseIdToken(token);
    } catch (err) {
      res.status(401).json({
        ok: false,
        code: 'INVALID_TOKEN',
        error: err instanceof Error ? err.message : 'Sesja wygasła. Zaloguj się ponownie.',
      });
      return;
    }

    const access = await checkUserAllowlisted(user);
    if (!access.allowed) {
      res.status(403).json({
        ok: false,
        code: 'ACCESS_DENIED',
        error: 'Twoje konto nie znajduje się na liście uprawnionych użytkowników. Skontaktuj się z administratorem.',
      });
      return;
    }

    if (!consumeRateLimit('calculate', user.uid, 30, 60)) {
      res.status(429).json({
        ok: false,
        code: 'RATE_LIMIT',
        error: 'Zbyt wiele obliczeń w krótkim czasie. Odczekaj chwilę i spróbuj ponownie.',
      });
      return;
    }

    const body = req.body || {};
    const items = Array.isArray(body.items) ? body.items : [];
    const availableSheets = Array.isArray(body.availableSheets) ? body.availableSheets : [];
    const existingSheets = Array.isArray(body.existingSheets) ? body.existingSheets : [];
    const kerf = Number(body.kerf);
    const context = body.context && typeof body.context === 'object' ? body.context : undefined;
    const options = body.options && typeof body.options === 'object' ? body.options : {};

    if (items.length === 0 || availableSheets.length === 0) {
      res.status(400).json({ ok: false, error: 'Podaj co najmniej jedną płytę i jedną formatkę.' });
      return;
    }
    if (items.length > 500 || availableSheets.length > 100) {
      res.status(400).json({ ok: false, error: 'Przekroczono limit liczby formatek (500) lub płyt (100).' });
      return;
    }
    if (!Number.isFinite(kerf) || kerf < 0 || kerf > 50) {
      res.status(400).json({ ok: false, error: 'Nieprawidłowa szerokość rzazu (kerf).' });
      return;
    }

    const startedAt = Date.now();
    try {
      const result = await runServerOptimization({
        context,
        items,
        availableSheets,
        existingSheets,
        kerf,
        options,
      });
      res.json({
        ok: true,
        result,
        durationMs: Date.now() - startedAt,
      });
    } catch (err) {
      console.error('[solver] Błąd obliczeń na serwerze:', err);
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Błąd podczas obliczania rozkroju.',
      });
    }
  });

  // ── Formularz kontaktowy ─────────────────────────────────────────────────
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

  // ── Vite w dev / statyczny dist w produkcji ──────────────────────────────
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.get('/admin', async (req, res, next) => {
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[server] Rozkrój Pro działa na http://localhost:${PORT} (tryb: invite-only, silnik: server-side)`);
  });
}

bootstrap().catch((err) => {
  console.error('[server] Krytyczny błąd startu serwera:', err);
  process.exit(1);
});
