import sys
p = sys.argv[1]; s = open(p, encoding='utf-8').read()
n = 0
def rep(a, b, count=1):
    global s, n
    c = s.count(a)
    if c != count: raise SystemExit(f"edit {n+1}: found {c}x:\n{a[:300]}")
    s = s.replace(a, b); n += 1

# ---------- HTML / CSS ----------
rep("""        .tc-btn.p1 { border-color: var(--neon-blue); }""",
"""        .tc-btn.lean { width: 70px; height: 70px; font-size: 1.3rem; }
        .tc-btn.p1 { border-color: var(--neon-blue); }""")
rep("""<p class="subtitle">Hold jump to hop · hold shoot to aim, release to fire · knock them off the roof</p>""",
    """<p class="subtitle">Lean to wobble · hold jump to hop · hold shoot to aim · knock them off the roof</p>""")
rep("""                    <div class="setting" id="length-setting">
                        <label>First to</label>
                        <div class="chips" id="length-chips"></div>
                    </div>""",
"""                    <div class="row2">
                        <div class="setting" id="length-setting"><label>First to</label><div class="chips" id="length-chips"></div></div>
                        <div class="setting" style="flex: none;"><label>Roof size</label><div class="chips" id="roof-chips"></div></div>
                    </div>""")

# ---------- Config ----------
rep("""        const AIM_MIN = -0.55,""",
"""        const LEAN_ANGLE = 0.6, LEAN_PUSH = 0.15;  // wobbling: same lean as the other Wobbly games (a tilt and a slow shuffle)
        const AIM_MIN = -0.55,""")
rep("""        const ARENA_ORDER = ['random', 'tower', 'gap', 'step', 'billboard', 'chimneys'];
        for (const id in ARENAS) for (const p of ARENAS[id].plats) if (p.bottom === undefined) p.bottom = ROOF_BOTTOM;""",
"""        const ARENA_ORDER = ['random', 'tower', 'gap', 'step', 'billboard', 'chimneys'];
        for (const id in ARENAS) for (const p of ARENAS[id].plats) if (p.bottom === undefined) p.bottom = ROOF_BOTTOM;

        // Long rooftops: every layout stretched to twice the width (chimneys and the billboard keep
        // their size, just move with the roof). The camera zooms out to keep both blobs on screen.
        const LONG_W = 2048;
        const ROOF_SIZES = [{ id: 'short', name: 'Short' }, { id: 'long', name: 'Long' }];
        const LONG_ARENAS = {};
        for (const id in ARENAS) {
            const A = ARENAS[id];
            LONG_ARENAS[id] = {
                ...A,
                spawn: A.spawn.map(x => x * 2),
                props: A.props.map(pr => ({ ...pr, x: pr.x * 2 })),
                plats: A.plats.map(pl => {
                    if (!pl.chimney && !pl.sign) return { ...pl, x0: pl.x0 * 2, x1: pl.x1 * 2 };
                    const c = pl.x0 + pl.x1, w = (pl.x1 - pl.x0) * (pl.sign ? 1.5 : 1);
                    return { ...pl, x0: c - w / 2, x1: c + w / 2 };
                })
            };
        }
        let WORLD_W = W;                 // 1024 short, 2048 long
        const roofSet = () => (settings.roof === 'long' ? LONG_ARENAS : ARENAS);
        const fallLine = () => (WORLD_W > W ? 950 : H + 40);   // fall below this and you're out""")
rep("""const DEFAULTS = { mode: 'classic', target: 5, opponent: 'normal', arena: 'random', blaster: 'random',""",
    """const DEFAULTS = { mode: 'classic', target: 5, opponent: 'normal', arena: 'random', blaster: 'random', roof: 'short',""")
rep("""        if (!BLASTER_ORDER.includes(settings.blaster)) settings.blaster = 'random';""",
    """        if (!BLASTER_ORDER.includes(settings.blaster)) settings.blaster = 'random';
        if (settings.roof !== 'short' && settings.roof !== 'long') settings.roof = 'short';""")

# ---------- Players ----------
rep("""                face: n === 1 ? 1 : -1, onGround: false,""",
    """                face: n === 1 ? 1 : -1, onGround: false, lean: 0,""")
rep("""            // Wobble: always swaying on the roof, leaning with the motion in the air
            const target = p.onGround ? SWAY_AMP * Math.sin(tickCount * SWAY_SPEED + p.phase) : Math.max(-0.6, Math.min(0.6, p.vx * 0.05));""",
"""            // Wobble: lean when you're leaning (and shuffle a little on the roof);
            // otherwise sway on the roof and tip with the motion in the air
            let target;
            if (p.lean) {
                target = p.lean * LEAN_ANGLE;
                if (p.onGround && !p.charging) p.vx += p.lean * LEAN_ANGLE * LEAN_PUSH;
            } else {
                target = p.onGround ? SWAY_AMP * Math.sin(tickCount * SWAY_SPEED + p.phase) : Math.max(-0.6, Math.min(0.6, p.vx * 0.05));
            }""")
rep("""            if (p.y - HEAD > H + 40 && state === 'PLAYING') onFall(p);
            else if (p.y - HEAD > H + 40) p.fell = true;""",
"""            if (p.y - HEAD > fallLine() && state === 'PLAYING') onFall(p);
            else if (p.y - HEAD > fallLine()) p.fell = true;""")
rep("""            const bothOff = o.fell || o.y - HEAD > H + 40;""", """            const bothOff = o.fell || o.y - HEAD > fallLine();""")
rep("""                if (!dead && (b.x < -150 || b.x > W + 150 || b.y > H + 100 || b.y < -600)) dead = true;""",
    """                if (!dead && (b.x < -150 || b.x > WORLD_W + 150 || b.y > fallLine() + 100 || b.y < -900)) dead = true;""")
rep("""                if (h.y > H + 200) h.rest = true;""", """                if (h.y > fallLine() + 200) h.rest = true;""")
rep("""                if (h.y > H + 100) continue;""", """                if (h.y > fallLine() + 100) continue;""")

# ---------- CPU: lean into hops, close in when out of range ----------
rep("""            reset() { this.wait = rnd(...this.L.react) + 30; this.want = null; this.jumpT = 0; this.replan = 0; this.offset = 0; }""",
    """            reset() { this.wait = rnd(...this.L.react) + 30; this.want = null; this.jumpT = 0; this.replan = 0; this.offset = 0; this.hopLean = 0; this.far = 0; }""")
rep("""                if (this.jumpT > 0 && --this.jumpT === 0) releaseJump(p);""",
"""                // Lean while charging a hop, so the hop goes where we want
                if (this.jumpT > 0) { p.lean = this.hopLean; if (--this.jumpT === 0) releaseJump(p); }
                else p.lean = 0;""")
rep("""                    const threatened = o.aiming && Math.abs(bestAimFrom(o, p) - worldAim(o)) < 0.25;
                    if (threatened && Math.random() < L.dodge * 4) this.hop(rnd(4, 20));
                    else if (edgeD < 80 && tiltIn && Math.random() < L.care * 0.08) this.hop(rnd(14, 36));
                    else if (tiltIn && Math.random() < L.hopEvery) this.hop(rnd(6, 26));""",
"""                    const threatened = o.aiming && Math.abs(bestAimFrom(o, p) - worldAim(o)) < 0.25;
                    // Out of range (a short blaster on a long roof): hop towards them
                    this.far = this.want && this.want.miss >= 70 ? this.far + 1 : 0;
                    if (this.far > 50 && Math.random() < L.care * 0.2 + 0.03) { this.hop(rnd(25, 50), Math.sign(o.x - p.x) || inward); this.far = 0; }
                    else if (threatened && Math.random() < L.dodge * 4) this.hop(rnd(4, 20), inward);
                    else if (edgeD < 80 && Math.random() < L.care * 0.08) this.hop(rnd(14, 36), inward);
                    else if ((tiltIn || L.care >= 0.7) && Math.random() < L.hopEvery) this.hop(rnd(6, 26), L.care >= 0.7 ? inward : 0);""")
rep("""            hop(frames) { const p = this.p; p.__ai = true; pressJump(p); p.__ai = false; this.jumpT = Math.round(frames); }""",
    """            hop(frames, lean = 0) { const p = this.p; p.__ai = true; pressJump(p); p.__ai = false; this.jumpT = Math.round(frames); this.hopLean = lean; }""")

# ---------- Flow ----------
rep("""            arena = ARENAS[arenaId];
            weaponId =""", """            arena = roofSet()[arenaId];
            weaponId =""")
rep("""            for (const b of bots) b.reset();
            state = 'COUNTDOWN';""", """            for (const b of bots) b.reset();
            state = 'COUNTDOWN';
            updateCamera(true);""")
rep("""            CONFIG.knockMult = m.knock || 1;""", """            CONFIG.knockMult = m.knock || 1;
            WORLD_W = settings.roof === 'long' ? LONG_W : W;""")
rep("""            for (let i = 0; i < 4; i++) emit(150 + i * 240, 60, 40,""",
    """            for (let i = 0; i < 4; i++) { const at = toWorld(150 + i * 240, 60); emit(at.x, at.y, 40,""")
rep("""life: 140, size: 6, gravity: 0.08, drag: 0.985, confetti: true });
        }

        // =====================================================================
        //  SIMULATION""", """life: 140, size: 6, gravity: 0.08, drag: 0.985, confetti: true }); }
        }

        // =====================================================================
        //  SIMULATION""")
rep("""                    for (const p of players) { const t = SWAY_AMP * Math.sin(tickCount * SWAY_SPEED + p.phase); p.av""",
    """                    readLean();
                    for (const p of players) { const t = p.lean ? p.lean * LEAN_ANGLE : SWAY_AMP * Math.sin(tickCount * SWAY_SPEED + p.phase); p.av""")
rep("""                    for (const b of bots) b.think();
                    for (const p of players) updatePlayer(p);""",
"""                    readLean();
                    for (const b of bots) b.think();
                    for (const p of players) updatePlayer(p);""")

# ---------- Keyboard and touch: lean keys ----------
rep("""        //  P1: W jump, S shoot.  P2: ↑ jump, ↓ shoot.  Against the CPU the arrows also drive P1.""",
    """        //  P1: A/D lean, W jump, S shoot.  P2: ←/→ lean, ↑ jump, ↓ shoot.  Against the CPU the arrows also drive P1.""")
rep("""        const keyOwner = (n) => (n === 2 && isCPU()) ? p1 : (n === 1 ? p1 : p2);
        function clearAllInput() {
            for (const p of players) { p.charging = false; p.charge = 0; p.aiming = false; }""",
"""        const keyOwner = (n) => (n === 2 && isCPU()) ? p1 : (n === 1 ? p1 : p2);
        const keys = {};
        const touchLean = { 1: 0, 2: 0 };
        // Lean comes from held keys (and touch), read every frame. Bots set their own lean.
        function readLean() {
            const cpu = isCPU();
            const l1 = (keys.KeyA || (cpu && keys.ArrowLeft) ? 1 : 0), r1 = (keys.KeyD || (cpu && keys.ArrowRight) ? 1 : 0);
            p1.lean = Math.sign(r1 - l1 + touchLean[1]);
            if (!cpu) p2.lean = Math.sign((keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0) + touchLean[2]);
        }
        function clearAllInput() {
            for (const k in keys) keys[k] = false;
            touchLean[1] = touchLean[2] = 0;
            for (const p of players) { p.charging = false; p.charge = 0; p.aiming = false; p.lean = 0; }""")
rep("""            if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter'].includes(e.code)) e.preventDefault();
            if (e.repeat) return;""",
"""            if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter'].includes(e.code)) e.preventDefault();
            keys[e.code] = true;
            if (e.repeat) return;""")
rep("""        window.addEventListener('keyup', (e) => {
            if (JUMP_KEYS[e.code])""", """        window.addEventListener('keyup', (e) => {
            keys[e.code] = false;
            if (JUMP_KEYS[e.code])""")
rep("""            b.className = `tc-btn p${pn}`;""", """            b.className = `tc-btn p${pn}` + (act === 'left' || act === 'right' ? ' lean' : '');""")
rep("""                if (act === 'jump') pressJump(who()); else pressShoot(who());
            };""", """                if (act === 'left' || act === 'right') touchLean[pn] = act === 'left' ? -1 : 1;
                else if (act === 'jump') pressJump(who()); else pressShoot(who());
            };""")
rep("""                if (act === 'jump') releaseJump(who()); else releaseShoot(who());
            };""", """                if (act === 'left' || act === 'right') touchLean[pn] = 0;
                else if (act === 'jump') releaseJump(who()); else releaseShoot(who());
            };""")
rep("""            if (isCPU()) { L.append(makeTouchBtn('JUMP', 1, 'jump')); Rt.append(makeTouchBtn('SHOOT', 1, 'shoot')); }
            else { L.append(makeTouchBtn('JUMP', 1, 'jump'), makeTouchBtn('SHOOT', 1, 'shoot')); Rt.append(makeTouchBtn('SHOOT', 2, 'shoot'), makeTouchBtn('JUMP', 2, 'jump')); }""",
"""            if (isCPU()) { L.append(makeTouchBtn('◀', 1, 'left'), makeTouchBtn('▶', 1, 'right')); Rt.append(makeTouchBtn('JUMP', 1, 'jump'), makeTouchBtn('SHOOT', 1, 'shoot')); }
            else {
                L.append(makeTouchBtn('◀', 1, 'left'), makeTouchBtn('▶', 1, 'right'), makeTouchBtn('JUMP', 1, 'jump'), makeTouchBtn('SHOOT', 1, 'shoot'));
                Rt.append(makeTouchBtn('SHOOT', 2, 'shoot'), makeTouchBtn('JUMP', 2, 'jump'), makeTouchBtn('◀', 2, 'left'), makeTouchBtn('▶', 2, 'right'));
            }""")

# ---------- Rendering: sky in screen space, the world through a zooming camera ----------
rep("""        let renderScale = 1;
        const bgCanvas = document.createElement('canvas');""",
"""        let renderScale = 1;
        const skyCanvas = document.createElement('canvas');     // sky and skyline, drawn in screen space
        const worldCanvas = document.createElement('canvas');   // props and rooftops, drawn through the camera
        let worldScale = 1, WY0 = 120, WY1 = H;                  // the world layer covers y = WY0..WY1

        // ---------- Camera ----------
        // Short roofs: fixed (exactly the screen). Long roofs: follows both blobs and zooms out
        // (down to the whole roof) so you can always see each other.
        const CAM_Y = H * 0.62;
        const cam = { x: W / 2, z: 1 };
        function updateCamera(snap) {
            let tx = W / 2, tz = 1;
            if (WORLD_W > W) {
                const live = players.filter(p => !p.fell);
                if (state === 'MENU' || !live.length) { tz = W / WORLD_W; tx = WORLD_W / 2; }
                else {
                    const xs = live.map(p => p.x), minX = Math.min(...xs), maxX = Math.max(...xs);
                    tz = W / (maxX - minX + 460);
                    const top = Math.min(...live.map(p => p.y - HEAD));
                    if (top < CAM_Y - 60) tz = Math.min(tz, (CAM_Y - 40) / (CAM_Y - top));   // keep high fliers in view
                    tz = Math.max(W / WORLD_W, Math.min(1, tz));
                    const half = W / 2 / tz;
                    tx = Math.max(half, Math.min(WORLD_W - half, (minX + maxX) / 2));
                }
            }
            if (snap) { cam.x = tx; cam.z = tz; }
            else { cam.z += (tz - cam.z) * 0.08; cam.x += (tx - cam.x) * 0.12; }
        }
        const toScreen = (x, y) => ({ x: (x - cam.x) * cam.z + W / 2, y: (y - CAM_Y) * cam.z + CAM_Y });
        const toWorld = (x, y) => ({ x: (x - W / 2) / cam.z + cam.x, y: (y - CAM_Y) / cam.z + CAM_Y });""")
rep("""        function buildBackground() {
            bgCanvas.width = Math.round(W * renderScale);
            bgCanvas.height = Math.round(H * renderScale);
            const g = bgCanvas.getContext('2d');
            g.setTransform(renderScale, 0, 0, renderScale, 0, 0);""",
"""        function buildBackground() {
            skyCanvas.width = Math.round(W * renderScale);
            skyCanvas.height = Math.round(H * renderScale);
            const g = skyCanvas.getContext('2d');
            g.setTransform(renderScale, 0, 0, renderScale, 0, 0);""")
rep("""            // Props behind the roofs
            for (const pr of A.props) drawProp(g, pr, A);
            // Rooftops
            for (const pl of A.plats) {
                if (pl.sign) drawSign(g, pl);
                else if (pl.chimney) drawChimney(g, pl);
                else drawBuilding(g, pl, rnd, S);
            }
        }""",
"""            // World layer: props behind the roofs, then the rooftops
            WY1 = WORLD_W > W ? 1000 : H;
            worldScale = WORLD_W > W ? Math.min(renderScale, 1.5) : renderScale;
            worldCanvas.width = Math.round(WORLD_W * worldScale);
            worldCanvas.height = Math.round((WY1 - WY0) * worldScale);
            const wg = worldCanvas.getContext('2d');
            wg.setTransform(worldScale, 0, 0, worldScale, 0, -WY0 * worldScale);
            for (const pr of A.props) drawProp(wg, pr, A);
            for (const pl of A.plats) {
                if (pl.sign) drawSign(wg, pl);
                else if (pl.chimney) drawChimney(wg, pl);
                else drawBuilding(wg, pl, rnd, S);
            }
        }""")
rep("""            g.fillStyle = body; g.fillRect(pl.x0, pl.top, w, H - pl.top);
            for (let wy = pl.top + 34; wy < H; wy += 30)""",
"""            g.fillStyle = body; g.fillRect(pl.x0, pl.top, w, WY1 - pl.top);
            for (let wy = pl.top + 34; wy < WY1; wy += 30)""")
rep("""            for (const x of [pl.x0 + 30, pl.x1 - 36]) g.fillRect(x, pl.bottom, 6, 420 - pl.bottom);""",
"""            const roof = arena.plats.find(q => !q.sign && !q.chimney && cx >= q.x0 && cx <= q.x1);
            for (const x of [pl.x0 + 30, pl.x1 - 36]) g.fillRect(x, pl.bottom, 6, (roof ? roof.top : 420) - pl.bottom);""")
rep("""                if (p.y + FOOT < 0) {   // off the top: arrow at the edge
                    g.fillStyle = TEAM[p.n]; g.globalAlpha = 0.9;
                    g.beginPath(); g.moveTo(p.x, 6); g.lineTo(p.x - 9, 20); g.lineTo(p.x + 9, 20); g.closePath(); g.fill();
                    g.globalAlpha = 1;
                    continue;
                }
""", "")
rep("""        function easeOutBack(x) {""",
"""        // Arrows at the screen edge for anyone out of view (flown off the top, or off the side of a long roof)
        function drawEdgeArrows() {
            for (const p of players) {
                if (p.fell) continue;
                const s = toScreen(p.x, p.y + FOOT);
                ctx.fillStyle = TEAM[p.n]; ctx.globalAlpha = 0.9;
                ctx.beginPath();
                if (s.y < 0) { const x = Math.max(16, Math.min(W - 16, s.x)); ctx.moveTo(x, 6); ctx.lineTo(x - 9, 20); ctx.lineTo(x + 9, 20); }
                else if (s.x < -10) { const y = Math.max(40, Math.min(H - 20, s.y - 40)); ctx.moveTo(6, y); ctx.lineTo(20, y - 9); ctx.lineTo(20, y + 9); }
                else if (s.x > W + 10) { const y = Math.max(40, Math.min(H - 20, s.y - 40)); ctx.moveTo(W - 6, y); ctx.lineTo(W - 20, y - 9); ctx.lineTo(W - 20, y + 9); }
                ctx.closePath(); ctx.fill();
                ctx.globalAlpha = 1;
            }
        }
        function easeOutBack(x) {""")
rep("""            ctx.drawImage(bgCanvas, 0, 0, W, H);
            if (sudden) { ctx.fillStyle = `rgba(255,40,40,${0.06 + 0.04 * Math.sin(t * 0.006)})`; ctx.fillRect(0, 0, W, H); }
            if (state !== 'MENU') {""",
"""            ctx.drawImage(skyCanvas, 0, 0, W, H);
            if (sudden) { ctx.fillStyle = `rgba(255,40,40,${0.06 + 0.04 * Math.sin(t * 0.006)})`; ctx.fillRect(0, 0, W, H); }
            ctx.save();
            ctx.translate(W / 2, CAM_Y); ctx.scale(cam.z, cam.z); ctx.translate(-cam.x, -CAM_Y);
            ctx.drawImage(worldCanvas, 0, WY0, WORLD_W, WY1 - WY0);
            if (state !== 'MENU') {""")
rep("""                drawMarkers(ctx);
                drawParticles(ctx);
            }
            ctx.restore();""",
"""                drawMarkers(ctx);
                drawParticles(ctx);
            }
            ctx.restore();
            if (state !== 'MENU') drawEdgeArrows();
            ctx.restore();""")

# ---------- Menu ----------
rep("""            buildChips($('opp-chips'), OPPONENTS, it => it.id === settings.opponent, it => { settings.opponent = it.id; });""",
"""            buildChips($('opp-chips'), OPPONENTS, it => it.id === settings.opponent, it => { settings.opponent = it.id; });
            buildChips($('roof-chips'), ROOF_SIZES, it => it.id === settings.roof, it => { settings.roof = it.id; menuBackdrop(); });""")
rep("""                ? 'Hold &amp; release <b>W</b> or <b>↑</b> to hop<br>Hold &amp; release <b>S</b> or <b>↓</b> to shoot'
                : 'Hold &amp; release <b>W</b> to hop<br>Hold &amp; release <b>S</b> to shoot';""",
"""                ? '<b>A</b> <b>D</b> or <b>←</b> <b>→</b> to wobble<br>Hold &amp; release <b>W</b> / <b>↑</b> hop · <b>S</b> / <b>↓</b> shoot'
                : '<b>A</b> <b>D</b> to wobble<br>Hold &amp; release <b>W</b> to hop · <b>S</b> to shoot';""")
rep("""                : 'Hold &amp; release <b>↑</b> to hop<br>Hold &amp; release <b>↓</b> to shoot';""",
    """                : '<b>←</b> <b>→</b> to wobble<br>Hold &amp; release <b>↑</b> to hop · <b>↓</b> to shoot';""")
rep("""                    if (key === 'arena' && settings.arena !== 'random') { arenaId = settings.arena; arena = ARENAS[arenaId]; buildBackground(); }""",
    """                    if (key === 'arena') menuBackdrop();""")
rep("""        $('start-btn').addEventListener('click', startMatch);""",
"""        // The rooftop behind the menu follows the Rooftop and Roof size settings
        function menuBackdrop() {
            if (settings.arena !== 'random') arenaId = settings.arena;
            WORLD_W = settings.roof === 'long' ? LONG_W : W;
            arena = roofSet()[arenaId];
            buildBackground();
            updateCamera(true);
        }

        $('start-btn').addEventListener('click', startMatch);""")
rep("""            CONFIG.gravity = BASE_GRAVITY;
            clearAllInput();
            pauseScreen.classList.add('hidden');""", """            CONFIG.gravity = BASE_GRAVITY;
            clearAllInput();
            menuBackdrop();
            pauseScreen.classList.add('hidden');""")
rep("""            if (steps === 8) acc = 0;
            render(now);""", """            if (steps === 8) acc = 0;
            if (state !== 'PAUSED') updateCamera(state === 'MENU');
            render(now);""")
rep("""        fit();
        buildBackground();
        refreshMenu();""", """        fit();
        menuBackdrop();
        refreshMenu();""")
open(p, 'w', encoding='utf-8').write(s)
print(f'{n} edits applied')
