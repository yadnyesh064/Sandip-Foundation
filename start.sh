#!/bin/sh
cd "$(dirname "$0")"
[ -d node_modules ] || npm install --no-audit --no-fund
exec node --no-warnings server.js
