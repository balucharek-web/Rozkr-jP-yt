export interface UpdateBannerProps {
  visible: boolean;
  updatesBehind: number | null;
  isUpdating: boolean;
  onUpdate: () => void;
  onDismiss: () => void;
}

function formatUpdateHeading(count: number | null): string {
  if (count === null || !Number.isFinite(count) || count <= 0) {
    return 'Dostępna jest nowa wersja aplikacji';
  }
  if (count === 1) {
    return 'Dostępna jest 1 nowa aktualizacja';
  }
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `Dostępne są ${count} nowe aktualizacje`;
  }
  return `Dostępnych jest ${count} nowych aktualizacji`;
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
