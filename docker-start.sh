#!/bin/sh
# AeroPulse 3D — container entrypoint
# Starts the Condense transform (background) + web-command server (foreground).
# The web-command server also serves the built React UI on the SAME port,
# so the whole app is reachable at one URL: http://<host>:3001
set -e

cd /app/packages/condense-transform
if [ -f dist/index.js ]; then
  TRANSFORM_ENTRY=dist/index.js
else
  TRANSFORM_ENTRY=dist/condense-transform/src/index.js
fi
echo "[start] transform -> $TRANSFORM_ENTRY"
node "$TRANSFORM_ENTRY" &

cd /app/packages/web-command
if [ -f dist/web-command/src/index.js ]; then
  WEB_ENTRY=dist/web-command/src/index.js
else
  WEB_ENTRY=dist/index.js
fi
echo "[start] web-command -> $WEB_ENTRY (port ${PORT:-3001})"
exec node "$WEB_ENTRY"
