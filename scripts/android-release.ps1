param([switch]$SkipWebBuild, [switch]$PrepareOnly, [switch]$IsolatedBuild)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
Set-Location $root
if (!$env:JAVA_HOME) {
  $jdk = Get-ChildItem -Path 'release\tools' -Directory -Filter 'jdk*' -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($jdk) { $env:JAVA_HOME = $jdk.FullName }
}
if (!$env:ANDROID_HOME) { $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
if (!$env:JAVA_HOME) { throw 'Set JAVA_HOME to JDK 21.' }
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
if (!$SkipWebBuild -and !$PrepareOnly) {
  npm.cmd run build
  if ($LASTEXITCODE) { throw 'Web build failed' }
}
node node_modules/@capacitor/cli/bin/capacitor sync android
if ($LASTEXITCODE) { throw 'Capacitor sync failed' }
if (!$env:MIKI_ANDROID_KEYSTORE) {
  $location = Join-Path $env:USERPROFILE '.miki-ai\android-signing'
  New-Item -ItemType Directory -Force -Path $location | Out-Null
  $env:MIKI_ANDROID_KEYSTORE = Join-Path $location 'release.p12'
  $passFile = Join-Path $location 'release.dpapi'
  if (!(Test-Path -LiteralPath $passFile)) {
    if (Test-Path -LiteralPath $env:MIKI_ANDROID_KEYSTORE) { throw 'Signing password missing. Restore from backup.' }
    $entropy = New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($entropy)
    $pw = ConvertTo-SecureString ([Convert]::ToBase64String($entropy)) -AsPlainText -Force
    ConvertFrom-SecureString $pw | Set-Content -LiteralPath $passFile
  }
  $secret = Get-Content -LiteralPath $passFile | ConvertTo-SecureString
  $env:ANDROID_KEYSTORE_PASSWORD = [System.Net.NetworkCredential]::new('', $secret).Password
  $env:ANDROID_KEY_PASSWORD = $env:ANDROID_KEYSTORE_PASSWORD
  $env:ANDROID_KEY_ALIAS = 'miki'
  if (!(Test-Path -LiteralPath $env:MIKI_ANDROID_KEYSTORE)) {
    & "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -keystore $env:MIKI_ANDROID_KEYSTORE -storetype PKCS12 -alias miki -keyalg RSA -keysize 3072 -validity 11000 -storepass:env ANDROID_KEYSTORE_PASSWORD -keypass:env ANDROID_KEY_PASSWORD -dname 'CN=MIKI AI Assistant'
    if ($LASTEXITCODE) { throw 'Android signing key generation failed' }
  }
}
$outputDirectory = Join-Path $root 'android\app\build'
$gradleOptions = @()
if ($IsolatedBuild) {
  $outputDirectory = Join-Path ([IO.Path]::GetTempPath()) ('miki-build-' + [Guid]::NewGuid().ToString('N'))
  $gradleOptions += "-PmikiBuildDir=$outputDirectory"
  Write-Host "Using isolated Android build directory $outputDirectory"
}
Push-Location android
try {
  $task = if ($PrepareOnly) { ':app:assembleDebug' } else { ':app:assembleRelease' }
  & .\gradlew.bat --no-daemon --max-workers=3 --console=plain @gradleOptions $task
  if ($LASTEXITCODE) { throw 'Gradle failed' }
} finally {
  Pop-Location
  $env:ANDROID_KEYSTORE_PASSWORD = $null
  $env:ANDROID_KEY_PASSWORD = $null
}
if ($PrepareOnly) { return }
$ver = (Get-Content package.json -Raw | ConvertFrom-Json).version
$apk = "release\MIKI-AI-$ver.apk"
$buildTools = Get-ChildItem "$env:ANDROID_HOME\build-tools" -Directory | Sort-Object Name -Descending | Select-Object -First 1
$artifact = Join-Path $outputDirectory 'outputs\apk\release\app-release.apk'
& "$($buildTools.FullName)\apksigner.bat" verify --verbose --print-certs $artifact
if ($LASTEXITCODE) { throw 'APK signature invalid' }
Copy-Item -LiteralPath $artifact -Destination $apk
Get-FileHash -LiteralPath $apk -Algorithm SHA256
