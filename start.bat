@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22.13 or newer is needed. Install it from https://nodejs.org then run this again. & pause & exit /b 1)
if not exist public\index.html node scripts\build.mjs
start "" http://localhost:8787
node --no-warnings local\server.mjs
pause
