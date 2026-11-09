#!/bin/bash
# Build a release and put it on the server so every copy of the game updates itself.
# Usage: ./publish.sh "what changed"        (then deploy: see the last lines)
set -e
cd "$(dirname "$0")"
SERVER=wss://wobble-town-server.beaurossyan7.workers.dev
BUILD=$(date -u +%Y%m%d%H%M)
./rebuild.sh --server "$SERVER" --build "$BUILD"
PUB=../server/public; mkdir -p "$PUB"
cp ../wobble-town.html "$PUB/wobble-town.html"
python3 -c "import json,sys; json.dump({'build': int(sys.argv[1]), 'notes': sys.argv[2], 'date': sys.argv[3]}, open(sys.argv[4], 'w'))" "$BUILD" "${1:-}" "$(date -u +%FT%TZ)" "$PUB/version.json"
echo "published build $BUILD to $PUB"
# deploy (needs wrangler + a Cloudflare login/token):  cd server && npx wrangler deploy
