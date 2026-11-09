"""Wobble Town: a Wobbly Soccer cabinet in the Pixel Arcade, playable online through the multiplayer server."""
import os, json, subprocess, sys
here = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(here, 'town_template.html')
s = open(p, encoding='utf-8').read()
rd = lambda n: open(os.path.join(here, n), encoding='utf-8').read()
def sub(a, b, n=1):
    global s
    c = s.count(a); assert c == n, (c, a[:110]); s = s.replace(a, b)

# the game itself, as a string (closing tags escaped so it can't end our <script>)
src = os.path.join(here, 'soccer_town.html')
subprocess.run([sys.executable, '-I', os.path.join(here, 'soccer_town.py'), os.path.join(here, '..', 'wobbly-soccer.html'), src], check=True, stdout=subprocess.DEVNULL)
lit = json.dumps(open(src, encoding='utf-8').read()).replace('</', '<\\/').replace('<!--', '<\\!--')
js = rd('soccer_js.txt').replace("/*SOCCER_SRC*/''", lit)
sub("// =====================================================================\n//  MAIN LOOP", js + "\n// =====================================================================\n//  MAIN LOOP")

# markup
sub('<div id="toast"></div>', """<div id="socLobby" class="overlay hidden">
    <div class="lobby">
        <h2>WOBBLY <span style="color:#f1c40f">SOCCER</span></h2>
        <p>Wobbly blobs, one ball · hold to charge a jump, lean to aim it · 1v1 or 2v2</p>
        <div class="socBtns"><button class="obtn solid" id="scOnline">Play online</button><button class="obtn" id="scLocal">Play here <small>vs CPU or 2 players on this keyboard</small></button></div>
        <p id="scNote" style="margin-top:12px"></p>
        <div class="edfoot"><button class="obtn" id="scBack">Back <small style="color:var(--sub)">Esc</small></button></div>
    </div>
</div>
<div id="socOverlay" class="hidden"><div id="socBar"><b id="socTitle">Wobbly Soccer</b><button id="socClose">✕ Back to town</button></div><iframe id="socFrame" title="Wobbly Soccer" allow="autoplay"></iframe></div>
<div id="toast"></div>""")
sub("        /* title + loading */", """        /* ---------- Wobbly Soccer cabinet ---------- */
        #socOverlay { position: fixed; inset: 0; z-index: 70; background: #121214; display: flex; flex-direction: column; }
        #socBar { display: flex; align-items: center; justify-content: space-between; padding: 6px 12px; background: #1b1d22; border-bottom: 1px solid rgba(255,255,255,0.08); font-size: 0.85rem; }
        #socBar button { background: rgba(255,255,255,0.1); border-radius: 8px; padding: 6px 12px; font-weight: 700; color: #fff; }
        #socBar button:hover { background: rgba(255,255,255,0.18); }
        #socFrame { flex: 1; width: 100%; border: 0; background: #121214; }
        .socBtns { display: flex; gap: 10px; } .socBtns .obtn small { display: block; font-size: 0.72rem; font-weight: 500; opacity: 0.75; margin-top: 2px; }
        #scOnline.solid { background: #f1c40f; border-color: #f1c40f; color: #111; }
        /* title + loading */""")

# the cabinet: the front cabinet on the right-hand wall becomes Wobbly Soccer
sub("""            for (let i = 0; i < 4; i++) for (const side of [0, 1]) {
                const ax = side ? xs + UW - 4 : xs + 1, cz = -26 - i * 7;""", """            for (let i = 0; i < 4; i++) for (const side of [0, 1]) {
                const ax = side ? xs + UW - 4 : xs + 1, cz = -26 - i * 7;
                if (side === 1 && i === 0) {
                    solid(ax, 0.5, cz - 1.8, ax + 3, 9, cz + 1.8, cmat('#0f3d1f'));
                    deco(ax - 0.05, 4.2, cz - 1.5, ax, 7.4, cz + 1.5, cmat('#000', { emissive: '#2ecc71', ei: 0.9 }));
                    deco(ax - 0.5, 9, cz - 1.9, ax + 3.1, 9.4, cz + 1.9, cmat('#f1c40f', { emissive: '#f1c40f', ei: 0.7 }));
                    deco(ax - 5, 0.5, cz - 1.5, ax, 0.56, cz + 1.5, cmat('#2ecc71', { emissive: '#2ecc71', ei: 0.5, noShadow: true }));
                    addSign(ax - 0.07, 5.8, cz, 2.8, 0.75, signTex('WOBBLY SOCCER', 'PRESS E', '#1e8449'), -Math.PI / 2);
                    addSign(ax - 0.07, 8.2, cz, 3.2, 0.6, signTex('⚽ ONLINE', '', '#0f3d1f', '#f1c40f'), -Math.PI / 2);
                    interacts.push({ pos: new V3(ax - 3.5, 0.5, cz), r: 5.5, h: 6, text: 'Play', obj: 'Wobbly Soccer', act: () => socOpenLobby() });
                    continue;
                }""")

# hooks
sub("function myZone() { return brawl.active ?", "function myZone() { return soc.active ? 'soccer' : brawl.active ?")
sub("({ brawl: 'Wobble Brawl', kart: 'Wobble Kart', arena: 'Laser Arena' }[p.netZone] || p.netZone)", "({ brawl: 'Wobble Brawl', kart: 'Wobble Kart', arena: 'Laser Arena', soccer: 'Wobbly Soccer' }[p.netZone] || p.netZone)")
sub("|| !$('brawlLobby').classList.contains('hidden') || !$('brawlResults').classList.contains('hidden');",
    "|| !$('brawlLobby').classList.contains('hidden') || !$('brawlResults').classList.contains('hidden') || !$('socLobby').classList.contains('hidden') || !$('socOverlay').classList.contains('hidden');")
sub("    if (e.code === 'Escape' && !$('brawlLobby').classList.contains('hidden')) {", "    if (e.code === 'Escape' && !$('socLobby').classList.contains('hidden')) { $('socLobby').classList.add('hidden'); recalcUi(); return; }\n    if (e.code === 'Escape' && !$('brawlLobby').classList.contains('hidden')) {")
# while soccer is on screen, don't spend the GPU drawing the town behind it
sub("    const bp = bloomParams();\n    if (bp) renderBloom(bp[0], bp[1]);\n    else { renderer.setRenderTarget(null); renderer.clear(); renderer.render(scene, camera); }",
    "    const bp = soc.active ? null : bloomParams();\n    if (soc.active) { /* the soccer window covers the town */ }\n    else if (bp) renderBloom(bp[0], bp[1]);\n    else { renderer.setRenderTarget(null); renderer.clear(); renderer.render(scene, camera); }")
sub("['Laser Arena', 'Pixel Arcade → cabinet at the back → <kbd>E</kbd>'],", "['Laser Arena', 'Pixel Arcade → cabinet at the back → <kbd>E</kbd>'], ['Wobbly Soccer', 'Pixel Arcade → green cabinet on the right → <kbd>E</kbd>'],")
sub("['PIXEL ARCADE', 'LASER ARENA', '#7b2ff7']", "['PIXEL ARCADE', 'LASER ARENA · SOCCER', '#7b2ff7']")
open(p, 'w', encoding='utf-8').write(s)
print('patched mp soccer', len(s) // 1024, 'KB')
