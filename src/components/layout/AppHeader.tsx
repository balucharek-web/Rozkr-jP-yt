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
            <svg className="header-logo-mark" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
              <rect x="0" y="0" width="40" height="40" rx="8" fill="#fff" />
              <path d="M8 31 L20 9 L32 31 Z" fill="#78be20" />
              <rect x="17" y="21" width="6" height="10" fill="#fff" />
            </svg>
            <span className="header-logo-wordmark">Rozkrój Płyt</span>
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
              >
                Zaloguj się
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
                  className="quota-panel-btn"
                  id="quotaPanelBtn"
                  onClick={onOpenAccount}
                >
                  Konto
                </button>
                {user.isAdmin && (
                  <button
                    type="button"
                    className="quota-panel-btn quota-panel-btn-primary"
                    id="quotaPanelAdminBtn"
                    onClick={onOpenAdmin}
                  >
                    ⚙ Konfiguracja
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
              <span>Zainstaluj</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
