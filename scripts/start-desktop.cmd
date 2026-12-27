@echo off
setlocal
title Zhiyu Desktop
set "ELECTRON_RUN_AS_NODE="
cd /d "%~dp0.." || exit /b 1
if not exist "node_modules\electron\dist\electron.exe" (
  echo Please install dependencies with npm ci and run node node_modules/electron/install.js.
  pause
  exit /b 1
)
if not exist "dist-desktop\index.html" (
  echo Please build the desktop app with npm run desktop:build.
  pause
  exit /b 1
)
start "" "node_modules\electron\dist\electron.exe" .
exit /b %errorlevel%
