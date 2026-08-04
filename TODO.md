# TODO

Jedyne źródło prawdy dla zadań w tym projekcie.

## Uruchomienie (do zrobienia ręcznie)

- [ ] Google Cloud Console: projekt + włączone Calendar API
- [ ] OAuth consent screen → **User Type: Internal** (External + Testing = refresh
      token wygasa po 7 dniach)
- [ ] Credentials → OAuth client ID typu *Desktop app*
- [ ] `npm run auth:google` → `GOOGLE_REFRESH_TOKEN` do `.env`
- [ ] Entra ID: App registration, public client flows = Yes
- [ ] API permissions → Delegated `Calendars.ReadWrite` + `offline_access`
      (może wymagać zgody administratora tenanta)
- [ ] `npm run auth:ms` → `MS_REFRESH_TOKEN` do `.env`
- [ ] `WINDOW_FUTURE_DAYS=14 npm run dry` — sprawdzić plan na wąskim oknie
- [ ] `WINDOW_FUTURE_DAYS=14 npm start` — pierwszy realny przebieg
- [ ] `npm start` na pełnym oknie
- [ ] Coolify: deploy z `--env-file` i wolumenem na `/app/data`
- [ ] Po tygodniu: sprawdzić w logach, czy nie ma `invalid_grant` ani
      `KASOWANIE WSTRZYMANE`

## Do rozważenia później

- [ ] Ustalić, czy `SKIP_ALL_DAY=false` ma sens przy urlopach — na razie urlop po
      jednej stronie zablokowałby całe dni po drugiej
- [ ] Metryki/endpoint `/health` z podsumowaniem ostatniego przebiegu, jeśli
      healthcheck oparty o heartbeat okaże się za mało czytelny
- [ ] Powiadomienie (mail/webhook), gdy bezpiecznik wstrzyma kasowanie —
      teraz widać to tylko w logach i w kodzie wyjścia `2`
- [ ] Wsparcie dla więcej niż dwóch kalendarzy — rdzeń operuje na adapterach,
      więc technicznie nic nie blokuje

## Zrobione

- [x] Rdzeń synchronizacji oparty o znacznik w opisie, bez bazy i pliku stanu
- [x] Adaptery Google Calendar API v3 i Microsoft Graph
- [x] Ponawianie zapytań przy limitach API (429/5xx, `Retry-After`, 403 Google)
- [x] Cache access tokenów i trwała rotacja refresh tokenów
- [x] Bezpiecznik przed masowym kasowaniem kopii
- [x] Obsługa zdarzeń całodniowych po obu stronach
- [x] Tryb ciągły z obsługą sygnałów, heartbeat, healthcheck kontenera
- [x] Obraz Dockera pod Coolify (non-root, wolumen na tokeny)
- [x] Testy: rdzeń, adaptery, HTTP, tokeny, konfiguracja, integracja
