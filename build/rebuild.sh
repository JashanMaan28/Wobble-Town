#!/bin/bash
# Rebuild the template from the pre-brawl base: brawl -> net -> online minigames -> cars, friends -> minigame registry -> newer minigames -> extras (filter, party chat, games menu, admin). Usage: ./rebuild.sh [--test] [--server URL]
set -e
cd "$(dirname "$0")"
cp town_template.before-brawl.html town_template.html
python3 -I patch_town_tac.py >/dev/null
python3 -I patch_town_brawl.py >/dev/null
python3 -I patch_town_net.py >/dev/null
for f in patch_town_mp_*.py; do [ -e "$f" ] && python3 -I "$f" >/dev/null; done
python3 -I patch_town_update.py >/dev/null
python3 -I patch_town_cars.py >/dev/null
python3 -I patch_town_social.py >/dev/null
python3 -I patch_town_games.py >/dev/null
for f in patch_town_game_*.py; do [ -e "$f" ] && python3 -I "$f" >/dev/null; done
python3 -I patch_town_extras.py >/dev/null
for f in patch_town_watch_*.py; do [ -e "$f" ] && python3 -I "$f" >/dev/null; done
python3 -I patch_town_accounts.py >/dev/null
python3 -I patch_town_rooms.py >/dev/null
python3 -I patch_town_tv.py >/dev/null
python3 -I patch_town_perf.py >/dev/null
OUT=../.wt-test.html; [ "$1" != "--test" ] && OUT=../wobble-town.html
THREE_JS=${THREE_JS:-node_modules/three/build/three.min.js}   # npm install (in build/) fetches three.js 0.160
[ -f "$THREE_JS" ] || { echo "three.js not found: run npm install in build/ first"; exit 1; }
python3 -I build_town.py "$THREE_JS" "$OUT" "$@"
