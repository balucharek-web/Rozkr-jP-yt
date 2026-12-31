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
              <rect x="0" y="0" width="40" height="40" rx="9" fill="#ffffff" />
              {/* Board cut panels in app-native palette */}
              <rect x="10.5" y="5.5" width="14" height="9.5" rx="2" fill="#ede9fe" stroke="#8b5cf6" strokeWidth="1" strokeOpacity="0.6" />
              <rect x="26" y="5.5" width="8.5" height="9.5" rx="2" fill="#6fb61c" />
              <rect x="10.5" y="16.5" width="12" height="8" rx="2" fill="#e0f2fe" stroke="#0284c7" strokeWidth="1" strokeOpacity="0.55" />
              <rect x="24" y="16.5" width="10.5" height="8" rx="2" fill="#f1f5f9" stroke="#64748b" strokeWidth="1" strokeDasharray="2.4 1.8" strokeOpacity="0.7" />
              {/* Carpenter's square (kątownik) */}
              <path d="M 5.5 7.5 L 9.5 7.5 L 9.5 25.5 L 24 25.5 L 24 29.5 L 5.5 29.5 Z" fill="#1e293b" />
              <circle cx="7.5" cy="27.5" r="0.9" fill="#e2e8f0" />
              {/* Measuring tape (miara) */}
              <rect x="9" y="31.5" width="19" height="4" rx="1" fill="#f1f5f9" stroke="#475569" strokeWidth="0.9" />
              <line x1="13" y1="31.5" x2="13" y2="33.8" stroke="#334155" strokeWidth="0.9" />
              <line x1="17" y1="31.5" x2="17" y2="33.2" stroke="#334155" strokeWidth="0.8" />
              <line x1="21" y1="31.5" x2="21" y2="33.8" stroke="#334155" strokeWidth="0.9" />
              <line x1="25" y1="31.5" x2="25" y2="33.2" stroke="#334155" strokeWidth="0.8" />
              <rect x="27" y="27" width="8" height="8.5" rx="2.4" fill="#1e293b" />
              <circle cx="31" cy="31.2" r="2" fill="#78be20" />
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
