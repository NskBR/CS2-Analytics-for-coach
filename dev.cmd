@echo off
setlocal
cd /d "%~dp0"
set "CARGO_NET_OFFLINE=true"
set "TAURI_CLI=%~dp0node_modules\.bin\tauri.cmd"
if not exist "%TAURI_CLI%" set "TAURI_CLI=%USERPROFILE%\OneDrive\Documents\GitHub\SFDownloader-App\node_modules\.bin\tauri.cmd"
if not exist "%TAURI_CLI%" (
  echo Tauri CLI indisponivel. Execute npm ci nesta pasta.
  exit /b 1
)
call "%TAURI_CLI%" dev --config dev.conf.json
exit /b %errorlevel%

