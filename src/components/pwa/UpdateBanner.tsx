export interface UpdateBannerProps {
  visible: boolean;
  updatesBehind: number | null;
  isUpdating: boolean;
  onUpdate: () => void;
  onDismiss: () => void;
}

function formatUpdateHeading(_count: number | null): string {
  return 'Dostępna jest nowa aktualizacja';
}

export function UpdateBanner({
  visible,
  updatesBehind,
  isUpdating,
  onUpdate,
  onDismiss,
}: UpdateBannerProps) {
  if (!visible) return null;

  return (
    <div
      className="pwa-update-banner"
      id="pwaUpdateBanner"
      role="status"
      aria-live="polite"
    >
      <div className="pwa-update-content">
        <div className="pwa-update-title">{formatUpdateHeading(updatesBehind)}</div>
        <div className="pwa-update-desc">
          Zaktualizuj aplikację, aby pobrać najnowsze poprawki i funkcje.
        </div>
      </div>
      <div className="pwa-update-actions">
        <button
          type="button"
          className="pwa-update-btn pwa-update-btn-primary"
          onClick={onUpdate}
          disabled={isUpdating}
        >
          {isUpdating ? 'Aktualizowanie…' : 'Aktualizuj teraz'}
        </button>
        <button
          type="button"
          className="pwa-update-btn pwa-update-btn-secondary"
          onClick={onDismiss}
          disabled={isUpdating}
        >
          Później
        </button>
      </div>
    </div>
  );
}
