@echo off
setlocal
cd /d "%~dp0" || exit /b 1
node scripts\history-recorder.mjs
if errorlevel 1 pause
