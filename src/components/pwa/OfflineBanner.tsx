export interface OfflineBannerProps {
  isOnline: boolean;
}

export function OfflineBanner({ isOnline }: OfflineBannerProps) {
  return (
    <div
      className={`pwa-offline-banner${!isOnline ? ' is-visible' : ''}`}
      id="pwaOfflineBanner"
      aria-hidden={isOnline}
      role="status"
    >
      <span>Tryb offline — obliczenia i zapis lokalny działają dalej</span>
    </div>
  );
}
