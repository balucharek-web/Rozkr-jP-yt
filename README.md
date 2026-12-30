# Rozkrój Pro — Konfigurator Rozkroju Płyt

Aplikacja webowa do optymalizacji rozkroju płyt meblowych (plan cięć **strict 2-stage** pod piłę panelową) z pełnym kodem silnika rozkroju działającym **bezpośrednio w przeglądarce** (Web Worker).

## Architektura (React 19 + TypeScript)
- **Interfejs i logika w `src/`:** aplikacja została rozdzielona na czytelne moduły React + TypeScript:
  - `src/types/` — kontrakty domenowe (rozkroje, projekty, autoryzacja)
  - `src/config/` — stałe, opcje i funkcje pomocnicze
  - `src/services/` — czyste serwisy (`csvService`, `costCalculator`, `projectStorage`, `pdfLabelsService`, `contactService`)
  - `src/engine/` — typowany adapter (`optimizerBridge`) i obsługa dotyku SVG (`touchBridge`)
  - `src/hooks/` — hooki (`useAuth`, `usePWA`, `useToast`, `useProjects`)
  - `src/components/` — layout, obszar roboczy, PWA i modale
  - `src/admin/` — panel administratora w React + TypeScript
- **Silnik rozkroju w przeglądarce:** sprawdzony algorytm znajduje się w `public/js/optimizer-engine.js`, jest ładowany przez `src/engine/optimizerBridge.ts` i wykonuje obliczenia lokalnie w przeglądarce (Web Worker).
- **Logowanie Google i biała lista:** dostęp do aplikacji oraz synchronizacja projektów opierają się na **Firebase Authentication** i **Cloud Firestore** (`allowedUsers`).
- **Panel administratora (`/admin`):** logowanie przez Google (`baluch.arek@gmail.com`) do dodawania, blokowania i usuwania uprawnionych adresów e-mail oraz podglądu wiadomości kontaktowych.
- **PWA i hosting statyczny:** pełna zgodność z PWA (`vite-plugin-pwa`, tryb offline, instalacja na telefonie/tablecie); zbudowany folder `dist/` działa na GitHub Pages i dowolnym hostingu statycznym.

## Firebase (dedykowany projekt)
- **ID projektu:** `rich-crossing-v8spf`
- **ID bazy Firestore:** `ai-studio-konfiguratorrozk-c22e5b1f-1073-44f0-ae92-cc93ec2be2e2`
- **Reguły bezpieczeństwa:** `firestore.rules` (audytowane przez `@firebase/eslint-plugin-security-rules`)
- **Logowanie:** Google Sign-In (`signInWithPopup`)

## Funkcje Pro
- Projekty użytkownika (`localStorage` + synchronizacja z Cloud Firestore + eksport/import JSON).
- Wiele materiałów / grubości w jednym projekcie.
- Import / eksport CSV oraz wklejanie prosto z Excela.
- Kompensacja grubości okleiny (wymiar netto vs wymiar cięcia).
- Kalkulator kosztów zlecenia (płyty, cięcie, okleina, narzut/marża).
- Etykiety PDF na formatki A4 (3×8 szt.) z polskimi znakami UTF-8 (`DejaVuSans`), schematem okleiny i kodem kreskowym.
- Ręczna edycja układu (drag & drop) i kolejności cięć („Zmień plan” / „Akceptuj plan”).

## Uruchomienie lokalne
```bash
npm install
npm run dev
```

Budowanie wersji statycznej (`dist/`):
```bash
npm run build
```

## Automatyczne publikowanie na GitHub Pages
Repozytorium zawiera gotowy workflow `.github/workflows/deploy-pages.yml`:
1. Na GitHubie otwórz repozytorium **Settings → Pages** i w polu **Source** wybierz **GitHub Actions**.
2. Po wypchnięciu zmian na branch `main` (lub `master`) aplikacja zbuduje się i opublikuje automatycznie pod adresem `https://<twoja-nazwa>.github.io/<nazwa-repo>/`.
3. Dodaj domenę `<twoja-nazwa>.github.io` w konsoli Firebase (**Authentication → Settings → Authorized domains**), aby działało logowanie Google.
