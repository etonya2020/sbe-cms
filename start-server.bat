@echo off
rem Organisation server: runs the system on this computer for the whole office network, and keeps it in step with the cloud.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22.13 or newer is needed. Install it from https://nodejs.org then run this again. & pause & exit /b 1)
if not exist public\index.html node scripts\build.mjs
set HOST=0.0.0.0
set DATA_DIR=%~dp0local-data
start "" http://localhost:8787/local/
node --no-warnings local\server.mjs
pause
