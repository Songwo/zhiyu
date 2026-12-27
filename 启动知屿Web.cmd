@echo off
setlocal
title Zhiyu Web - Next.js
cd /d "%~dp0" || exit /b 1
if not exist "node_modules\next\package.json" (
  echo Please install all dependencies with npm ci.
  goto :failed
)
if not exist "web-next\.next\BUILD_ID" (
  echo Please build the web app with npm run web:next:build.
  goto :failed
)
set "ZHIYU_HOST=127.0.0.1"
set "NEXT_TELEMETRY_DISABLED=1"
where node.exe >nul 2>nul
if errorlevel 1 goto :electron
node.exe selfhost\server.mjs --next
if errorlevel 1 goto :failed
exit /b 0

:electron
if not exist "node_modules\electron\dist\electron.exe" (
  echo Node.js 22.13 or later is required.
  goto :failed
)
set "ELECTRON_RUN_AS_NODE=1"
"node_modules\electron\dist\electron.exe" selfhost\server.mjs --next
if errorlevel 1 goto :failed
exit /b 0

:failed
pause
exit /b 1
