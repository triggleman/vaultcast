@echo off
title VaultCast - Made by ToadFx
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js isn't installed. Get the LTS version from https://nodejs.org then run this again.
  echo.
  pause
  exit /b
)

if not exist node_modules (
  echo Installing VaultCast for the first time...
  call npm install --omit=dev
)

start "" cmd /c "timeout /t 3 >nul & start http://localhost:3000"
node server.js
pause
