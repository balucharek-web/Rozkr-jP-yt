import { useEffect } from 'react';

export interface IosInstallModalProps {
  open: boolean;
  onClose: () => void;
}

export function IosInstallModal({ open, onClose }: IosInstallModalProps) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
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

  return (
    <div
      className="pwa-ios-overlay"
      id="pwaIosModalOverlay"
      style={{ display: 'flex' }}
      aria-hidden="false"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="pwa-ios-box" role="dialog" aria-modal="true" aria-labelledby="pwaIosTitle">
        <button
          type="button"
          className="pwa-ios-close"
          onClick={onClose}
          aria-label="Zamknij"
        >
          &times;
        </button>
        <h2 id="pwaIosTitle">Zainstaluj na iPhone / iPad</h2>
        <p>Dodaj aplikację do ekranu głównego, aby działała na pełnym ekranie i offline:</p>
        <ol className="pwa-ios-steps">
          <li>
            Dotknij przycisku <strong>Udostępnij</strong> w pasku przeglądarki Safari.
          </li>
          <li>
            Przewiń menu w dół i wybierz <strong>Do ekranu początkowego</strong>.
          </li>
          <li>
            Potwierdź przyciskiem <strong>Dodaj</strong> w prawym górnym rogu.
          </li>
        </ol>
        <button type="button" className="btn btn-primary pwa-ios-ok" onClick={onClose}>
          Rozumiem
        </button>
      </section>
    </div>
  );
}
