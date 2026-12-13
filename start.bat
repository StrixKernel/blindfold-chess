@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PORT=8765

where python >nul 2>nul
if %errorlevel%==0 (
  start "" http://127.0.0.1:%PORT%
  python server.py %PORT%
  goto :eof
)

if exist "C:\Users\пк\AppData\Local\Programs\Strata\node\node.exe" (
  start "" http://127.0.0.1:%PORT%
  "C:\Users\пк\AppData\Local\Programs\Strata\node\node.exe" server.mjs %PORT%
  goto :eof
)

where node >nul 2>nul
if %errorlevel%==0 (
  start "" http://127.0.0.1:%PORT%
  node server.mjs %PORT%
  goto :eof
)

echo Не найден ни Python, ни Node.js для запуска локального сервера.
pause
