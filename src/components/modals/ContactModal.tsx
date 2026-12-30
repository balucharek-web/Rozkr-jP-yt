import { useEffect, useRef, useState, type FormEvent } from 'react';
import { submitContactMessage } from '../../services/contactService';

export interface ContactModalProps {
  open: boolean;
  onClose: () => void;
}

export function ContactModal({ open, onClose }: ContactModalProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [statusKind, setStatusKind] = useState<'' | 'is-success' | 'is-error'>('');
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setStatusText('');
    setStatusKind('');
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setStatusText('Wysyłanie wiadomości…');
    setStatusKind('');
    try {
      const result = await submitContactMessage({ name, email, message });
      if (result.ok) {
        setName('');
        setEmail('');
        setMessage('');
        setStatusText('Dziękujemy! Wiadomość została wysłana.');
        setStatusKind('is-success');
      } else {
        setStatusText(result.error || 'Nie udało się wysłać wiadomości.');
        setStatusKind('is-error');
      }
    } catch {
      setStatusText('Błąd połączenia z serwerem.');
      setStatusKind('is-error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="contact-modal-overlay"
      id="contactModalOverlay"
      style={{ display: 'flex' }}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="contact-modal-box" role="dialog" aria-modal="true" aria-labelledby="contactModalTitle">
        <div className="contact-modal-header">
          <div>
            <div className="contact-modal-kicker">Kontakt</div>
            <h2 className="contact-modal-title" id="contactModalTitle">
              Napisz do nas
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="contact-modal-close"
            onClick={onClose}
            aria-label="Zamknij formularz kontaktowy"
            title="Zamknij"
          >
            &times;
          </button>
        </div>
        <p className="contact-modal-hint">Masz pytanie lub sugestię? Wyślij wiadomość bezpośrednio z aplikacji.</p>
        <form className="contact-form" id="contactForm" onSubmit={(e) => void handleSubmit(e)}>
          <div className="contact-form-group">
            <label htmlFor="contactName">
              Imię <span style={{ fontWeight: 400, color: 'var(--muted)' }}>(opcjonalnie)</span>
            </label>
            <input
              type="text"
              id="contactName"
              maxLength={100}
              autoComplete="name"
              placeholder="Jak masz na imię?"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="contact-form-group">
            <label htmlFor="contactEmail">Twój adres e-mail</label>
            <input
              type="email"
              id="contactEmail"
              maxLength={254}
              autoComplete="email"
              placeholder="twoj@email.pl"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="contact-form-group">
            <label htmlFor="contactMessage">Wiadomość</label>
            <textarea
              id="contactMessage"
              maxLength={5000}
              placeholder="Wpisz treść wiadomości…"
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </div>
          <div className={`contact-form-status${statusKind ? ` ${statusKind}` : ''}`} aria-live="polite">
            {statusText}
          </div>
          <div className="contact-form-actions">
            <button type="button" className="contact-form-cancel" onClick={onClose}>
              Anuluj
            </button>
            <button type="submit" className="btn btn-primary contact-form-submit" disabled={submitting}>
              Wyślij wiadomość
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
