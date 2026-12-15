@echo off
setlocal
cd /d "%~dp0"
title Coink v1.2 - Local preview
set "COINK_EDITION=community"
set "COINK_HOST=127.0.0.1"
set "COINK_IGNORE_LEGACY_ENV=1"
rem Isolate the preview from both current and legacy deployment configuration.
for %%N in (PUBLIC_ORIGIN TRUSTED_PROXIES MODEL_API_KEY MODEL_BASE_URL MODEL_ID) do (
  set "COINK_%%N="
)
set "DATA_DIR=%~dp0data\preview-v12"
set "PORT=5182"
set "COINK_NEEDS_BUILD="
if not exist "node_modules\tsx\package.json" (
  echo Run npm ci in this folder first.
  pause
  exit /b 1
)
if not exist "dist\community\index.html" set "COINK_NEEDS_BUILD=yes"
if not exist "dist\community\liquidity\index.html" set "COINK_NEEDS_BUILD=yes"
if defined COINK_NEEDS_BUILD (
  node scripts\build-edition.mjs community
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
echo Open the local address printed below. Press Ctrl+C to stop.
node --import tsx server\index.ts --production
if errorlevel 1 pause
endlocal
