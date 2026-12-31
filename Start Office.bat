@echo off
title My AI Office
cd /d "%~dp0"

rem Already running? Then just open it.
curl -s -o nul http://127.0.0.1:5199/
if not errorlevel 1 (
  start "" http://127.0.0.1:5199/
  exit /b
)

if not exist node_modules call npm install
echo Close this window to stop the office.
call npm run dev -- --open
pause
