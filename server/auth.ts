import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const GOOGLE_CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const BOOTSTRAPPED_ADMIN_EMAIL = 'baluch.arek@gmail.com';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

const firebaseConfig: FirebaseAppletConfig = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '..', 'firebase-applet-config.json'), 'utf8')
);

let cachedCerts: Record<string, string> | null = null;
let certsExpiresAt = 0;

function base64UrlDecode(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  if (cachedCerts && Date.now() < certsExpiresAt) {
    return cachedCerts;
  }
  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error('Nie udało się pobrać kluczy weryfikacyjnych Google.');
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(3600, Number(maxAgeMatch[1]))) : 300;
  cachedCerts = (await res.json()) as Record<string, string>;
  certsExpiresAt = Date.now() + maxAgeSec * 1000;
  return cachedCerts;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
  idToken: string;
}

export function normalizeEmailForAllowlist(email: string): string {
  return String(email || '').trim().toLowerCase();
}

export function emailHashKey(email: string): string {
  return crypto.createHash('sha256').update(normalizeEmailForAllowlist(email)).digest('hex');
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) {
    throw new Error('Nieprawidłowy token uwierzytelniania.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as { alg?: string; kid?: string };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Nieobsługiwany algorytm tokenu.');
  }

  const certs = await getGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Nieznany klucz podpisu tokenu.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const isValidSig = verifier.verify(certPem, base64UrlDecode(sigB64));
  if (!isValidSig) {
    throw new Error('Nieprawidłowy podpis tokenu.');
  }

  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${firebaseConfig.projectId}`;
  if (payload.aud !== firebaseConfig.projectId) {
    throw new Error('Token nie należy do tego projektu Firebase.');
  }
  if (payload.iss !== expectedIssuer) {
    throw new Error('Nieprawidłowy wystawca tokenu.');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('Brak identyfikatora użytkownika w tokenie.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Sesja wygasła. Zaloguj się ponownie.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Nieprawidłowy czas wydania tokenu.');
  }

  const email = normalizeEmailForAllowlist(payload.email || '');
  const emailVerified = payload.email_verified === true;
  if (!email || !emailVerified) {
    throw new Error('Wymagany zweryfikowany adres e-mail Google.');
  }

  const isAdmin = email === BOOTSTRAPPED_ADMIN_EMAIL;
  return {
    uid: payload.sub,
    email,
    emailVerified,
    isAdmin,
    idToken,
  };
}

export async function checkUserAllowlisted(user: VerifiedFirebaseUser): Promise<{ allowed: boolean; isAdmin: boolean }> {
  if (user.isAdmin) {
    return { allowed: true, isAdmin: true };
  }
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents`;

  // Check explicit /admins/{uid}
  try {
    const adminRes = await fetch(`${baseUrl}/admins/${encodeURIComponent(user.uid)}`, {
      headers: { Authorization: `Bearer ${user.idToken}` },
    });
    if (adminRes.ok) {
      return { allowed: true, isAdmin: true };
    }
  } catch {
    /* continue to allowlist check */
  }

  // Check /allowedUsers/{sha256(email)} using the user's own verified ID token
  const hash = emailHashKey(user.email);
  try {
    const res = await fetch(`${baseUrl}/allowedUsers/${encodeURIComponent(hash)}`, {
      headers: { Authorization: `Bearer ${user.idToken}` },
    });
    if (!res.ok) {
      return { allowed: false, isAdmin: false };
    }
    const doc = (await res.json()) as {
      fields?: {
        active?: { booleanValue?: boolean };
        email?: { stringValue?: string };
      };
    };
    const active = doc.fields?.active?.booleanValue === true;
    const docEmail = normalizeEmailForAllowlist(doc.fields?.email?.stringValue || '');
    return { allowed: active && docEmail === user.email, isAdmin: false };
  } catch {
    return { allowed: false, isAdmin: false };
  }
}
