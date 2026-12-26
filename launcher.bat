@echo off
title Sparks Rizz
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install the LTS version from https://nodejs.org and run this again.
  pause & exit /b 1
)
for /f "tokens=1,2 delims=." %%a in ('node -p "process.versions.node"') do set MAJ=%%a& set MIN=%%b
if %MAJ% LSS 22 (
  echo Sparks Rizz needs Node.js 22.13 or newer. You have %MAJ%.%MIN%. Install the current LTS from https://nodejs.org
  pause & exit /b 1
)
if not exist node_modules (
  echo Installing dependencies, one time only...
  call npm install --no-audit --no-fund
)
start "" http://localhost:5000
node --no-warnings server.js
pause
