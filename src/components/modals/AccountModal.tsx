import { useEffect, useState } from 'react';
import type { AuthUser } from '../../types/auth';

export interface AccountModalProps {
  open: boolean;
  user: AuthUser | null;
  initialMessage?: string;
  initialNoticeKind?: '' | 'quota-error' | 'quota-success';
  onClose: () => void;
  onSignIn: () => Promise<AuthUser>;
  onSignOut: () => Promise<void>;
  onRefreshAccess: () => Promise<AuthUser | null>;
  onAuthSuccess?: () => void;
}

export function AccountModal({
  open,
  user,
  initialMessage = '',
  initialNoticeKind = '',
  onClose,
  onSignIn,
  onSignOut,
  onRefreshAccess,
  onAuthSuccess,
}: AccountModalProps) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(initialMessage);
  const [messageKind, setMessageKind] = useState<'' | 'quota-error' | 'quota-success'>(initialNoticeKind);
  const [notice, setNotice] = useState(initialMessage);
  const [noticeKind, setNoticeKind] = useState<'' | 'quota-error' | 'quota-success'>(initialNoticeKind);

  useEffect(() => {
    if (!open) return;
    setMessage(initialMessage);
    setMessageKind(initialNoticeKind);
    setNotice(initialMessage);
    setNoticeKind(initialNoticeKind);
  }, [open, initialMessage, initialNoticeKind]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleGoogleLogin = async () => {
    setBusy(true);
    setMessage('Otwieranie okna logowania Google…');
    setMessageKind('');
    try {
      const fbUser = await onSignIn();
      if (fbUser.allowed || fbUser.isAdmin) {
        onAuthSuccess?.();
        onClose();
      } else {
        setNotice('');
        setNoticeKind('');
      }
    } catch (err) {
      const errObj = err as { code?: string; message?: string };
      const code = errObj?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setMessage('Logowanie zostało anulowane.');
        setMessageKind('');
      } else {
        setMessage(`Nie udało się zalogować przez Google: ${errObj?.message || 'błąd'}`);
        setMessageKind('quota-error');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRefresh = async () => {
    setBusy(true);
    try {
      const fbUser = await onRefreshAccess();
      if (fbUser && (fbUser.allowed || fbUser.isAdmin)) {
        setNotice('Dostęp został aktywowany!');
        setNoticeKind('quota-success');
      } else {
        setNotice('Twoje konto wciąż czeka na dodanie przez administratora.');
        setNoticeKind('quota-error');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    await onSignOut();
    onClose();
  };

  return (
    <div
      className="billing-modal-overlay"
      id="accountModalOverlay"
      style={{ display: 'flex' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="billing-modal-box" role="dialog" aria-modal="true">
        <button type="button" className="billing-modal-close" onClick={onClose} aria-label="Zamknij">
          &times;
        </button>

        {!user ? (
          <div id="accountModalLoggedOut">
            <h2>Twoje konto</h2>
            <p className="billing-modal-hint">
              Dostęp do silnika rozkroju jest ograniczony wyłącznie do osób dodanych przez administratora.
              Zaloguj się kontem Google, aby kontynuować.
            </p>
            <button
              type="button"
              className="btn btn-primary billing-modal-action"
              id="accountGoogleSubmitBtn"
              disabled={busy}
              onClick={() => void handleGoogleLogin()}
            >
              Kontynuuj przez Google
            </button>
            <div className={`billing-modal-message${messageKind ? ` ${messageKind}` : ''}`}>
              {message}
            </div>
          </div>
        ) : (
          <div id="accountModalLoggedIn">
            <h2>Twoje konto</h2>
            <div className="quota-status-box" id="accountStatusBox">
              <div>
                <b>Konto Google:</b> {user.email}
              </div>
              <div>
                <b>Status:</b>{' '}
                {user.isAdmin ? (
                  <span style={{ color: '#166534', fontWeight: 600 }}>Administrator (pełny dostęp)</span>
                ) : user.allowed ? (
                  <span style={{ color: '#166534', fontWeight: 600 }}>Dostęp aktywny</span>
                ) : (
                  <span style={{ color: '#b45309', fontWeight: 600 }}>
                    Brak dostępu — poproś administratora o dodanie adresu e-mail do listy uprawnionych.
                  </span>
                )}
              </div>
            </div>
            <div className={`billing-modal-message${noticeKind ? ` ${noticeKind}` : ''}`}>
              {notice}
            </div>
            <div className="billing-account-links">
              <button
                type="button"
                className="billing-action-btn"
                disabled={busy}
                onClick={() => void handleRefresh()}
              >
                Sprawdź dostęp ponownie
              </button>
              <button
                type="button"
                className="billing-action-btn billing-action-btn-danger"
                onClick={() => void handleLogout()}
              >
                Wyloguj się
              </button>
            </div>
            <button type="button" className="billing-modal-close-btn" onClick={onClose}>
              Zamknij
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
