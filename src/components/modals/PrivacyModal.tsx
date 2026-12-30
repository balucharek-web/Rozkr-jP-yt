import { useEffect, useRef } from 'react';

export interface PrivacyModalProps {
  open: boolean;
  onClose: () => void;
}

export function PrivacyModal({ open, onClose }: PrivacyModalProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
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
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="privacy-modal-overlay"
      id="privacyModalOverlay"
      style={{ display: 'flex' }}
      role="presentation"
      aria-hidden="false"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="privacy-modal-box" role="dialog" aria-modal="true" aria-labelledby="privacyModalTitle">
        <div className="privacy-modal-header">
          <div>
            <div className="privacy-modal-kicker">Informacje prawne</div>
            <h2 className="privacy-modal-title" id="privacyModalTitle">
              Polityka prywatności
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="privacy-modal-close"
            onClick={onClose}
            aria-label="Zamknij politykę prywatności"
            title="Zamknij"
          >
            &times;
          </button>
        </div>
        <div className="privacy-modal-body">
          <section>
            <h3>1. Administrator danych</h3>
            <p>
              Administratorem danych osobowych jest <strong>Arkadiusz Baluch</strong>. Kontakt w sprawach dotyczących
              danych osobowych jest możliwy pod adresem:{' '}
              <a href="mailto:baluch.arek@gmail.com">baluch.arek@gmail.com</a>.
            </p>
          </section>
          <section>
            <h3>2. Jakie dane przetwarzamy</h3>
            <p>
              W związku z korzystaniem z formularza kontaktowego możemy przetwarzać adres e-mail oraz — dobrowolnie — imię
              i nazwisko podane przez użytkownika. W treści wiadomości użytkownik może również dobrowolnie zamieścić
              dodatkowe informacje. Prosimy, aby nie przekazywać w formularzu danych wrażliwych ani informacji, które nie
              są potrzebne do obsługi sprawy.
            </p>
          </section>
          <section>
            <h3>3. Cel i podstawa przetwarzania</h3>
            <p>
              Dane są przetwarzane w celu obsługi formularza kontaktowego, weryfikacji uprawnionego dostępu do aplikacji
              oraz synchronizacji zapisanych projektów użytkownika. Podstawą prawną jest prawnie uzasadniony interes
              administratora albo realizacja udostępnienia narzędzia wybranym użytkownikom.
            </p>
          </section>
          <section>
            <h3>4. Odbiorcy danych</h3>
            <p>
              Dane mogą być przekazywane dostawcom usług technicznych niezbędnych do działania aplikacji, w szczególności
              Google Firebase (logowanie i baza projektów), hosting aplikacji oraz opcjonalnie serwer pocztowy SMTP. Dane
              nie są sprzedawane ani wykorzystywane do celów marketingowych.
            </p>
          </section>
          <section>
            <h3>5. Okres przechowywania</h3>
            <p>
              Dane z korespondencji przechowujemy przez okres niezbędny do obsługi sprawy, a następnie nie dłużej niż 12
              miesięcy od zakończenia korespondencji, chyba że dłuższe przechowywanie jest wymagane przepisami prawa albo
              potrzebne do ustalenia, dochodzenia lub obrony roszczeń.
            </p>
          </section>
          <section>
            <h3>6. Prawa użytkownika</h3>
            <p>
              Użytkownik ma prawo żądać dostępu do swoich danych, ich sprostowania, usunięcia, ograniczenia przetwarzania
              oraz — w przypadkach przewidzianych prawem — przenoszenia danych. Użytkownik może również wnieść sprzeciw
              wobec przetwarzania opartego na prawnie uzasadnionym interesie administratora.
            </p>
          </section>
          <section>
            <h3>7. Dobrowolność podania danych</h3>
            <p>
              Podanie adresu e-mail jest dobrowolne, ale niezbędne do otrzymania odpowiedzi na wiadomość. Podanie imienia
              i nazwiska jest całkowicie opcjonalne.
            </p>
          </section>
          <section>
            <h3>8. Skarga do organu nadzorczego</h3>
            <p>
              Jeżeli użytkownik uzna, że dane są przetwarzane niezgodnie z RODO, może wnieść skargę do Prezesa Urzędu
              Ochrony Danych Osobowych.
            </p>
          </section>
          <div className="privacy-modal-note">
            <strong>Projekty i pamięć lokalna / chmura:</strong> listy formatek, materiały i projekty są zapisywane
            lokalnie w przeglądarce (<code>localStorage</code>) oraz synchronizowane z dedykowaną bazą{' '}
            <strong>Google Firebase (Cloud Firestore)</strong> po zalogowaniu kontem Google. Obliczenia rozkroju
            wykonywane są lokalnie w przeglądarce użytkownika.
          </div>
        </div>
      </section>
    </div>
  );
}
