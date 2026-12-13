@echo off
rem Double-click this file to start Game Review on Windows.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Download the LTS version from https://nodejs.org, install it, then try again.
  pause
  exit /b 1
)
if not exist "node_modules\vite" (
  echo Installing, this only happens the first time...
  call npm install
  if errorlevel 1 (
    echo.
    echo The install failed. Please copy the messages above and send them for help.
    pause
    exit /b 1
  )
)
echo Starting Game Review. Your browser will open at http://localhost:5173
echo Close this window to stop the app.
call npm run dev
pause
