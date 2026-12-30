import { cutlistFirebaseBridge } from '../firebase';

export interface ContactSubmissionResult {
  ok: boolean;
  error?: string;
}

export async function submitContactMessage(payload: {
  name: string;
  email: string;
  message: string;
}): Promise<ContactSubmissionResult> {
  const name = payload.name.trim();
  const email = payload.email.trim();
  const message = payload.message.trim();

  if (!email || !message) {
    return { ok: false, error: 'Podaj adres e-mail i treść wiadomości.' };
  }

  const firestoreTask = cutlistFirebaseBridge
    .submitContactMessage({ name, email, message })
    .then(() => ({ ok: true as const }))
    .catch((err) => {
      console.warn('[contact] Błąd zapisu w Firestore:', err);
      return { ok: false as const };
    });

  // Optional SMTP relay when running with local Express preview server
  const restTask = fetch('./api/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, message }),
  })
    .then(async (res) => {
      if (!res.ok) return { ok: false as const };
      const data = (await res.json()) as { ok?: boolean; error?: string };
      return { ok: Boolean(data.ok), error: data.error };
    })
    .catch(() => ({ ok: false as const }));

  const [fbRes, restRes] = await Promise.all([firestoreTask, restTask]);
  if (fbRes.ok || restRes.ok) {
    return { ok: true };
  }
  return {
    ok: false,
    error: ('error' in restRes && restRes.error) || 'Nie udało się wysłać wiadomości.',
  };
}
