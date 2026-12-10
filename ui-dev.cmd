@echo off
setlocal
cd /d "%~dp0"
if exist "node_modules\@oven\bun-windows-x64\bin\bun.exe" (
  "node_modules\@oven\bun-windows-x64\bin\bun.exe" --watch dev-server.ts
  exit /b
)
if exist "..\bun-tool\node_modules\@oven\bun-windows-x64\bin\bun.exe" (
  "..\bun-tool\node_modules\@oven\bun-windows-x64\bin\bun.exe" --watch dev-server.ts
  exit /b
)
if exist "..\bun-tool\node_modules\@oven\bun-windows-x64-baseline\bin\bun.exe" (
  "..\bun-tool\node_modules\@oven\bun-windows-x64-baseline\bin\bun.exe" --watch dev-server.ts
  exit /b
)
bun --watch dev-server.ts

