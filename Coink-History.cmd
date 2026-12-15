@echo off
setlocal
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\history-connect\connect.ps1"
set "COINK_HISTORY_EXIT=%ERRORLEVEL%"
if not "%COINK_HISTORY_EXIT%"=="0" pause
exit /b %COINK_HISTORY_EXIT%
