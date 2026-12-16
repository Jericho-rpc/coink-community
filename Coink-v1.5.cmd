@echo off
setlocal
cd /d "%~dp0"
title Coink v1.5 - Local preview
set "COINK_EDITION=community"
set "COINK_HOST=127.0.0.1"
set "COINK_IGNORE_LEGACY_ENV=1"
set "COINK_PUBLIC_ORIGIN="
set "COINK_TRUSTED_PROXIES="
set "DATA_DIR=%~dp0data\preview-v13"
set "PORT=5184"
if not exist "node_modules\tsx\package.json" (
  echo Run npm ci in this folder first.
  pause
  exit /b 1
)
if not exist "dist\community\index.html" goto build
if not exist "dist\community\liquidity\index.html" goto build
findstr /C:"Coink 1.4" dist\community\guide.html >nul && goto start
:build
node scripts\build-edition.mjs community
if errorlevel 1 (
  pause
  exit /b 1
)
:start
echo Open http://127.0.0.1:5184/ and press Ctrl+C to stop.
node --env-file-if-exists=.env --use-env-proxy --import tsx server\index.ts --production
if errorlevel 1 pause
endlocal
