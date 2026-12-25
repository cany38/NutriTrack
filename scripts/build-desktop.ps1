$ErrorActionPreference = "Continue"
Set-Location (Split-Path -Parent $PSScriptRoot)

# The desktop shell needs the traced standalone server. A normal web build does
# not set this, so `next start` keeps working there.
$env:HT_STANDALONE = "1"

if (-not (Test-Path "node_modules")) {
  Write-Host "Installing app dependencies..."
  npm ci --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw "App dependency install failed." }
}

Write-Host "Building the Next.js app..."
npm run build
if ($LASTEXITCODE -ne 0) { throw "Next build failed." }

Write-Host "Preparing the server folder..."
node desktop\scripts\prepare-server.mjs
if ($LASTEXITCODE -ne 0) { throw "Server preparation failed." }

if (-not (Test-Path "desktop\node_modules\electron")) {
  Write-Host "Installing desktop dependencies..."
  npm --prefix desktop ci --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw "Desktop dependency install failed." }
}

if (-not (Test-Path "desktop\node_modules\electron\dist\electron.exe") -and (Test-Path "desktop\node_modules\electron\install.js")) {
  Write-Host "Downloading the Electron runtime for local runs..."
  node desktop\node_modules\electron\install.js
  if ($LASTEXITCODE -ne 0) { throw "Electron runtime download failed." }
}

Write-Host "Building the Windows installer and the portable exe..."
npm --prefix desktop run dist
if ($LASTEXITCODE -ne 0) { throw "electron-builder failed." }

$appRoot = (Get-Location).Path
$release = Join-Path $appRoot "desktop\release"
$outputs = @("NutriTrack-Setup.exe", "NutriTrack.exe")
foreach ($name in $outputs) {
  $source = Join-Path $release $name
  if (-not (Test-Path $source)) { throw "Missing build output $source" }
  Copy-Item -LiteralPath $source -Destination (Join-Path $appRoot $name) -Force
}
Remove-Item -LiteralPath $release -Recurse -Force -ErrorAction SilentlyContinue

Write-Host ""
Write-Host "Done:"
foreach ($name in $outputs) {
  $file = Get-Item (Join-Path $appRoot $name)
  Write-Host ("  " + $file.FullName + "  (" + [math]::Round($file.Length / 1MB, 1) + " MB)")
}
