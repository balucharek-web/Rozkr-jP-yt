import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent } from 'react';
import {
  MAX_CONTACT_ATTACHMENTS,
  formatBytes,
  prepareContactAttachment,
  submitContactMessage,
  type PreparedContactAttachment,
} from '../../services/contactService';

export interface ContactModalProps {
  open: boolean;
  defaultEmail?: string;
  defaultName?: string;
  onClose: () => void;
}

export function ContactModal({ open, defaultEmail = '', defaultName = '', onClose }: ContactModalProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [attachments, setAttachments] = useState<PreparedContactAttachment[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [attError, setAttError] = useState('');
  const [processingAtt, setProcessingAtt] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [statusKind, setStatusKind] = useState<'' | 'is-success' | 'is-error'>('');
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setStatusText('');
    setStatusKind('');
    setAttError('');
    if (defaultEmail) {
      setEmail((prev) => prev || defaultEmail);
    }
    if (defaultName) {
      setName((prev) => prev || defaultName);
    }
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
  }, [open, defaultEmail, defaultName, onClose]);

  const addFiles = useCallback(async (fileList: File[]) => {
    if (!fileList.length) return;
    setAttError('');
    const currentCount = attachments.length;
    const slotsLeft = MAX_CONTACT_ATTACHMENTS - currentCount;
    if (slotsLeft <= 0) {
      setAttError(`Możesz dodać maksymalnie ${MAX_CONTACT_ATTACHMENTS} załączniki.`);
      return;
    }

    const toProcess = fileList.slice(0, slotsLeft);
    if (fileList.length > slotsLeft) {
      setAttError(`Dodano tylko ${slotsLeft} plik(i) — limit to ${MAX_CONTACT_ATTACHMENTS} załączniki.`);
    }

    setProcessingAtt(true);
    const prepared: PreparedContactAttachment[] = [];
    const errors: string[] = [];
    for (const file of toProcess) {
      try {
        prepared.push(await prepareContactAttachment(file));
      } catch (err) {
        errors.push((err as Error)?.message || 'Nie udało się dodać pliku.');
      }
    }
    if (prepared.length > 0) {
      setAttachments((prev) => [...prev, ...prepared].slice(0, MAX_CONTACT_ATTACHMENTS));
    }
    if (errors.length > 0) {
      setAttError(errors[0]);
    }
    setProcessingAtt(false);
  }, [attachments.length]);

  const handlePaste = useCallback(
    (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items || !items.length) return;
      const imageFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === 'file' && (item.type.startsWith('image/') || item.type === 'application/pdf')) {
          const file = item.getAsFile();
          if (file) {
            const ext = file.type === 'application/pdf' ? 'pdf' : (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
            const namedFile =
              file.name && file.name !== 'image.png'
                ? file
                : new File([file], `zrzut-ekranu-${Date.now().toString(36)}.${ext}`, { type: file.type });
            imageFiles.push(namedFile);
          }
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        void addFiles(imageFiles);
      }
    },
    [addFiles],
  );

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length > 0) {
      void addFiles(files);
    }
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((item) => item.id !== id));
    setAttError('');
  };

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setStatusText('Wysyłanie wiadomości…');
    setStatusKind('');
    try {
      const result = await submitContactMessage({ name, email, message, attachments });
      if (result.ok) {
        setMessage('');
        setAttachments([]);
        setAttError('');
        setName(defaultName || '');
        setEmail(defaultEmail || '');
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
      <section
        className="contact-modal-box"
        role="dialog"
        aria-modal="true"
        aria-labelledby="contactModalTitle"
        onPaste={handlePaste}
      >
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
        <p className="contact-modal-hint">
          Masz pytanie lub sugestię? Wyślij wiadomość bezpośrednio z aplikacji — możesz też dodać PDF, zdjęcie lub wkleić zrzut ekranu (Ctrl+V).
        </p>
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
              placeholder="Wpisz treść wiadomości… (tu też możesz wkleić zrzut ekranu przez Ctrl+V)"
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </div>

          <div className="contact-form-group">
            <label>
              Załączniki{' '}
              <span style={{ fontWeight: 400, color: 'var(--muted)' }}>
                (opcjonalnie, maks. {MAX_CONTACT_ATTACHMENTS} pliki: zdjęcie lub PDF do 600 KB)
              </span>
            </label>
            <div
              className={`contact-attach-zone${isDragging ? ' is-dragging' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
            >
              <input
                ref={fileInputRef}
                type="file"
                className="contact-attach-input"
                accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,.pdf"
                multiple
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  e.target.value = '';
                  if (files.length > 0) void addFiles(files);
                }}
              />
              <div className="contact-attach-row">
                <button
                  type="button"
                  className="btn btn-outline contact-attach-btn"
                  disabled={processingAtt || attachments.length >= MAX_CONTACT_ATTACHMENTS}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {processingAtt ? 'Przetwarzanie…' : 'Dodaj plik (PDF / zdjęcie)'}
                </button>
                <span className="contact-attach-tip">lub przeciągnij tutaj albo wklej screen (Ctrl+V)</span>
              </div>

              {attError && <div className="contact-attach-error">{attError}</div>}

              {attachments.length > 0 && (
                <div className="contact-attach-list">
                  {attachments.map((att) => (
                    <div key={att.id} className="contact-attach-item">
                      {att.mimeType.startsWith('image/') ? (
                        <img src={att.dataUrl} alt={att.name} className="contact-attach-thumb" />
                      ) : (
                        <div className="contact-attach-pdf-icon">PDF</div>
                      )}
                      <div className="contact-attach-meta">
                        <span className="contact-attach-name" title={att.name}>
                          {att.name}
                        </span>
                        <span className="contact-attach-size">{formatBytes(att.sizeBytes)}</span>
                      </div>
                      <button
                        type="button"
                        className="contact-attach-remove"
                        aria-label={`Usuń załącznik ${att.name}`}
                        onClick={() => removeAttachment(att.id)}
                      >
                        &times;
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div
            className={`contact-form-status${statusKind === 'is-success' ? ' success' : statusKind === 'is-error' ? ' error' : ''}`}
            aria-live="polite"
          >
            {statusText}
          </div>
          <div className="contact-form-actions">
            <button type="button" className="contact-form-cancel" onClick={onClose}>
              Anuluj
            </button>
            <button
              type="submit"
              className="btn btn-primary contact-form-submit"
              disabled={submitting || processingAtt}
            >
              Wyślij wiadomość
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
