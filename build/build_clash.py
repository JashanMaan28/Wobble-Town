"""Builds wobble-clash.html from clash_template.html (fully self-contained; no other game file needed).
--test adds window.__wc for automated play-testing (never ship it).
Usage: python3 -I build_clash.py <out.html> [--test]"""
import sys, os
here = os.path.dirname(os.path.abspath(__file__))
tpl = open(os.path.join(here, 'clash_template.html'), encoding='utf-8').read()
hook = ''
if '--test' in sys.argv:
    hook = """window.__wc = {
            get state() { return state; }, get fighters() { return fighters; }, get stage() { return stage; }, get stageId() { return stageId; },
            get projectiles() { return projectiles; }, get cam() { return cam; }, get rule() { return rule; }, get tick() { return tick; },
            get timeLeft() { return timeLeft; }, set timeLeft(v) { timeLeft = v; }, get sudden() { return sudden; },
            settings, startMatch, keys, FIGHTERS, STAGES, Bot, hitFighter, tickGame, togglePause, goMenu, poseOf, drawFighter, dummyFighter, buildMoves, SPECIALS,
            skipCountdown() { countdown = 20; },
        };
        """
if tpl.count('/*TEST_HOOK*/') != 1: raise SystemExit('marker')
out = tpl.replace('/*TEST_HOOK*/\n', hook)
out_path = [a for a in sys.argv[1:] if not a.startswith('--')][-1]
open(out_path, 'w', encoding='utf-8').write(out)
print(f'built -> {out_path} ({len(out)//1024} KB)')
