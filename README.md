# Torrentry

A remote control for rTorrent, qBittorrent, Transmission and Deluge. Built with [Tauri](https://tauri.app). Version 3 replaces the Electron-based 2.x, which replaced the original PureBasic version.

## Getting started

Requires Node.js 18 or newer, Rust, and on Windows the Visual Studio C++ build tools.

```
npm install
npm start
```

Build the Windows installer (ends up in `src-tauri/target/release/bundle/nsis/`):

```
npm run dist
```

The build also signs the update files that the in-app updater downloads, so it needs the private signing key: set `TAURI_SIGNING_PRIVATE_KEY` to the key file (`%USERPROFILE%\.tauri\torrentry.key`) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` to an empty string before building. The public key is in `src-tauri/tauri.conf.json`. A release needs the installer, its `.sig` file and a `latest.json` uploaded to GitHub; the app reads `latest.json` from the latest release. Keep the key safe: without it, installed copies can't be updated in-app.

## Features

- Several servers in the sidebar; click one to switch. rTorrent (XML-RPC), qBittorrent (WebUI API v2), Transmission (RPC) and Deluge (Web UI) are supported.
- Torrent list with sortable, resizable columns. Right-click a column header to show or hide columns.
- Seeds and peers show the swarm total in parentheses, e.g. `3 (120)`, which hints whether a torrent is dead. Sorting uses the connected number.
- Filters with counts: all, downloading, seeding, completed, stopped, active, inactive, error. Search by name.
- Details for the selected torrent: general info, trackers, peers and files.
- Add .torrent files (Ctrl+O, or drag them onto the window) and magnet links (Ctrl+U, drag, or paste anywhere).
- Start, stop, recheck, remove, or remove with data (with confirmation).
- Test connection from the server editor or the error banner.
- Passwords are stored in Windows Credential Manager.
- Optional seed limit per server: after a set number of days of seeding, finished torrents are removed, with or without their data. Checked every 5 minutes while Torrentry runs. Before anything is removed, a message counts down 30 seconds; click it to cancel.
- Opens magnet links from the browser and .torrent files from Explorer.
- Minimize to tray and close to tray, each optional.
- Updates itself: checks GitHub at startup and every 12 hours and asks before installing. The automatic check can be turned off in the settings menu (gear button), which also has **Check for updates now**.
- Android: a phone version (`dk.torrentry.remote`) with the same servers, torrent list, details and add/start/stop/remove actions, in a touch layout. See [Android](#android).
- 7 languages: Danish, English, German, French, Italian, Spanish and Swedish.

On first start, servers, passwords and language are taken from 2.x (`%APPDATA%\Torrentry\servers.json`), or else from the PureBasic version's `servers.ini`. The old files are left untouched, so 2.x keeps working.

| Key | Action |
|---|---|
| Ctrl+O | Add .torrent files |
| Ctrl+U | Add magnet links |
| F5 | Refresh now |
| Ctrl+F | Search |
| Ctrl+B | Show/hide sidebar |
| Ctrl+A, arrows, Shift/Ctrl+click | Select torrents |
| Right-click | Torrent actions |

## Layout

- `src-tauri/` – the Rust side: HTTP requests, files in `%APPDATA%\Torrentry`, passwords, and reading 2.x's encrypted passwords
- `renderer/app.js` – servers, migration and polling (the `api` the interface uses)
- `renderer/backends/` – one file per client, all with the same methods (see `common.js`)
- `renderer/renderer.js` – the user interface; `strings.js` holds all texts

## Android

The phone version is built from the same code (Tauri 2 mobile) and uses the same client backends.

Requirements: Node.js, Rust with the Android targets (`rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android`), a JDK 21, and the Android SDK with the NDK. Install the SDK parts with `sdkmanager`: `platform-tools`, `platforms;android-36`, `platforms;android-37.0`, `build-tools;35.0.0`, `build-tools;36.0.0` and `ndk;27.3.13750724`. Set `ANDROID_HOME` (e.g. `%LOCALAPPDATA%\Android\Sdk`), `NDK_HOME` (`%ANDROID_HOME%\ndk\27.3.13750724`) and `JAVA_HOME`. The Android project is in `src-tauri/gen/android`; the Android app has its own version, `version` in `src-tauri/tauri.android.conf.json` (it becomes the versionName and versionCode).

Debug build for an emulator: `npx tauri android build --debug --target x86_64 --apk`.

Release build, signed:

```
powershell -ExecutionPolicy Bypass -File scripts\build-android.ps1
```

The script reads the signing values (`keystore`, `storePassword`, `keyAlias`, `keyPassword`) from `%USERPROFILE%\.tidytag\release.properties`, so the APK is signed with the same `.tidytag` key as TidyTag Companion (an update over an installed copy works). The values go to Gradle as environment variables and are never printed or stored in the repository. Without that file the script stops, and a release build without signing values fails; no unsigned release is made. The result is `src-tauri/target/release/bundle/android/Torrentry_<version>_android.apk`. Upload it to its own GitHub release (tag `android-v<version>`), created with `--latest=false`: the Windows updater reads `latest.json` from the latest release, so an Android release must never become the latest. `-Target x86_64` builds a signed release for the x86_64 emulator instead (`Torrentry_<version>_android_x86_64.apk`, for testing; don't upload it).

What the phone version does: several servers, the torrent list with filters and search, torrent details, adding .torrent files and magnet links, start, stop and remove (with confirmation), the 7 languages, and updates: at start and when it comes back to the front (at most once an hour) it looks for a newer `android-v<version>` release on GitHub with a `*_android.apk`, downloads it and opens Android's install dialog (the first time Android asks to allow Torrentry to install apps). What it does not do: recheck, the seed limit, column settings and the system tray. Seed limit settings of a server saved on the phone are kept unchanged.
