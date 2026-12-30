export interface AppFooterProps {
  onOpenContact: () => void;
  onOpenPrivacy: () => void;
}

export function AppFooter({ onOpenContact, onOpenPrivacy }: AppFooterProps) {
  return (
    <footer className="footer">
      <div className="footer-content">
        <span>Konfigurator Rozkroju Płyt | Created by Arkadiusz Baluch</span>
        <div className="footer-actions">
          <button
            type="button"
            className="contact-link"
            onClick={onOpenContact}
            aria-label="Otwórz formularz kontaktowy"
            title="Napisz do nas"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path
                d="M3.5 6.5h17v11h-17z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
              <path
                d="m4.2 7.2 7.8 6 7.8-6"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>Napisz do nas</span>
          </button>
          <a
            className="privacy-link"
            href="#polityka-prywatnosci"
            onClick={(e) => {
              e.preventDefault();
              onOpenPrivacy();
            }}
            aria-controls="privacyModalOverlay"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path
                d="M6.5 3.5h8l3 3v14h-11z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinejoin="round"
              />
              <path
                d="M14.5 3.5v3h3M9 11h6M9 14.5h6M9 18h4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>Polityka prywatności</span>
          </a>
        </div>
      </div>
    </footer>
  );
}
