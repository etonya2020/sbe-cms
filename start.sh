#!/bin/sh
cd "$(dirname "$0")"
command -v node >/dev/null 2>&1 || { echo "Node.js 22.13 or newer is needed. Install it from https://nodejs.org"; exit 1; }
[ -f public/index.html ] || node scripts/build.mjs
(sleep 1; (command -v xdg-open >/dev/null && xdg-open http://localhost:8787) || (command -v open >/dev/null && open http://localhost:8787)) >/dev/null 2>&1 &
exec node --no-warnings local/server.mjs
