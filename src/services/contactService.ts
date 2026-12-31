import { cutlistFirebaseBridge } from '../firebase';

export const MAX_CONTACT_ATTACHMENTS = 3;
export const MAX_ATTACHMENT_BYTES = 600 * 1024; // 600 KB raw binary (~800 KB base64)
export const MAX_ATTACHMENT_DATA_URL_LEN = 900_000;

export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
] as const;

export type AllowedAttachmentMimeType = (typeof ALLOWED_ATTACHMENT_MIME_TYPES)[number];

export interface PreparedContactAttachment {
  id: string;
  name: string;
  mimeType: AllowedAttachmentMimeType;
  sizeBytes: number;
  dataUrl: string;
}

export interface ContactSubmissionResult {
  ok: boolean;
  error?: string;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function estimateBase64Bytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return 0;
  const b64 = dataUrl.slice(commaIdx + 1);
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Nie udało się odczytać pliku.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Nie udało się wczytać obrazu.'));
    img.src = dataUrl;
  });
}

function sanitizeFileName(raw: string, mimeType: AllowedAttachmentMimeType): string {
  const extByMime: Record<AllowedAttachmentMimeType, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'application/pdf': '.pdf',
  };
  const fallback = `zalacznik${extByMime[mimeType]}`;
  const cleaned = String(raw || '').trim().replace(/[\r\n<>:"/\\|?*]+/g, '_');
  if (!cleaned) return fallback;
  return cleaned.slice(0, 120);
}

async function compressImageIfNeeded(
  file: File,
  rawDataUrl: string,
): Promise<{ mimeType: AllowedAttachmentMimeType; dataUrl: string; sizeBytes: number; name: string }> {
  const originalMime = file.type as AllowedAttachmentMimeType;
  const isSmallOriginal =
    file.size <= 380 * 1024 && rawDataUrl.length <= MAX_ATTACHMENT_DATA_URL_LEN;
  if (isSmallOriginal && originalMime !== 'image/gif') {
    return {
      mimeType: originalMime,
      dataUrl: rawDataUrl,
      sizeBytes: Math.max(1, file.size),
      name: sanitizeFileName(file.name, originalMime),
    };
  }
  if (originalMime === 'image/gif' && file.size <= MAX_ATTACHMENT_BYTES && rawDataUrl.length <= MAX_ATTACHMENT_DATA_URL_LEN) {
    return {
      mimeType: originalMime,
      dataUrl: rawDataUrl,
      sizeBytes: Math.max(1, file.size),
      name: sanitizeFileName(file.name, originalMime),
    };
  }

  const img = await loadImage(rawDataUrl);
  const maxDimCandidates = [1600, 1280, 960];
  const qualityCandidates = [0.84, 0.72, 0.58];

  for (const maxDim of maxDimCandidates) {
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) break;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    for (const quality of qualityCandidates) {
      const encoded = canvas.toDataURL('image/jpeg', quality);
      const sizeBytes = estimateBase64Bytes(encoded);
      if (sizeBytes > 0 && sizeBytes <= MAX_ATTACHMENT_BYTES && encoded.length <= MAX_ATTACHMENT_DATA_URL_LEN) {
        const baseName = file.name.replace(/\.[^.]+$/, '') || 'zrzut-ekranu';
        return {
          mimeType: 'image/jpeg',
          dataUrl: encoded,
          sizeBytes,
          name: sanitizeFileName(`${baseName}.jpg`, 'image/jpeg'),
        };
      }
    }
  }

  throw new Error(`Zdjęcie „${file.name || 'plik'}” jest zbyt duże nawet po kompresji (maks. 600 KB).`);
}

export async function prepareContactAttachment(file: File): Promise<PreparedContactAttachment> {
  const rawType = (file.type || '').toLowerCase();
  let mimeType: AllowedAttachmentMimeType | null = null;
  if ((ALLOWED_ATTACHMENT_MIME_TYPES as readonly string[]).includes(rawType)) {
    mimeType = rawType as AllowedAttachmentMimeType;
  } else if (file.name.toLowerCase().endsWith('.pdf')) {
    mimeType = 'application/pdf';
  }

  if (!mimeType) {
    throw new Error(`Nieobsługiwany format pliku „${file.name || 'plik'}”. Dozwolone są zdjęcia (PNG, JPG, WebP, GIF) oraz PDF.`);
  }

  if (mimeType === 'application/pdf') {
    if (file.size > MAX_ATTACHMENT_BYTES) {
      throw new Error(`Plik PDF „${file.name}” jest za duży (${formatBytes(file.size)}). Maksymalny rozmiar PDF to 600 KB.`);
    }
    const rawDataUrl = await readFileAsDataUrl(file);
    const pdfPrefix = 'data:application/pdf;base64,';
    const dataUrl = rawDataUrl.startsWith(pdfPrefix)
      ? rawDataUrl
      : rawDataUrl.replace(/^data:[^;]*;base64,/, pdfPrefix);
    const sizeBytes = Math.max(1, file.size || estimateBase64Bytes(dataUrl));
    if (!dataUrl.startsWith(pdfPrefix) || dataUrl.length > MAX_ATTACHMENT_DATA_URL_LEN || sizeBytes > MAX_ATTACHMENT_BYTES) {
      throw new Error(`Plik PDF „${file.name}” przekracza dopuszczalny rozmiar (maks. 600 KB).`);
    }
    return {
      id: `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      name: sanitizeFileName(file.name, 'application/pdf'),
      mimeType: 'application/pdf',
      sizeBytes,
      dataUrl,
    };
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const compressed = await compressImageIfNeeded(file, rawDataUrl);
  return {
    id: `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    ...compressed,
  };
}

export function dataUrlToSafeBlobUrl(dataUrl: string, mimeType: string): string | null {
  if (!(ALLOWED_ATTACHMENT_MIME_TYPES as readonly string[]).includes(mimeType)) return null;
  const expectedPrefix = `data:${mimeType};base64,`;
  if (!dataUrl.startsWith(expectedPrefix)) return null;
  try {
    const b64 = dataUrl.slice(expectedPrefix.length);
    const binStr = atob(b64);
    const len = binStr.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mimeType });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export async function submitContactMessage(payload: {
  name: string;
  email: string;
  message: string;
  attachments?: PreparedContactAttachment[];
}): Promise<ContactSubmissionResult> {
  const name = payload.name.trim();
  const email = payload.email.trim();
  const message = payload.message.trim();
  const attachments = (payload.attachments || []).slice(0, MAX_CONTACT_ATTACHMENTS);

  if (!email || !message) {
    return { ok: false, error: 'Podaj adres e-mail i treść wiadomości.' };
  }

  const firestoreTask = cutlistFirebaseBridge
    .submitContactMessage({
      name,
      email,
      message,
      attachments: attachments.map(({ name: attName, mimeType, sizeBytes, dataUrl }) => ({
        name: attName,
        mimeType,
        sizeBytes,
        dataUrl,
      })),
    })
    .then(() => ({ ok: true as const }))
    .catch((err) => {
      console.warn('[contact] Błąd zapisu w Firestore:', err);
      return { ok: false as const };
    });

  // Optional SMTP relay only when running behind the Express server (metadata only)
  const hasBackendApi =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname.endsWith('.run.app'));

  const restTask: Promise<{ ok: boolean; error?: string }> = hasBackendApi
    ? fetch('./api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          email,
          message:
            attachments.length > 0
              ? `${message}\n\n[Załączniki: ${attachments.map((a) => `${a.name} (${formatBytes(a.sizeBytes)})`).join(', ')}]`
              : message,
        }),
      })
        .then(async (res) => {
          if (!res.ok) return { ok: false };
          const data = (await res.json()) as { ok?: boolean; error?: string };
          return { ok: Boolean(data.ok), error: data.error };
        })
        .catch(() => ({ ok: false }))
    : Promise.resolve({ ok: false });

  const [fbRes, restRes] = await Promise.all([firestoreTask, restTask]);
  if (fbRes.ok || restRes.ok) {
    return { ok: true };
  }
  return {
    ok: false,
    error: restRes.error || 'Nie udało się wysłać wiadomości.',
  };
}
