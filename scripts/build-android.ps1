# Builds the signed Torrentry release APK (arm64) and copies it to
# src-tauri\target\release\bundle\android\Torrentry_<version>_android.apk.
# Signing values are read from %USERPROFILE%\.tidytag\release.properties (keystore, storePassword,
# keyAlias, keyPassword) and handed to Gradle as environment variables; they are never printed or stored.
# -Target x86_64 builds a signed release for the x86_64 emulator instead (Torrentry_<version>_android_x86_64.apk).
#   powershell -ExecutionPolicy Bypass -File scripts\build-android.ps1 [-Target x86_64]
param([ValidateSet('aarch64', 'x86_64')][string]$Target = 'aarch64')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $root

$props = "$env:USERPROFILE\.tidytag\release.properties"
if (-not (Test-Path $props)) { throw "No $props - an unsigned release is not built. Create it (keystore, storePassword, keyAlias, keyPassword) first." }
$p = @{}
Get-Content $props | Where-Object { $_ -match '^\s*([^#=]+?)\s*=\s*(.*)$' } | ForEach-Object { $p[$Matches[1]] = $Matches[2].TrimEnd() }
foreach ($k in 'keystore', 'storePassword', 'keyAlias', 'keyPassword') {
  if (-not $p[$k]) { throw "$props has no value for '$k'" }
}
try {
  $env:TORRENTRY_KEYSTORE = $p.keystore
  $env:TORRENTRY_STORE_PASSWORD = $p.storePassword
  $env:TORRENTRY_KEY_ALIAS = $p.keyAlias
  $env:TORRENTRY_KEY_PASSWORD = $p.keyPassword

  if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk" }
  if (-not $env:NDK_HOME) { $env:NDK_HOME = "$env:ANDROID_HOME\ndk\27.3.13750724" }
  if (-not $env:JAVA_HOME) { $env:JAVA_HOME = 'C:\Users\allan\tools\rea\jdk-21.0.12.1+1' }

  $version = (Get-Content "$root\src-tauri\tauri.android.conf.json" -Raw | ConvertFrom-Json).version
  if (-not $version) { throw 'No version in src-tauri\tauri.android.conf.json' }

  # no Gradle daemon left behind holding the signing environment variables
  $env:GRADLE_OPTS = (($env:GRADLE_OPTS, '-Dorg.gradle.daemon=false') -join ' ').Trim()

  # drop old release output so a stale APK can never be copied
  $apkDir = "$root\src-tauri\gen\android\app\build\outputs\apk"
  Get-ChildItem $apkDir -Directory -ErrorAction SilentlyContinue | ForEach-Object { Remove-Item "$($_.FullName)\release" -Recurse -Force -ErrorAction SilentlyContinue }
  $start = Get-Date

  & npx tauri android build --apk --target $Target
  if ($LASTEXITCODE -ne 0) { throw 'Android build failed' }

  $built = Get-ChildItem $apkDir -Recurse -Filter '*.apk' |
    Where-Object { $_.Directory.Name -eq 'release' -and $_.Name -notmatch 'unsigned' -and $_.LastWriteTime -ge $start } |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $built) { throw 'No freshly built signed release APK found in the Gradle output' }
  $out = "$root\src-tauri\target\release\bundle\android"
  New-Item -ItemType Directory -Force $out | Out-Null
  $suffix = if ($Target -eq 'aarch64') { '' } else { "_$Target" }
  $apk = "$out\Torrentry_${version}_android$suffix.apk"
  Copy-Item $built.FullName $apk -Force
  Write-Host "APK: $apk"
} finally {
  # never leave the signing values in the session (e.g. when the script is dot-sourced)
  Remove-Item Env:TORRENTRY_KEYSTORE, Env:TORRENTRY_STORE_PASSWORD, Env:TORRENTRY_KEY_ALIAS, Env:TORRENTRY_KEY_PASSWORD -ErrorAction SilentlyContinue
}
