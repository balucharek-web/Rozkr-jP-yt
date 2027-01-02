import type { AuthUser } from '../../types/auth';

export interface AppHeaderProps {
  user: AuthUser | null;
  authLoading: boolean;
  helpOpen: boolean;
  canInstallPwa: boolean;
  onOpenAccount: () => void;
  onOpenAdmin: () => void;
  onInstallPwa: () => void;
  onOpenHelp: () => void;
}

export function AppHeader({
  user,
  authLoading,
  helpOpen,
  canInstallPwa,
  onOpenAccount,
  onOpenAdmin,
  onInstallPwa,
  onOpenHelp,
}: AppHeaderProps) {
  const accountLabel = authLoading
    ? 'Ładowanie konta…'
    : !user
      ? 'Nie zalogowano'
      : user.isAdmin
        ? `${user.email} (Admin)`
        : user.allowed
          ? user.email
          : 'Oczekuje na dostęp';

  return (
    <header className="header">
      <div className="header-content">
        <div className="header-left">
          <div className="header-logo" aria-hidden="true">
            <img
              className="header-logo-mark"
              src="./pwa-192x192.png"
              alt="Konfigurator Rozkroju Płyt"
              width={50}
              height={50}
              referrerPolicy="no-referrer"
            />
          </div>
          <div className="header-title-block">
            <h1>Konfigurator Rozkroju Płyt</h1>
            <div className="header-subtitle">Profesjonalnie - szybko - z pasją</div>
          </div>
        </div>

        <button
          type="button"
          className="help-button header-help-btn"
          id="helpButton"
          onClick={onOpenHelp}
          aria-label="Otwórz pomoc"
          aria-controls="helpModalOverlay"
          aria-expanded={helpOpen}
          title="Pomoc"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
            <path
              d="M9.7 9.2a2.45 2.45 0 1 1 4.28 1.63c-.83.9-1.98 1.28-1.98 2.62"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <circle cx="12" cy="16.8" r="1" fill="currentColor" />
          </svg>
        </button>

        <div className="quota-panel" id="quotaPanel">
          {!user ? (
            <div className="quota-panel-auth" id="quotaPanelAuthGroup">
              <button
                type="button"
                className="quota-panel-btn quota-panel-btn-primary"
                id="quotaPanelLoginBtn"
                onClick={onOpenAccount}
                aria-label="Zaloguj się"
              >
                <span className="header-label-desktop">Zaloguj się</span>
                <span className="header-label-mobile">Zaloguj</span>
              </button>
            </div>
          ) : (
            <div className="quota-panel-account" id="quotaPanelAccountGroup">
              <span className="quota-panel-text" id="quotaPanelText" title={accountLabel}>
                {accountLabel}
              </span>
              <div className="quota-panel-actions">
                <button
                  type="button"
                  className="quota-panel-btn header-account-btn"
                  id="quotaPanelBtn"
                  onClick={onOpenAccount}
                  aria-label={`Konto: ${accountLabel}`}
                  title={accountLabel}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="15"
                    height="15"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="8" r="4" />
                    <path d="M4 20c1.5-4 14.5-4 16 0" />
                  </svg>
                  <span className="header-label-desktop">Konto</span>
                </button>
                {user.isAdmin && (
                  <button
                    type="button"
                    className="quota-panel-btn quota-panel-btn-primary header-admin-btn"
                    id="quotaPanelAdminBtn"
                    onClick={onOpenAdmin}
                    aria-label="Konfiguracja administratora"
                    title="Konfiguracja"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="15"
                      height="15"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <circle cx="12" cy="12" r="3" />
                      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                    </svg>
                    <span className="header-label-desktop">Konfiguracja</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {canInstallPwa && (
            <button
              type="button"
              className="quota-panel-btn pwa-install-btn"
              id="pwaInstallBtn"
              aria-label="Zainstaluj aplikację"
              title="Zainstaluj na telefonie lub tablecie"
              onClick={onInstallPwa}
            >
              <svg
                viewBox="0 0 24 24"
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 3v12" />
                <path d="m7 10 5 5 5-5" />
                <path d="M4 19h16" />
              </svg>
              <span className="header-label-desktop">Zainstaluj</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
