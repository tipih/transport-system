# Fra test-backend til eksisterende backend

Dato: 2026-10-05

## Formål og afgrænsning

Dette dokument beskriver de integration layers og migration layers, der kan blive
nødvendige for at flytte chaufførappen fra vores test-backend til den eksisterende
backend, især med de nye offlinefunktioner.

Det er et beslutningsgrundlag, ikke en verificeret specifikation af den rigtige
server. Den eksisterende API-kontrakt er udledt af iPhone-appens kald; faktisk
server behavior, database, authorization og deduplication skal stadig bekræftes.
Vi har ikke gennemført en produktionsmigration.

Grundlaget er [iPhone-kontrakten](iphone-api-contract.md),
[arkitekturbeskrivelsen](architecture-security-briefing.html) og den nuværende
[sync-manager](../frontend/sync-manager.js).

## Hovedanbefaling

Bevar som udgangspunkt frontendens nuværende `/api/` contracts og indsæt et
server-side compatibility layer foran den eksisterende backend. Det kan være en
videreudvikling af Node-backenden eller en API adapter i den eksisterende platform.
Valget afhænger af drift, adgang til backendens kode og dens sikkerhedsmodel.

```mermaid
flowchart LR
    Driver[Chaufførens browser] --> Local[IndexedDB og offline queue]
    Driver --> ApiAdapter[Session og compatibility layer]
    Local -->|Replay via browseren| ApiAdapter
    ApiAdapter --> Legacy[Eksisterende backend]
    ApiAdapter --> Ledger[Persistent operation log]
    Legacy --> Business[(Eksisterende forretningsdatabase)]
```

En ændring af API-adressen alene er ikke tilstrækkelig. Et adapter layer kan mappe
HTTP og data, men kan ikke uden videre levere de transaction guarantees, vi har i
test-backenden.

## Udgangspunktet i testmiljøet

- Frontend bruger session-protected endpoints og en HttpOnly-cookie. Serveren
  udleder chaufførens identitet og kontrollerer ejerskab til ture og leveringer.
- Offline queue indeholder originale UUID idempotency keys, lokale ID'er, payloads,
  media Blobs og retry metadata. Den replayes sekventielt for den aktuelle chauffør.
- Test-backenden gemmer delivery-handlingen og dens replay-svar i samme
  PostgreSQL transaction. GPS-punkter har separat deduplication.
- Lokal status og `!`-markeringer er et presentation layer. De er ikke bevis for, at
  forretningssystemet har accepteret en levering.
- IndexedDB har schema version 4 og gemmer blandt andet bekræftede underskrifter
  separat fra queue, så de kan vises efter sync, også offline.
- Sessions ligger aktuelt in-memory. Restart logger chaufførerne ud;
  flere backend instances kræver en shared session store.

## Mulige migration layers

### 1. Transport og API adapter

**Formål:** Lade appen arbejde mod én stabil API contract, selv om den
eksisterende backend bruger andre routes, HTTP methods og response formats.

Observerede forskelle:

| Handling | Test-appens API contract | Observeret i iPhone-klienten |
|---|---|---|
| Login | `POST /api/auth/login` med JSON | `GET User/SignIn` med credentials i query |
| Ture og stop | Separate route- og stop-endpoints | `GET Rute/Get` returnerer route-stop-rækker |
| Kommentar | Delivery-endpoint, sessionidentitet | `POST Rute/WriteComment` med legacy DTO |
| Foto/underskrift | Separate delivery-endpoints | `POST Pakke/UploadFile/` med `imageType=IMG/SIG` |
| Pakkestatus | Scan contract med `valid` og pakkeliste | `POST v1/pakkestatus/insert` |
| Leveringsopdatering | Statushandling på delivery-endpoint | `PUT Delivery/Update/` med `Delivery` DTO |
| GPS | `POST /api/locations` med capture timestamp | Intet tilsvarende endpoint bekræftet i inventaret |

Tabellen angiver kandidater til mapping, ikke semantisk ækvivalens. Eksempelvis
skal det verificeres, om `Delivery/Update/` faktisk er den korrekte måde at afslutte
en levering på, eller om afslutning sker gennem pakkestatusser.

Adapteren skal normalisere status codes, JSON formats, media paths og errors. Frontend
forventer eksempelvis `201` og et success field for kommentarer/events; et legacy
`200` eller en JSON string skal mappes ud fra den verificerede API contract.
Et vilkårligt `200` må ikke behandles som bevis for en gennemført write.

Same-origin `/api/` via reverse proxy er normalt enklere end direkte browserkald
til legacy-serveren. Direkte kald kræver afklaring af CORS, cookies og header access.

### 2. Authentication, session og authorization

**Formål:** Oversætte login og identitet uden at lægge legacy-passwords i browserens
offline queue eller localStorage.

iPhone-klienten bruger flere auth methods: credentials i query/body og Basic Auth.
Nogle uploadkald tilføjer ikke en Authorization-header. Det fortæller ikke i sig
selv, hvilken authorization serveren faktisk kræver.

Et muligt layer skal:

- Verificere login gennem backendens understøttede authentication flow og udstede
  en browser session eller bruge en kompatibel token-based løsning.
- Håndtere nødvendige upstream-credentials/tokens server-side med klar TTL
  og access control. En proxy fjerner ikke risikoen ved credentials i legacy query logs.
- Kontrollere ejerskab igen ved replay. En tur kan være omfordelt siden download.
- Bevare queue ved session expiry og kræve reauthentication før afsendelse.
- Afklare persistent session storage, flere server instances og transport security.

Offlinehandlinger skal være knyttet til den bruger, der oprettede dem. Et senere
login som en anden chauffør må ikke afsende den første chaufførs handlinger.

### 3. Data mapping og ID mapping

**Formål:** Bevare samme levering, tur og kolli gennem cache, upload og replay.

Testmiljøets numeriske `driver_id`, `route_id`, `delivery_id` og `package_id` må
ikke antages at være de samme som legacy-felter som `ActualRouteId`, `DeliveryID`,
`PakkeID`, `ArtID` eller en barcode. Den nuværende frontend bruger flere numeriske
konverteringer; GUID'er, composite keys og ikke-numeriske ID'er kræver tilpasning.

Der kan blive behov for stabile mappings eller en canonical ID model. Undgå mappings,
der genbruges eller ændres efter restart. Afklar også eventuel tenant isolation,
date formats, time zones, vægt-/volumenenheder og null values.

Mappingen skal fungere for både reads og writes. En pakketabel, der kun ser
rigtig ud i UI'et, er ikke nok, hvis et queued scan senere rammer et andet kolli.

### 4. Business rules og status mapping

**Formål:** Oversætte chaufførens intention til den eksisterende backends regler.

Simulatorens status codes og krav er delvist syntetiske. Blandt andet er IDs
`101`-`106` ikke verificeret som production codes. Vi skal afklare:

- Forskellen på scannet, læsset, delvist leveret, afsluttet og nulstillet.
- Om afslutning gælder et kolli, en delivery-header eller hele leveringen.
- Hvilke handlinger kræver foto, underskrift, kommentar eller administratoradgang.
- Hvordan faste begivenheder oversættes; de er ikke nødvendigvis blot kommentarer.
- Om en nulstilling må ændre status uden at slette eksisterende medier.
- Hvilke handlinger udløser SMS, advisering, tracking eller andre side effects.

GPS kræver særskilt afklaring: måske skal punkterne til Traccar, et andet system
eller et nyt endpoint. Det originale capture timestamp skal bevares, så gamle
offlinepunkter ikke fremstår som nye observationer.

UI'et kan fortsat lade chaufføren arbejde videre med lokale markeringer. Det må
ikke medføre, at adapteren omgår backendens ejerskab eller erklærer en afvist
handling accepteret.

### 5. Idempotency og persistent operation log

**Formål:** Gøre retries sikre, når forbindelsen forsvinder efter en write.

Eksempel: serveren gemmer et foto, men telefonen modtager aldrig svaret. Telefonen
sender samme foto og idempotency key igen. I test-backenden får den det oprindelige response uden
en ny forretningshandling.

Tre mulige løsninger:

| Mulighed | Krav og begrænsning |
|---|---|
| Native idempotency | Legacy-backenden understøtter en client key og udfører deduplication atomisk med write-operationen. Foretrækkes, hvis muligt. |
| Backend extension | Et unikt eksternt action ID og en replay log tilføjes tæt på legacy-write i samme transaction. |
| Operation log i gateway | Registrerer requests/results, men garanterer ikke alene deduplication af remote writes. Kræver upstream-reference, sikkert result lookup eller manuel afklaring. |

**Det kritiske hul:** Legacy-serveren kan have committed, hvorefter gatewayen
crasher før den gemmer resultatet. En unique key i gatewayens egen database kan
ikke afgøre, om det næste forsøg skal gentage upstream-kaldet. Resultatet må markeres
som unknown, indtil reconciliation er gennemført. En generel HTTP-retry løser ikke problemet.

En operation log bør kunne registrere environment/tenant, bruger, stabil action key,
payload hash, business reference, processing status og upstream result.
Samme key med ændret payload skal afvises. Retention af dedupe-data skal mindst
dække det aftalte tidsvindue for offline queues og forsinkede retries.

HTTP `202 Accepted` betyder normalt modtaget til behandling, ikke udført. Hvis en
ny backend er asynchronous, kræves en receipt/status contract, og sync må
ikke markeres færdig blot ved den første `2xx`-modtagelse.

### 6. Media upload og offline cache

**Formål:** Oversætte filer og bevare mulighed for at vise dem uden netværk.

Legacy-uploadets multipart fields og URL response afviger fra vores delivery-endpoints.
Der skal afklares file types, size limits, `IMG/SIG`, authorization og protected
download. En public URL eller en URL med expiry må ikke ukritisk blive browserens
permanente media reference.

Hvis upload og tilknytning til leveringen er to separate operationer, skal adapteren
gemme upload-reference og delresultater. Et retry må ikke uploade samme fil igen
eller gentage en allerede gennemført tilknytning uden kontrol.

Den lokale underskriftscache skal fortsat gemme billedets bytes, ikke kun URL'en.
Blob URLs er midlertidige display URLs og skal genskabes efter reload.
Server-side cache validation med ETag kan kræve anden metadata, hvis legacy ikke tilbyder
ETag. Medier og persondata i browseren kræver en aftalt retention/deletion policy.

### 7. Conflict handling, ordering og reconciliation

**Formål:** Håndtere, at forretningsdata ændrer sig, mens chaufføren er offline.

Lokalt FIFO garanterer kun ordering i den aktuelle queue, ikke på tværs af flere
telefoner, brugere eller samtidige serverhandlinger. Der kan blive behov for
version numbers, optimistic concurrency eller regelbaseret conflict handling.

Et foreslået result format bør skelne mellem accepted, duplicate, retryable error,
rejected, conflict og unknown result. Det er et nyt designforslag,
ikke en beskrivelse af legacy-API'et.

Et foto kan være accepteret, mens statusopdateringen fejler. Operation log skal kunne
vise partial state og næste sikre handling. Brug eksempelvis ordering
pr. levering, så en konflikt på én levering ikke nødvendigvis blokerer alle andre.
Det er en mulig udvidelse; den nuværende sync-manager stopper passet ved blokering.

Chaufførens lille `!` kan fortsat være den rolige UI-markering, mens drift/backoffice
har adgang til detaljer og eventuel manual reconciliation. Accept af muligt datatab
er ikke det samme som automatisk at slette queue eller skjule uafklarede resultater.

### 8. Environment cutover og lokal data migration

**Formål:** Undgå at testhandlinger sendes mod rigtige leveringer.

IndexedDB er knyttet til browserens origin: protokol, host og port. Ved en ny origin
flytter test queue ikke automatisk med. Ved samme origin med en anden backend bliver
gamle poster derimod liggende, selv om et test-ID nu kan pege på en rigtig ordre.

Før et skifte bør vi derfor:

- Tilføje eksplicit backend/environment ID og eventuel tenant ID til cache
  og queue, ikke kun chauffør-ID.
- Afslutte eller isolere gamle test queues; ikke mappe dem automatisk til produktion.
- Versionere action payloads og kunne afvise ikke-kompatible queue entries sikkert.
- Lade nye Service Worker assets og browser schemas blive rullet ud koordineret.
- Have en compatibility window ved rollback, så nye queue entries ikke bliver ulæselige.

Queue indeholder blandt andet fotografier og underskrifter. Den må ikke tømmes som
en almindelig cache-reset under deployment. En eventuel eksport/import kræver en
separat sikker proces og godkendt ID mapping.

## SQL migration er ikke det samme som adapter migration

[Migration 005](../backend/migrations/005_delivery_idempotency_keys.sql) og
[migration 006](../backend/migrations/006_driver_location_idempotency.sql) passer
til simulatorens PostgreSQL-tabeller og foreign keys. De skal **ikke** køres direkte
på den eksisterende forretningsdatabase uden schema review og godkendelse.

Mulige placeringer for nye tabeller er legacy-databasen, en separat integrationsdatabase
eller begge. Placeringen afhænger især af, hvor en atomic business write og
deduplication kan gennemføres. En separat database gør ikke remote API-kald atomiske.

Browserens IndexedDB-migrationer er et tredje, uafhængigt spor. Version 4 og dens
signature cache kræver ikke en tilsvarende SQL migration i forretningssystemet.

## Konkret integrationsforslag: database clone og staging-API

Vi etablerer en selvstændig database clone og en separat backend instance,
som kun arbejder mod denne clone. Frontendens compatibility layer routes til
staging-instansen, ikke til produktions-API'et.
Det giver et sted at afprøve API contracts og failure scenarios uden production writes.

```mermaid
flowchart LR
    Source[(Production database)] -->|Godkendt snapshot og data masking| Copy[(Writable staging clone)]
    Browser[Separat staging-frontend] --> Adapter[Compatibility layer]
    Adapter --> Stage[Separat legacy staging-API]
    Stage --> Copy
    Stage --> Files[Separat staging media storage]
    Stage --> Stubs[Stubs til eksterne integrationer]
```

### Database clone frem for live replica

Her betyder replica en **isoleret, writable database clone fra et snapshot eller backup**.
En read-only read replica kan ikke bruges til write-tests. Continuous replication
kan overskrive testdata; bidirectional replication eller tilbageføring af
stagingdata til produktion må ikke være konfigureret. En ny clone indlæses kun ved
en kontrolleret refresh.

Databasens clone skal være repræsentativ for platform, version, schema, constraints,
funktioner og stored procedures. Det gør ikke simulatorens PostgreSQL-migrationer
direkte kompatible med legacy-databasen. Persondata behandles med data masking
efter en godkendt proces, og synthetic test media bruges, hvor muligt. Relationer
og ID-struktur bevares til integrationstesten; data masking er ikke nødvendigvis
anonymisering.

### Isolation før funktionalitet

En separat database er ikke nok alene. Før første business write skal vi have:

- Egne staging-credentials og rettigheder til database, API og adapter; ingen
  kopiering af produktionscredentials ind i miljøet.
- Network rules, der blokerer stagingadgang til production database og
  produktions-API'et. Forkert eller manglende konfiguration skal stoppe startup,
  ikke bruge en production endpoint som fallback.
- Stubs eller testmodtagere til SMS, mail, advisering, webhooks, ERP/lager, print
  og tracking. Rigtige kunder eller chaufførers telefonnumre bruges ikke som mål.
- Separate media storage/object storage, message queues, session stores og operation logs.
  Gamle file paths i database clone må ikke lade upload/sletning ramme produktion.
- Gennemgang af database jobs, eksterne triggers, linked servers og background
  workers. Lokale business rules bevares; forbindelser med production side effects
  fjernes eller erstattes med testintegrationer.
- Eget frontend-hostname/origin og egne sessions. En anden API-path på samme
  frontend-origin isolerer ikke IndexedDB eller Service Worker-cache.
- Afgrænset adgang til kopien samt aftalt retention og sletning af persondata.

Staging-API'et bør kontrollere forventet environment og database identity ved startup
og vise/logge en ikke-følsom environment marker. En synlig staging-label er dog ikke
et bevis for isolation; credentials, permissions og network boundaries skal også
kontrolleres. De første trin kræver ingen business writes i produktion.

### Integration i små trin

Hvert trin afsluttes med det angivne checkpoint. Vi går først videre, når det
består. Resultater knyttes til backendversion, snapshot, konfiguration og
frontendversion, så forsøget kan gentages.

| Trin | Afgrænset arbejde | Checkpoint før næste trin |
|---|---|---|
| 1. Aftal environment | Bekræft databaseplatform, backendversion, ansvar og godkendt clone-/data masking-proces. | Kilde, adgangsramme og isolation plan er dokumenteret. |
| 2. Opret database clone | Restore et godkendt snapshot i en separat database med egne permissions. | Schema og relationer er intakte, data håndteres efter aftalen, og clone kan genskabes. |
| 3. Afkobling af side effects | Isolér jobs, eksterne integrationer, media storage og network access. | Staging kan ikke kontakte production endpoints eller sende til rigtige modtagere. |
| 4. Start staging-API | Kør legacy-backenden mod clone og verificér routing fra adapteren uden business writes. | Environment/database identity er korrekt; forkert konfiguration stopper startup. |
| 5. Én konto | Integrér login og browser session med en dedikeret stagingkonto. | Korrekt login virker, forkert login afvises, og credentials ikke gemmes i browser queue eller logs. |
| 6. Én tur | Map tur og stop til frontendens API contract. | ID'er, ordering, antal og status matcher kendte data i clone. |
| 7. Én pakkeliste | Hent og cache én leverings kolli, før scannerskærmen åbnes. | Samme kolli/barcodes kan læses offline og efter reload. |
| 8. Én kommentar | Afklar deduplication guarantees/operation log og implementér kun kommentar-write. | Én kommentar med korrekt bruger/reference; retry og lost response håndteres efter den valgte garanti. |
| 9. Ét foto | Map multipart, response og eventuel separat tilknytning. | Filen ligger på staging media storage og kobles til korrekt levering; retries håndteres uden ukontrollerede duplicates. |
| 10. Én underskrift | Integrér SIG-upload, download og lokal cache. | Tegnede PNG-bytes bevares efter sync, tom queue og offline-reload. |
| 11. Ét scan | Oversæt én barcode og scan/manual-intent til legacy-pakkestatus. | Den rigtige pakke ændres; lokalt og bekræftet resultat kan skelnes, og retries er afklaret. |
| 12. Én begivenhed | Verificér én rigtig status code, krav og side effects. | Den korrekte kode og nødvendige data registreres uden gentagne side effects ved retry. |
| 13. Én afslutning | Test afslutning og eksplicit nulstilling hver for sig. | Kolli/parent-delivery, foto og underskrift følger aftalte regler, også ved delvis fejl; navigation muterer ikke data. |
| 14. Ét GPS-punkt | Afklar modtager og send én staging-position. | Reference, capture timestamp og deduplication er korrekte; production tracking er uberørt. |
| 15. Samlet failure scenario | Kombinér først nu handlinger og fremprovokér network/server failures. | Reload, session expiry, omfordeling, lost responses, flere enheder og partial results kan håndteres gennem reconciliation. |

Trin 8 er første business write og kræver bestået isolation og valgt strategi
for idempotency/unknown result. En kommentar er stadig en write med mulige
side effects. Hvis legacy ikke kan udføre atomic deduplication, dokumenterer og
tester vi sikker reconciliation; et vellykket HTTP-kald er ikke bevis for "exactly once".

Efter hvert write-trin sammenholdes response med database, operation log og eventuelt
media storage. Checkmark eller "synkroniseret" i UI'et er ikke nok. Unauthorized og
cross-driver requests skal også afvises.

### Repeatable tests og reset

Brug en kendt baseline med en testchauffør, en testrute, få leveringer og navngivne
kolli. Ved deduplication tests genbruges samme key og payload; ændret payload med
samme key skal afvises kontrolleret. Tag checkpoints efter beståede trin.

Reset samordnes for database clone, operation log og media storage. En gammel operation log må ikke
svare "udført", hvis data bag svaret er blevet fjernet ved restore. Brug et nyt
test-run/environment ID eller et koordineret reset af de afgrænsede testressourcer.
Produktionens browser queues må aldrig ryddes som del af reset. Staging queues/caches
isoleres eller arkiveres efter en aftalt proces, og error logs bevares til reconciliation.

Snapshot-refresh gør ikke gamle queue entries kompatible med de nye data automatisk.
Kontrollér mappings og test-run-identitet, før replay igen tillades.

### Første konkrete leverance

Start med trin 1-4: en dokumenteret, isoleret database clone og et staging-API, der
kun kan arbejde mod clone. Dernæst forbindes én konto og én tur read-only.
Alle adapter layers og offline writes behøver ikke være implementeret for at bevise,
at denne første forbindelse virker.

Dette er et integrationsforslag. Database clone, network rules og staging-API er
ikke oprettet som del af dokumentationsarbejdet.

## Overgang fra verificeret staging til produktion

1. **Verificér API contract:** Brug dokumentation eller et godkendt stagingmiljø med
   testkonti til at afklare auth, ID'er, statusskift, upload og succes-/fejlsvar.
2. **Lav en lille read-only API adapter:** Login, ture, stop og pakker. Sammenlign kendte
  business references, ikke blot om skærmen ser rigtig ud.
3. **Afklar write guarantees før replay:** Vælg native idempotency, backend extension
  eller gateway operation log med en dokumenteret reconciliation-proces for unknown results.
4. **Pilotér én write-type:** Vælg en afgrænset handling, og test med dedikerede
  stagingdata. Udvid først derefter til øvrige offlinehandlinger og side effects.
5. **Test failure scenarios:** Offline/reload, session expiry, lost response efter commit,
   timeout under upload, gatewaycrash, omfordelt tur og handlinger fra flere enheder.
6. **Planlæg browser-cutover:** Separate environments, gamle queues, cacheversioner,
   rollback, retention, monitoring og håndtering af permanent afviste handlinger.
7. **Begrænset produktionspilot:** Udvalgte chauffører og ture med aftalt support,
   backup, stopkriterier og mulighed for tilbagefald. Ingen real-SMS i staging.

## Afklaringer før vi vælger arkitektur

- Kan den eksisterende backend ændres, og kan vi få et sikkert stagingmiljø?
- Hvilken database, authplatform og deploymentmodel bruger den?
- Findes native idempotency eller et unikt eksternt action ID?
- Kan et unknown write result slås sikkert op ved en client reference?
- Hvilke ID'er og status codes er autoritative, inklusive per-kolli afslutning?
- Er medier beskyttede, og kan de hentes til authorized offline cache?
- Hvor skal GPS-punkter afleveres, og hvilke tids-/retentionsregler gælder?
- Hvor længe må en handling være offline, og hvem ejer reconciliation ved conflicts?

### Native idempotency og et unikt eksternt action ID

Spørgsmålet betyder: **Kan den eksisterende backend genkende, at den samme
handling bliver sendt igen, og undgå at udføre den to gange?**

- **Native idempotency:** API'et har allerede indbygget understøttelse for retries
  med samme idempotency key. Det kan returnere det oprindelige resultat uden at
  gentage den udførte handling.
- **Unikt eksternt action ID:** Appen opretter et ID, eksempelvis en UUID, før første
  request og sender det sammen med handlingen. Backend gemmer og kontrollerer
  dette ID, så næste request med samme ID kan genkendes som et retry.

**Eksempel med en kommentar:**

1. Telefonen sender en kommentar med et action ID.
2. Serveren gemmer kommentaren, men forbindelsen ryger, før telefonen modtager svaret.
3. Telefonen kommer online igen og sender samme kommentar med **samme action ID**.
4. Backend genkender den allerede udførte handling og returnerer bekræftelsen,
   uden at oprette kommentaren igen.

**Et action ID alene er ikke nok.** Backend skal håndhæve uniqueness og sikre,
at registreringen af ID'et og selve handlingen sker atomisk, typisk i samme
database transaction. Ellers kan samtidige requests eller et crash stadig skabe
duplicates. Samme ID med en ændret payload skal også afvises.

Et ID, der kun registreres i API adapterens operation log, giver ikke automatisk
denne garanti for en write på legacy-serveren. Ved et tabt upstream-resultat kan
der stadig være behov for reconciliation.

Afklaringen er derfor, om denne beskyttelse allerede findes i den eksisterende
backend, eller om vi skal tilføje den som en backend extension eller designe en
sikker proces til håndtering af unknown results.

## Konklusion

De mest sandsynlige nødvendige layers er API adapter, session/authorization, stabile
ID/status mappings og en verificeret løsning til idempotency og reconciliation.
Derudover skal media cache og environment cutover indgå i overgangsplanen.

Offlineoplevelsen i browseren kan i høj grad genbruges. Den afgørende udfordring
er at gøre retries sikre på den eksisterende backend og undgå, at lokale eller
delvise resultater bliver forvekslet med accepterede forretningshandlinger.