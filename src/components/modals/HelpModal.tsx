import { useEffect, useRef } from 'react';

export interface HelpModalProps {
  open: boolean;
  onClose: () => void;
}

export function HelpModal({ open, onClose }: HelpModalProps) {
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
      className="help-modal-overlay"
      id="helpModalOverlay"
      style={{ display: 'flex' }}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="help-modal-box" role="dialog" aria-modal="true" aria-labelledby="helpModalTitle">
        <div className="help-modal-header">
          <div>
            <div className="help-modal-kicker">Centrum pomocy</div>
            <h2 className="help-modal-title" id="helpModalTitle">
              Jak korzystać z konfiguratora?
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="help-modal-close"
            onClick={onClose}
            aria-label="Zamknij pomoc"
            title="Zamknij"
          >
            &times;
          </button>
        </div>
        <div className="help-modal-body">
          <div className="help-section">
            <h3>1. Wprowadź płyty</h3>
            <p>
              W sekcji <span className="help-label">Zarządzanie płytami</span> wpisz długość, szerokość i ilość
              dostępnych płyt. Wymiary podawaj w milimetrach.
            </p>
            <ul className="help-list">
              <li>
                <span className="help-label">Kerf</span> określa szerokość rzazu, czyli materiał tracony podczas cięcia.
              </li>
              <li>
                <span className="help-label">Margines płyty</span> odejmuje bezpieczny obszar od krawędzi każdej płyty.
              </li>
              <li>Możesz dodać kilka rozmiarów płyt i ich ilości — aplikacja dobierze je do rozkroju.</li>
            </ul>
          </div>

          <div className="help-section">
            <h3>2. Ustaw usłojenie</h3>
            <p>
              Włącz <span className="help-label">Usłojenie płyt</span>, jeśli kierunek wzoru na materiale ma znaczenie.
              Wybierz kierunek poziomy lub pionowy.
            </p>
            <p>
              Dla każdej formatki możesz dodatkowo ustawić kierunek usłojenia albo oznaczyć ją jako obojętną. Formatki
              zostaną automatycznie obracane tylko wtedy, gdy pozwalają na to ustawienia usłojenia.
            </p>
          </div>

          <div className="help-section">
            <h3>3. Dodaj formatki</h3>
            <p>
              W tabeli <span className="help-label">Dodaj formatkę</span> wpisz długość, szerokość i ilość potrzebnych
              elementów. Każdy wiersz może być osobną grupą formatek.
            </p>
            <ul className="help-list">
              <li>
                W menu <span className="help-label">Opcje</span> nadaj formatce nazwę, aby łatwiej rozpoznać ją na podglądzie.
              </li>
              <li>
                Zaznacz krawędzie do okleinowania: lewą (L), prawą (P), górną (G) i dolną (D). Dostępne są też przyciski{' '}
                <span className="help-label">Wsz.</span> i <span className="help-label">Brak</span>.
              </li>
              <li>Istniejące wiersze można edytować, a formatki usuwać przyciskiem z symbolem X.</li>
            </ul>
            <p>
              Przycisk <span className="help-label">Przykład</span> wczytuje przykładowy zestaw danych, a{' '}
              <span className="help-label">Wyczyść</span> usuwa bieżące dane wejściowe.
            </p>
          </div>

          <div className="help-section">
            <h3>4. Wybierz tryb i oblicz rozkrój</h3>
            <p>
              W polu <span className="help-label">Tryb rozkroju</span> wybierz sposób szukania układu:
            </p>
            <ul className="help-list">
              <li>
                <span className="help-label">Auto</span> — automatycznie dobiera strategię do wielkości zadania.
              </li>
              <li>
                <span className="help-label">Szybki</span> — szybciej podaje wynik dla prostych lub większych zestawów.
              </li>
              <li>
                <span className="help-label">Standard</span> — zrównoważony czas obliczeń i jakość układu.
              </li>
              <li>
                <span className="help-label">Głęboki</span> — dokładniej szuka efektywnego wykorzystania materiału.
              </li>
            </ul>
            <p>
              Następnie kliknij <span className="help-label">Oblicz rozkrój</span>. Aplikacja dopasuje formatki do
              dostępnych płyt, obliczy kolejność cięć i pokaże odpady.
            </p>
          </div>

          <div className="help-section">
            <h3>5. Sprawdź podgląd i plan cięcia</h3>
            <p>
              W <span className="help-label">Podglądzie rozkroju</span> zobaczysz układ każdej płyty, wymiary formatek,
              kierunek usłojenia i obszary odpadu. Miniatury płyt pozwalają przełączać widok między arkuszami.
            </p>
            <ul className="help-list">
              <li>Formatki można przeciągać w obrębie podglądu.</li>
              <li>Dwukrotne kliknięcie obraca formatkę, jeśli nie ogranicza jej usłojenie.</li>
              <li>
                W sekcji <span className="help-label">Lista cięć</span> przycisk{' '}
                <span className="help-label">Zmień plan</span> pozwala ręcznie uporządkować cięcia, a{' '}
                <span className="help-label">Akceptuj plan</span> zapisuje zmianę.
              </li>
            </ul>
          </div>

          <div className="help-section">
            <h3>6. Odczytaj podsumowanie</h3>
            <p>
              Panel <span className="help-label">Legenda i podsumowanie</span> pokazuje liczbę potrzebnych płyt, procent
              wykorzystania materiału, liczbę cięć, liczbę odpadów oraz łączną długość krawędzi do okleinowania.
            </p>
            <p>
              Legenda wyjaśnia oznaczenia krawędzi, obróconych formatek, odpadów i kierunku usłojenia. Jeśli jakaś
              formatka nie mieści się na dostępnych płytach, zostanie wymieniona w komunikacie ostrzegawczym.
            </p>
          </div>

          <div className="help-section">
            <h3>7. Zapisz lub wydrukuj wynik</h3>
            <p>Po obliczeniu możesz użyć przycisków:</p>
            <ul className="help-list">
              <li>
                <span className="help-label">PDF</span> — pobiera dokument z rozkrojem, wymiarami i informacjami pomocniczymi.
              </li>
              <li>
                <span className="help-label">PNG</span> — pobiera graficzny obraz aktualnie wybranej płyty.
              </li>
              <li>
                <span className="help-label">Drukuj</span> — otwiera przygotowany układ do drukowania.
              </li>
            </ul>
          </div>

          <div className="help-section">
            <h3>8. Dostęp i konto Google</h3>
            <p>
              Aplikacja działa w trybie zamkniętym dla uprawnionych użytkowników. Zaloguj się przyciskiem{' '}
              <span className="help-label">Zaloguj się</span> swoim kontem Google — jeśli Twój adres e-mail został dodany
              przez administratora, obliczenia rozkroju i synchronizacja projektów w chmurze zostaną od razu odblokowane.
            </p>
            <ul className="help-list">
              <li>
                Silnik obliczeniowy działa bezpośrednio w przeglądarce (Web Worker) — bez konieczności wysyłania wymiarów
                na serwer.
              </li>
              <li>Twoje projekty są zapisywane lokalnie i synchronizowane z dedykowaną bazą Firebase.</li>
            </ul>
          </div>

          <div className="help-note">
            Wskazówka: przed obliczeniem sprawdź kerf, margines oraz kierunek usłojenia. Dzięki temu wynik będzie
            odpowiadał rzeczywistym warunkom cięcia.
          </div>
        </div>
        <div className="help-modal-footer">Kliknij X, tło okna albo naciśnij Esc, aby zamknąć pomoc.</div>
      </section>
    </div>
  );
}
