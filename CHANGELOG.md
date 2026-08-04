# Changelog

Format wg [Keep a Changelog](https://keepachangelog.com/pl/1.1.0/),
wersjonowanie wg [SemVer](https://semver.org/lang/pl/).

## [1.0.0] — 2026-08-04

Pierwsza działająca wersja.

### Added

- Dwukierunkowa synchronizacja oparta o znacznik `[dvsync1:<klucz>:<hash>]`
  w opisie kopii — bez bazy i bez pliku stanu.
- Rozpoznawanie serii cyklicznych: klucz źródła zawiera datę początku, bo cała
  seria dzieli jeden `iCalUID`.
- Pomijanie zdarzeń, które nie blokują terminu: odrzuconych zaproszeń, terminów
  oznaczonych jako wolne oraz adnotacji Google (`workingLocation`, `birthday`).
- Deduplikacja spotkań, na które zaproszone są oba adresy — wspólny `iCalUID`
  i ten sam start oznaczają, że kopia jest zbędna.
- Bezpiecznik `MAX_DELETES_PER_RUN`: wstrzymuje kasowanie przy podejrzanie dużej
  liczbie osieroconych kopii albo pustej odpowiedzi kalendarza źródłowego.
- Ponawianie zapytań przy 429/5xx z uwzględnieniem `Retry-After`, w tym limitów
  Google zgłaszanych jako 403 `rateLimitExceeded`.
- Cache access tokenów i trwała rotacja refresh tokenów (`TOKEN_STORE`) — bez
  tego autoryzacja Microsoftu wygasa po okresie bezczynności.
- Adaptery Google Calendar API v3 i Microsoft Graph z obsługą stronicowania.
- Obsługa zdarzeń całodniowych po obu stronach (`SKIP_ALL_DAY=false`).
- Tryb `--dry-run`, tryb ciągły z obsługą `SIGTERM`/`SIGINT`, heartbeat ostatniego
  przebiegu i healthcheck kontenera.
- Kod wyjścia `2`, gdy przebieg się udał, ale bezpiecznik wstrzymał kasowanie.
- Bootstrap OAuth: `auth:google` (pętla loopback z parametrem `state`)
  i `auth:ms` (device code flow).
- Obraz Dockera pod Coolify: użytkownik non-root, wolumen `/app/data`, healthcheck.
- 68 testów na wbudowanym `node:test`, w tym test integracyjny przepuszczający
  pełny przepływ przez atrapę obu API.
