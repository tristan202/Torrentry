# Builds the signed Torrentry release APK (arm64) and copies it to
# src-tauri\target\release\bundle\android\Torrentry_<version>_android.apk.
# Signing values are read from %USERPROFILE%\.tidytag\release.properties (keystore, storePassword,
# keyAlias, keyPassword) and handed to Gradle as environment variables; they are never printed or stored.
#   powershell -ExecutionPolicy Bypass -File scripts\build-android.ps1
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
$env:TORRENTRY_KEYSTORE = $p.keystore
$env:TORRENTRY_STORE_PASSWORD = $p.storePassword
$env:TORRENTRY_KEY_ALIAS = $p.keyAlias
$env:TORRENTRY_KEY_PASSWORD = $p.keyPassword

if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk" }
if (-not $env:NDK_HOME) { $env:NDK_HOME = "$env:ANDROID_HOME\ndk\27.3.13750724" }
if (-not $env:JAVA_HOME) { $env:JAVA_HOME = 'C:\Users\allan\tools\rea\jdk-21.0.12.1+1' }

$version = (Get-Content "$root\package.json" -Raw | ConvertFrom-Json).version
if (-not $version) { throw 'No version in package.json' }

# no Gradle daemon left behind holding the signing environment variables
$env:GRADLE_OPTS = (($env:GRADLE_OPTS, '-Dorg.gradle.daemon=false') -join ' ').Trim()

# drop old release output so a stale APK can never be copied
$apkDir = "$root\src-tauri\gen\android\app\build\outputs\apk"
Get-ChildItem $apkDir -Directory -ErrorAction SilentlyContinue | ForEach-Object { Remove-Item "$($_.FullName)\release" -Recurse -Force -ErrorAction SilentlyContinue }
$start = Get-Date

& npx tauri android build --apk --target aarch64
if ($LASTEXITCODE -ne 0) { throw 'Android build failed' }

$built = Get-ChildItem $apkDir -Recurse -Filter '*.apk' |
  Where-Object { $_.Directory.Name -eq 'release' -and $_.Name -notmatch 'unsigned' -and $_.LastWriteTime -ge $start } |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $built) { throw 'No freshly built signed release APK found in the Gradle output' }
$out = "$root\src-tauri\target\release\bundle\android"
New-Item -ItemType Directory -Force $out | Out-Null
$apk = "$out\Torrentry_${version}_android.apk"
Copy-Item $built.FullName $apk -Force
Write-Host "APK: $apk"
