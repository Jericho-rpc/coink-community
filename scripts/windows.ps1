param([ValidateSet('start','install','upgrade')][string]$Action='start')
$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
if (!(Get-Command node.exe -ErrorAction SilentlyContinue)) {
  if (!(Get-Command winget.exe -ErrorAction SilentlyContinue)) {throw 'Install Node.js LTS 24.14+ from https://nodejs.org/'}
  if ((Read-Host 'Install Node.js LTS via winget? [y/N]') -ne 'y') {exit 1}
  winget.exe install -e --id OpenJS.NodeJS.LTS
  if ($LASTEXITCODE) {exit $LASTEXITCODE}
  Write-Host 'Open CoinK.cmd again after installation.'
  pause
  exit 0
}
node.exe scripts/preflight.mjs --install
if ($LASTEXITCODE) {exit $LASTEXITCODE}
if ($Action -eq 'upgrade') {
  Write-Host 'Stop service and recorder. Export browser data and back up data + .env first. Use a fresh release folder. See public/guide.html#backup.'
  if (Test-Path -LiteralPath 'data') {throw 'Use a fresh release folder; do not overwrite an existing workspace.'}
}
if ($Action -ne 'start' -or !(Test-Path node_modules/tsx) -or !(Test-Path dist/community/liquidity/index.html)) {
  npm.cmd ci --no-fund --no-audit
  if ($LASTEXITCODE) {exit $LASTEXITCODE}
  npm.cmd run build
  if ($LASTEXITCODE) {exit $LASTEXITCODE}
}
if ($Action -eq 'upgrade') {Write-Host 'Ready. Migrate your stopped workspace before starting.'; exit 0}
npm.cmd start
exit $LASTEXITCODE
