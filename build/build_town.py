"""Builds wobble-town.html: town_template.html with three.js (r160, MIT) inlined so it runs offline.
Usage: python3 -I build_town.py <three.min.js> <out.html> [--test]"""
import sys, os, re
here = os.path.dirname(os.path.abspath(__file__))
three = open(sys.argv[1], encoding='utf-8').read()
three = re.sub(r"^console\.warn\('Scripts \"build/three\.js\".*?\),", "void 0,", three, count=1, flags=re.S)
assert not three.startswith('console.warn') and '</script' not in three
tpl = open(os.path.join(here, 'town_template.html'), encoding='utf-8').read()
hook = ''
if '--test' in sys.argv:
    hook = """window.__wt = { get me() { return me; }, people, bots, cars, solids, seats, NODES, cam, keys, stepSim, startGame, leaveGame, openEditor, closeEditor, toggleMenu, showTab,
            renderer, scene, camera, updateCamera, sendChat, findPrompt, sitDown, standUp, Car, settings, get clockMin() { return clockMin; }, set clockMin(v) { clockMin = v; }, updateDay, query, get myAvatar() { return myAvatar; }, arena, startArena, leaveArena, openLobby, WEAPONS, SLOTS, damage, switchWeapon, vm, interacts, buildArenaNav, traceShot, startReload, tCast, tCastPlayer, tBuy, tToggleBuy, tGive, tMode, TMODES, AGENTS, tBy, tStartRound, tSetPhase, tEndRound, tDoPlant, tDoDefuse, tCheckRound, tSpread, fireShot, tUseMap, TMAP, tWorld, tCellOf, tSiteAt, canSee, smokeBlocks, tLobbyStart, tLobbyClose, tOnlineStart, TacBot, tScoreTable, curWid, kart, KT, startKart, leaveKart, openKartLobby, kartStep, kResetKart, updateKartCamera, Net, MP, netRender, UPD, updCheck, BUILD, cars, bLobbyStart, bLobbyClose, bOnlineStart, bUse, bUlt, kLobbyStart, kLobbyClose, kUseItem,  soc, socOpenLobby, socPlayOnline, socLaunch, socClose, brawl, startBrawl, leaveBrawl, openBrawlLobby, brawlStep, CHAMPS, BSTAGES, bUse, bUlt, bPlayerAim, renderSettings: () => showTab("settings"), ev: (src) => eval(src) };   // ev: tests run code inside the game's scope
"""
server = sys.argv[sys.argv.index('--server') + 1] if '--server' in sys.argv else '/*MP_SERVER*/'
import datetime
build = sys.argv[sys.argv.index('--build') + 1] if '--build' in sys.argv else ('0' if '--test' in sys.argv else datetime.datetime.utcnow().strftime('%Y%m%d%H%M'))
assert build.isdigit()
for m in ['/*THREE*/', '/*TEST_HOOK*/']:
    assert tpl.count(m) == 1, m
out = tpl.replace('/*THREE*/', three).replace('/*TEST_HOOK*/\n', hook).replace("'/*MP_SERVER*/'", repr(server).replace('"', "'")).replace('/*BUILD*/0', build)
open(sys.argv[2], 'w', encoding='utf-8').write(out)
print(f'built -> {sys.argv[2]} ({len(out)//1024} KB) build {build}')
