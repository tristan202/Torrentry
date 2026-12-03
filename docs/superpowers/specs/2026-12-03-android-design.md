# Torrentry til Android – design

## Formål

Allan vil kunne bruge Torrentry fra sin Android-telefon til fire ting:

- **Overvåge** downloads på sine servere.
- **Tilføje** magnet-links og .torrent-filer fra telefonen.
- **Starte og stoppe** torrents.
- **Slette** torrents, ligesom på pc'en: kun torrenten, eller torrent og data.

Pc-udgaven (Tauri 2, Windows) findes allerede og skal blive ved med at virke uændret.

## Mål

- En Android-app (APK), bygget fra samme repo og samme Tauri-projekt som pc-udgaven.
- En ny brugerflade til telefonen. Torrentlisten vises som kort med:
  - navn
  - fremskridtsbjælke
  - status
  - hastighed ned og op
  - ETA

  Filtre vises som faner: alle, henter, seeder, færdige, stoppede, aktive, inaktive og fejl, ligesom på pc. Der er også søgning på navn, og listen opdateres automatisk hvert 3. sekund (POLL_MS).
- **Detaljer:** tryk på et kort for at se generel information (størrelse, ratio, seedtid, mappe, label, sværmtal), trackere og filer. Peers er valgfrit (se "Overladt til den, der bygger").
- **Tilføj** via en knap: et felt til magnet-links (ét pr. linje) og en filvælger til .torrent-filer. Torrents startes som standard.
- **Åbn fra andre apps:**
  - Et tryk på et `magnet:`-link i browseren skal kunne åbne Torrentry.
  - At åbne eller dele en .torrent-fil (fra Filer, Downloads eller browseren) skal kunne åbne Torrentry.

  I begge tilfælde tilføjes torrenten til den valgte server, og der vises en kvittering.
- **Start og stop:** fra kortet, via langt tryk eller fra detaljesiden, med det eksisterende `api.action`.
- **Slet:** fra kortet, via langt tryk eller fra detaljesiden. Der er to valg, "Fjern torrent" og "Slet torrent og data". Begge bekræftes først, ligesom på pc.
- **Servere** oprettes, redigeres og slettes på telefonen med de samme felter som på pc:
  - klienttype, navn, URL og brugernavn
  - adgangskode
  - "ignorer SSL-certifikatfejl"
  - "Test forbindelse"

  Der kan vælges mellem flere servere.
- Samme 7 sprog. Sproget følger telefonen og kan ændres i indstillingerne.
- **Udgivelse:**
  - En signeret APK lægges på den samme GitHub-release som pc-installeren, f.eks. `Torrentry_X_android.apk`.
  - Versionsnummeret er det samme som pc'ens.
  - README beskriver, hvordan APK'en bygges og signeres.

## Ikke-mål (ikke med i første udgave)

- Recheck. Kan tilføjes senere med samme `api.action`.
- Seedgrænsen. Den håndhæves kun af pc-udgaven; telefonen skal ikke køre i baggrunden. Felterne for seedgrænse i server-editoren vises ikke på telefonen, men de eksisterende værdier skal bevares, hvis en server gemmes. Telefonen har dog sin egen serverliste, så det er kun relevant inden for telefonen.
- Kolonner, træk og slip, systembakken, opdatering inde fra appen, enkeltinstans, vinduesstørrelse, filtilknytning på Windows og flytning af servere fra 2.x eller PureBasic.
- Play Butik.
- Synkronisering af servere mellem pc og telefon.
- iOS.

## Anti-mål (fejl, selv hvis det teknisk virker)

- Pc-udgaven ændrer adfærd eller udseende, eller holder op med at virke.
- Forbindelseskoden til de fire klienter (`renderer/backends/`) bliver kopieret til en separat mobilversion. Den skal deles.
- Adgangskoder ligger et sted, hvor andre apps kan læse dem, f.eks. offentlig lagerplads, logfiler eller URL'er.
- Telefonen sletter data uden bekræftelse.

## Begrænsninger og hvad der findes i dag

- **`renderer/`** er frontend til pc og indlæses direkte (`withGlobalTauri`, ES-moduler, intet byggetrin).
  - `renderer/app.js` stiller `window.api` til rådighed: servere, adgangskoder, poll, action, remove, addFiles, addUrls, onOpened og mere. Svarene har formen `{value}` eller `{error}`.
  - `renderer/renderer.js` er pc-brugerfladen.
  - `renderer/strings.js` har oversættelserne.
  - `renderer/backends/*.js` taler med rTorrent, qBittorrent, Transmission og Deluge. Al HTTP går gennem Rust-kommandoen `http`.
- **`src-tauri/src/main.rs`** har kommandoerne `http`, `read_data`, `write_data`, `secret_get`, `secret_set`, `electron_decrypt`, `take_opened` og `set_tray`. Plugins: single-instance, window-state, updater og tray.
  - `data_path` bruger %APPDATA%.
  - `secret_*` bruger crate'en keyring, der kun er sat op til Windows.
  - `collect()` læser magnet-links og .torrent-stier fra argv.
- **reqwest** bruger i dag standard-TLS, som på Android ville kræve OpenSSL. På Android skal der bruges rustls, eller noget tilsvarende der kan bygges til Android uden OpenSSL. `danger_accept_invalid_certs` skal stadig virke.
- **Værktøjer på maskinen:**
  - Til stede: Android SDK (`%LOCALAPPDATA%\Android\Sdk`, med platform-tools, platforms, build-tools og cmdline-tools) og JDK 21.
  - Mangler: NDK og Rusts Android-targets. De skal installeres, og README skal beskrive det.
- **Signering:** APK'en signeres med TidyTag Companions release-nøgle (se nedenfor), som ligger uden for repoet. Nøglen og dens adgangskode må aldrig committes. Uden den samme nøgle kan en ny version ikke installeres oven på en gammel.
- **Pc-buildet** (`npx tauri build`, NSIS, updater-signering) skal fortsat virke uændret.

## Fremgangsmåder (overvejet)

1. **Tauri på Android med en ny telefonskærm.** *Valgt.* `app.js`, backends og strings deles. Telefonen får sin egen HTML, JS og CSS. Det koster tilpasninger i Rust med `cfg` til mobil.
2. **Den samme pc-skærm gjort responsiv.** Fravalgt: pc-skærmen er bygget til mus, højreklik og træk, og pc-udgaven risikerer at blive ramt af fejl, der kun skulle ramme telefonen.
3. **En native Kotlin-app.** Fravalgt: al klientkode skulle skrives om og vedligeholdes to steder.
4. **PWA eller hjemmeside.** Fravalgt: browseren kan ikke tale direkte med torrentserverne (CORS og selvsignerede certifikater) uden en server ind imellem.

## Besluttet

- **Én Tauri-app, to skærme.** Platformen afgør, om pc- eller telefonskærmen indlæses. `index.html` kan f.eks. vælge ud fra `window.__TAURI__` / OS-plugin eller user agent, eller der bruges en separat mobil-HTML.
- **`app.js`** bruges af begge skærme. De pc-specifikke dele afgrænses, så telefonen ikke kalder dem:
  - migration fra 2.x og PureBasic
  - tray
  - updater
  - `electron_decrypt`
- **Adgangskoder på Android** gemmes i appens private lagerplads, der er sandboxet af Android. Det kan være en fil i appens data-mappe, eller krypteret med Android Keystore, hvis det er ligetil. API'et udadtil (`secret_get` og `secret_set`) er det samme som på pc.
- **Data på Android** (`servers.v3.json` og `prefs.json`) ligger i appens data-mappe i stedet for %APPDATA%.
- **Desktop-plugins** (single-instance, window-state, updater, tray) og `electron_decrypt` er kun aktive på desktop.
- **Magnet-links og .torrent-filer**, der åbnes i appen, leveres til den samme `onOpened`-mekanisme (`{ urls, files }`), som pc-skærmen bruger. Det gælder både når appen er lukket, og når den allerede kører.
- Et lille **"Torrentry"-ikon** som appikon (fra `src-tauri/icons`).

## Afgjort efter gennemlæsning (Claudes valg)

- **Keystore (godkendt af Allan):** APK'en signeres med den samme nøgle som TidyTag Companion: `%USERPROFILE%\.tidytag\release.jks`. Alias og adgangskoder læses fra `%USERPROFILE%\.tidytag\release.properties` på samme måde som TidyTags `make-release.ps1`. Byggescriptet læser dem selv; de kopieres ikke, skrives ikke i repoet og vises ikke i log.
- **Mock-servere:** de ligger uden for repoet, i `mocks.js` i en tidligere arbejdsmappe hos Claude, og kan genbruges til test. De simulerer alle fire klienter.
- **Rust:**
  - `main.rs` bliver til et lib med `mobile_entry_point`.
  - På Windows bevares den nuværende TLS (native-tls); rustls bruges kun på Android.
- **Appikon:** Android-ikonerne laves med `tauri icon` ud fra den eksisterende ikonfil.
- **Backup:** adgangskoder og serverfiler holdes ude af Androids automatiske backup.

## Overladt til den, der bygger

- Den præcise opbygning af filerne (separat `mobile.html`, eller én `index.html` der vælger).
- Hvordan intents (magnet-skemaet, VIEW og SEND af .torrent) tages imod i Android:
  - tauri-plugin-deep-link til skemaet
  - et lille Kotlin-stykke eller et plugin til `content://`-filer
- Om peers kommer med i detaljerne.
- Telefonskærmens visuelle detaljer, inden for pc-udgavens farver og tema, så de to ligner hinanden.
- Hvordan telefonskærmen testes: emulator, en tilsluttet telefon via adb, og/eller de eksisterende mock-servere.
