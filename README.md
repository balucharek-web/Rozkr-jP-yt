# Rozkrój Pro — Konfigurator Rozkroju Płyt

Zamknięta (invite-only) aplikacja webowa do optymalizacji rozkroju płyt meblowych (plan cięć **strict 2-stage** pod piłę panelową) z **chronionym silnikiem obliczeniowym działającym wyłącznie po stronie serwera**.

## Architektura bezpieczeństwa
- **Chroniony silnik rozkroju:** cały algorytm (`server/engine/optimizer-engine.js`) znajduje się wyłącznie na serwerze i uruchamiany jest w izolowanym wątku `worker_threads` przez `server/solver.ts`. Przeglądarka nigdy nie otrzymuje kodu algorytmu.
- **Autoryzacja i biała lista:** endpoint `POST /api/calculate` wymaga zweryfikowanego kryptograficznie tokenu **Firebase ID Token** (RS256) oraz obecności adresu e-mail na białej liście `allowedUsers` w Cloud Firestore (konto administratora `baluch.arek@gmail.com` ma dostęp automatycznie).
- **Brak płatności Stripe:** wszystkie moduły płatności, pakietów i zamówień zostały usunięte.
- **Panel administratora (`/admin`):** logowanie przez Google (`baluch.arek@gmail.com`) do dodawania, blokowania i usuwania uprawnionych adresów e-mail oraz podglądu wiadomości kontaktowych.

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
cp .env.example .env
npm run dev
```

Budowanie i start produkcyjny:
```bash
npm run build
npm start
```

## Uwaga o hostingu
Ponieważ silnik rozkroju działa na serwerze (`POST /api/calculate`), repozytorium **rozkrojPro** należy utrzymywać jako **prywatne** i wdrażać na platformie obsługującej Node.js (np. Cloud Run, Railway, Render), a nie na samym GitHub Pages.
