# Opdatering inde i Torrentry for Android – kort design

Godkendt af Allan 2026-12-04 ("1, gå i gang").

## Formål

Telefonen skal selv opdage en ny Android-version og tilbyde at opdatere, ligesom pc-udgaven, så Allan ikke skal hente APK'en fra GitHub i hånden.

## Valgt fremgangsmåde (1 af 2)

1. **Valgt: appen henter APK'en selv og åbner Androids installationsdialog.** Det er ét tryk, og fremskridtet vises undervejs.
2. **Fravalgt: åbne APK-linket i browseren.** Det giver flere tryk, og APK'en bliver liggende i Overførsler.

## Design

- **Hvor opdateringen findes:** GitHub-API'et `repos/tristan202/Torrentry/releases`. Appen tager den nyeste udgivelse, som opfylder alle disse:
  - tagget er `android-v<version>`
  - den er hverken kladde eller prerelease
  - den har en fil, der ender på `_android.apk`

  Er versionen højere end appens egen, tilbydes den. Kaldet går gennem den eksisterende Rust-kommando `http`.
- **Hvornår:** ved opstart og når appen kommer i forgrunden igen, højst én gang i timen. Det sker kun, når "Søg automatisk efter opdateringer" er slået til (standard). Indstillingen er den samme `autoUpdate`-pref som på pc og vises i Indstillinger sammen med "Søg efter opdateringer nu".
- **Tilbuddet:** et ark med "Torrentry X er klar" og knapperne Senere / Opdatér nu.
  - Senere: der spørges ikke igen om den samme version, før appen startes igen.
- **Hentning:** Rust-kommandoen `download_update(url)` gemmer filen i `<cache>/update/update.apk`. Undervejs sendes `update-progress`-events, og fremskridtet vises som en besked.
  - Kun URL'er under `https://github.com/tristan202/Torrentry/releases/download/android-v` hentes, og omdirigeringer følges.
  - Filen skrives først som `.part` og omdøbes, når den er hentet færdig.
- **Installation:** Kotlin stiller `window.TorrentryUpdate.install()` til rådighed (JavascriptInterface). Den kan kun én ting: åbne Androids installer på den faste fil, gennem en FileProvider (`<pakke>.update`), der kun giver adgang til `cache/update/`.
  - Manifestet får `REQUEST_INSTALL_PACKAGES`. Første gang spørger Android selv, om Torrentry må installere apps.
- **Sikkerhed:** Android installerer kun en opdatering, der er signeret med samme nøgle. MainActivity afviser allerede delte URI'er fra vores egne providere.

## Ikke med

- Opdatering i baggrunden eller notifikationer, når appen er lukket.
- Release-noter i arket.
- Sletning af den hentede APK efter installation. Den ligger i cachen, som Android selv rydder, og overskrives ved næste opdatering.

## Test

- Unit-test af udvælgelsen af udgivelse og versionssammenligningen (node --test).
- Emulator: installér en 0.9.0-build, lad den finde 1.0.0 på GitHub, opdatér, og bekræft, at versionen bagefter er 1.0.0, og at serverne er bevaret.
