# calsync

Dwukierunkowa synchronizacja Google Calendar ↔ Microsoft 365. Zero zależności
produkcyjnych, zero bazy danych, zero webhooków.

Cel jest jeden: **nie dać się umówić na dwa spotkania naraz**. Kopie po drugiej
stronie to puste bloki zajętości — bez uczestników, bez linków, domyślnie bez
tytułu.

## Jak to działa

Każda kopia ma w opisie znacznik `[dvsync1:<klucz-źródła>:<hash-treści>]`. Z niego
odtwarzany jest cały stan przy każdym uruchomieniu — nie ma pliku stanu ani bazy.
Możesz skasować kontener, przenieść go na inny host, uruchomić od zera; nic się
nie zduplikuje.

Znacznik rozwiązuje też problem pętli: zdarzenie ze znacznikiem nigdy nie jest
kopiowane z powrotem.

Serie cykliczne nie są mapowane 1:1 — Google zwraca je z `singleEvents=true`,
Graph przez `calendarView`, więc obie strony dają gotowe instancje. Zero logiki
RRULE. Klucz źródła zawiera datę początku właśnie dlatego, że cała seria dzieli
jeden `iCalUID`.

```
src/
  config.js   walidacja środowiska (czysta funkcja)
  app.js      okablowanie: tokeny → adaptery
  http.js     jedno miejsce, które wie o ponawianiu zapytań
  tokens.js   cache access tokenów + rotacja refresh tokenów
  store.js    jedyny stan na dysku: zrotowane tokeny
  marker.js   znacznik, klucz źródła, hash treści
  google.js   adapter Google Calendar API v3
  graph.js    adapter Microsoft Graph
  sync.js     rdzeń — nie wie nic o HTTP ani o tym, która strona jest która
bin/
  calsync.js  entrypoint: pętla, sygnały, kody wyjścia
  auth.js     jednorazowy bootstrap OAuth
```

## Konfiguracja — Google

1. Google Cloud Console → nowy projekt → włącz **Google Calendar API**
2. OAuth consent screen → **User Type: Internal**
3. Credentials → Create OAuth client ID → typ **Desktop app**
4. `npm run auth:google` → otwórz link → wklej `GOOGLE_REFRESH_TOKEN` do `.env`

> **Wybierz Internal, jeśli tylko możesz.** Aplikacja `External` w statusie
> *Testing* dostaje refresh tokeny wygasające **po 7 dniach** — synchronizacja
> będzie się wywalać co tydzień z `invalid_grant`. Internal jest dostępne tylko
> dla kont Workspace i nie wymaga weryfikacji aplikacji.
>
> Jeśli GCP należy do cudzej organizacji i nie możesz założyć projektu, zostaje
> External + Testing i comiesięczne... cotygodniowe odnawianie tokenu.

Zakres: `calendar.events` — tyle wystarczy do czytania i zapisu zdarzeń.

## Konfiguracja — Microsoft

1. Entra ID → App registrations → New registration → *Accounts in any organizational directory*
2. Authentication → Add platform → **Mobile and desktop applications** → zaznacz
   `https://login.microsoftonline.com/common/oauth2/nativeclient`, oraz
   **Allow public client flows: Yes**
3. API permissions → Microsoft Graph → **Delegated** → `Calendars.ReadWrite`
   (+ `offline_access`)
4. `npm run auth:ms` → kod urządzenia → wklej `MS_REFRESH_TOKEN` do `.env`

Jeśli tenant jest Twój, wpisz jego ID w `MS_TENANT` zamiast `common`.

> Część tenantów ma wyłączoną zgodę użytkownika na aplikacje. Wtedy bootstrap
> skończy się komunikatem o wymaganej zgodzie administratora i trzeba poprosić
> admina o zatwierdzenie rejestracji.

## Pierwsze uruchomienie

```bash
cp .env.example .env      # uzupełnij
set -a; source .env; set +a

WINDOW_FUTURE_DAYS=14 npm run dry     # zobacz, co by zrobił
WINDOW_FUTURE_DAYS=14 npm start       # wąskie okno na próbę
npm start                             # pełne okno
```

Zacznij od `npm run dry` i wąskiego okna. Cofanie masowo zduplikowanych zdarzeń
jest upierdliwe.

## Wdrożenie na Coolify

```bash
docker build -t calsync .
docker run -d --env-file .env -v calsync-data:/app/data --restart unless-stopped calsync
```

`INTERVAL_MINUTES=5` → kontener działa w pętli i ma healthcheck oparty o czas
ostatniego przebiegu. Ustaw `0`, jeśli wolisz odpalać z crona — wtedy kontener
robi jeden przebieg i kończy.

**Wolumen `/app/data` nie jest opcjonalny.** Microsoft przy każdym odświeżeniu
zwraca nowy refresh token; calsync go zapisuje i używa dalej. Bez wolumenu
autoryzacja przestanie działać po okresie bezczynności pierwotnego tokenu i
trzeba będzie powtórzyć bootstrap.

> `docker run --env-file` **nie obsługuje komentarzy na końcu linii** — bierze
> całą resztę linii jako wartość. Dlatego w `.env.example` komentarze są
> w osobnych liniach. calsync odrzuci taką wartość z czytelnym błędem zamiast po
> cichu zmienić zachowanie.

## Ustawienia

| Zmienna | Domyślnie | Uwagi |
|---|---|---|
| `COPY_TITLES` | `false` | `false` = kopie mają tytuł „Zajete". Włącz tylko, jeśli naprawdę chcesz treści po obu stronach |
| `BUSY_TITLE` | `Zajete` | Tytuł kopii przy `COPY_TITLES=false` |
| `SKIP_ALL_DAY` | `true` | Zdarzenia całodniowe pomijane — inaczej urlop blokuje cały dzień po drugiej stronie |
| `DIRECTIONS` | `both` | `g2o` lub `o2g`, gdy chcesz jednokierunkowo |
| `WINDOW_PAST_DAYS` | `7` | Poza oknem kopie są kasowane jako osierocone — nie ustawiaj zbyt wąsko |
| `WINDOW_FUTURE_DAYS` | `180` | j.w. |
| `INTERVAL_MINUTES` | `0` | `0` = jeden przebieg (cron). W obrazie Dockera domyślnie `5` |
| `MAX_DELETES_PER_RUN` | `25` | Bezpiecznik — patrz niżej. `0` wyłącza |
| `GOOGLE_CALENDAR_ID` | `primary` | Patrz „Pisz do kalendarza domyślnego" |
| `TOKEN_STORE` | `data/tokens.json` | Pusta wartość wyłącza zapis zrotowanych tokenów |
| `HEARTBEAT_FILE` | `data/heartbeat` | Czyta go healthcheck kontenera |
| `LOG_LEVEL` | `info` | `error` \| `warn` \| `info` \| `debug` |
| `HTTP_RETRIES` | `4` | Ponowienia przy 429/5xx z uwzględnieniem `Retry-After` |
| `DRY_RUN` | `false` | To samo co `--dry-run` |

## Bezpiecznik kasowania

Błąd tokenu, literówka w `GOOGLE_CALENDAR_ID` albo pusta odpowiedź API wyglądają
z perspektywy programu identycznie jak „użytkownik skasował wszystko". Dlatego
przebieg **wstrzymuje kasowanie**, gdy:

- kopii do skasowania jest więcej niż `MAX_DELETES_PER_RUN`, albo
- kalendarz źródłowy zwrócił zero zdarzeń.

Tworzenie i aktualizacja kopii idą normalnie, kasowanie jest pominięte, a w logu
ląduje `KASOWANIE WSTRZYMANE` z powodem. Tryb jednorazowy kończy się wtedy kodem
wyjścia `2`.

Skutek uboczny: jeśli kalendarz źródłowy naprawdę jest pusty w całym oknie,
osierocone kopie zostaną. Podnieś limit albo ustaw `MAX_DELETES_PER_RUN=0`.

## Czego nie robi

- **Zdarzenia całodniowe** — domyślnie pomijane. Obsługa jest zaimplementowana
  (`SKIP_ALL_DAY=false`), ale urlop po jednej stronie blokuje wtedy całe dni po
  drugiej. Strefy poza zakresem UTC−12..+12 nie są wspierane dla całodniowych.
- **Załączniki, uczestnicy, linki do spotkań** — świadomie nie kopiowane. Kopia
  to pusty blok zajętości; przeniesienie listy uczestników oznacza wysłanie
  drugiego zaproszenia z drugiego adresu.
- **Webhooki** — polling co 5 min zamiast push. Webhooki wymagają publicznego
  endpointu i odnawiania subskrypcji Graph co ~3 dni. Nie warto dla dwóch
  kalendarzy.
- **Więcej niż dwa kalendarze** — struktura na to pozwala (rdzeń operuje na
  adapterach), ale nic w tym kierunku nie zostało napisane.

## Ważne: pisz do kalendarza domyślnego

`GOOGLE_CALENDAR_ID=primary` i domyślny kalendarz w Graphie to nie przypadek.
Free/busy widoczne dla innych liczy się **tylko** z kalendarza domyślnego. Kopie
w osobnym kalendarzu „Google (sync)" wyglądają ładniej, ale nie chronią przed
double-bookingiem — czyli nie robią tego, po co to powstało.

## Testy

```bash
npm test
```

Wbudowany `node:test`, bez zależności. Rdzeń synchronizacji testowany jest na
atrapach adapterów, a `test/integration.test.js` przepuszcza cały przepływ przez
atrapę obu API — łącznie z przypadkiem „kopia utworzona w jednym przebiegu musi
zostać rozpoznana w następnym".

## Kody wyjścia

| Kod | Znaczenie |
|---|---|
| `0` | Przebieg zakończony |
| `1` | Błąd konfiguracji, autoryzacji albo API |
| `2` | Przebieg wykonany, ale bezpiecznik wstrzymał kasowanie |
