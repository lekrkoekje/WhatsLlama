@echo off
chcp 65001 >nul
title WhatsLlama
cd /d "%~dp0"

where node >nul 2>nul || (
  echo Node.js is missing. Install it from https://nodejs.org and try again.
  pause
  exit /b 1
)

if not exist node_modules\baileys (
  call npm install --no-audit --no-fund || (pause & exit /b 1)
)

node src\index.js
pause
