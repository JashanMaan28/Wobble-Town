"""Wobbly Rooftops: non-flat maps (slopes, a dome, zigzags, a moving crane beam), power-up crates,
callouts, edge teetering, knock-off camera, speed lines, storm weather and music.
Core mechanics (hop, sweep-aim, knockback, recoil, fall off to lose) are unchanged."""
import sys
p = sys.argv[1]; s = open(p, encoding='utf-8').read()
n = 0
def rep(a, b, count=1):
    global s, n
    c = s.count(a)
    if c != count: raise SystemExit(f"edit {n+1}: found {c}x:\n{a[:400]}")
    s = s.replace(a, b); n += 1

# =====================================================================
#  HTML: crate + music options, music button
# =====================================================================
rep("""        #pause-btn { right: 18px; }
        #mute-btn { right: 66px; }""", """        #pause-btn { right: 18px; }
        #mute-btn { right: 66px; }
        #music-btn { right: 114px; }
        #music-btn.off { opacity: 0.45; }""")
rep("""                        <div>
                            <span class="mini-label">Blaster</span>
                            <div class="picker" data-target="blaster"><button class="arrow" data-dir="-1">◀</button><span class="pick-label"></span><button class="arrow" data-dir="1">▶</button></div>
                        </div>
                    </div>""", """                        <div>
                            <span class="mini-label">Blaster</span>
                            <div class="picker" data-target="blaster"><button class="arrow" data-dir="-1">◀</button><span class="pick-label"></span><button class="arrow" data-dir="1">▶</button></div>
                        </div>
                    </div>
                    <div class="row2">
                        <div class="setting"><label>Power-up crates</label><div class="chips" id="crate-chips"></div></div>
                        <div class="setting"><label>Music</label><div class="chips" id="music-chips"></div></div>
                    </div>""")
rep("""        <button id="mute-btn" class="icon-btn" title="Mute (M)">🔊</button>""",
    """        <button id="music-btn" class="icon-btn" title="Music (N)">♪</button>
        <button id="mute-btn" class="icon-btn" title="Mute (M)">🔊</button>""")
rep("""<p class="hint">Enter: start · P / Esc: pause · M: mute · firing pushes you back, so watch the edge</p>""",
    """<p class="hint">Enter: start · P / Esc: pause · M: mute · N: music · grab crates for power-ups · slopes are slippery!</p>""")

# =====================================================================
#  ROOFTOPS: surfaces (sloped / curved) and moving platforms
# =====================================================================
rep("""        // Rooftops. Every platform is a rectangle: roofs run down off the bottom of the screen,
        // `block`s sit on a roof (cover that stops shots), `oneWay` ledges can be jumped through from below.
        const ROOF_BOTTOM = H + 400;""",
"""        // Rooftops. A platform is a rectangle (x0..x1, top..bottom) or a shaped roof: `pts` is its top
        // surface as a line through [x, y] points (slopes, domes, zigzags). Roofs run down off the bottom
        // of the screen, chimneys sit on a roof (cover that stops shots), `oneWay` ledges can be jumped
        // through from below, and `move` platforms swing back and forth (you ride along).
        const ROOF_BOTTOM = H + 400;
        // A dome between two flat ledges: [ledge start, dome start, dome end, ledge end], base height, dome height
        function domePts(x0, d0, d1, x1, base, h) {
            const pts = [[x0, base], [d0, base]], c = (d0 + d1) / 2, r = (d1 - d0) / 2;
            for (let x = d0 + 8; x < d1; x += 8) pts.push([x, base - h * Math.sqrt(Math.max(0, 1 - ((x - c) / r) ** 2))]);
            pts.push([d1, base], [x1, base]);
            return pts;
        }
        // Peaks and valleys: valley height, peak height, tooth width
        function zigzagPts(x0, x1, valley, peak, tooth) {
            const pts = [];
            for (let x = x0, i = 0; x <= x1 + 0.1; x += tooth / 2, i++) pts.push([Math.min(x, x1), i % 2 ? peak : valley]);
            return pts;
        }""")
rep("""            chimneys:  { name: 'Chimneys',    sky: 'night2', spawn: [250, 774],
                         plats: [{ x0: 140, x1: 884, top: 410 }, { x0: 352, x1: 394, top: 352, bottom: 410, chimney: true }, { x0: 630, x1: 672, top: 352, bottom: 410, chimney: true }],
                         props: [{ t: 'antenna', x: 512 }] }
        };
        const ARENA_ORDER = ['random', 'tower', 'gap', 'step', 'billboard', 'chimneys'];
        for (const id in ARENAS) for (const p of ARENAS[id].plats) if (p.bottom === undefined) p.bottom = ROOF_BOTTOM;""",
"""            chimneys:  { name: 'Chimneys',    sky: 'night2', spawn: [250, 774],
                         plats: [{ x0: 140, x1: 884, top: 410 }, { x0: 352, x1: 394, top: 352, bottom: 410, chimney: true }, { x0: 630, x1: 672, top: 352, bottom: 410, chimney: true }],
                         props: [{ t: 'antenna', x: 512 }] },
            // ---- shaped roofs ----
            shingles:  { name: 'Shingles',    sky: 'dusk',   spawn: [280, 744], style: 'shingle',
                         plats: [{ pts: [[100, 448], [236, 368], [324, 368], [460, 448]] }, { pts: [[564, 448], [700, 368], [788, 368], [924, 448]] }],
                         props: [{ t: 'antenna', x: 250 }, { t: 'vent', x: 770 }] },
            observatory: { name: 'Observatory', sky: 'night', spawn: [212, 812], style: 'dome',
                         plats: [{ pts: domePts(132, 300, 724, 892, 432, 124) }],
                         props: [{ t: 'antenna', x: 160 }, { t: 'vent', x: 860 }] },
            zigzag:    { name: 'Zigzag',      sky: 'day',    spawn: [276, 744], style: 'zigzag',
                         plats: [{ pts: zigzagPts(120, 900, 428, 376, 156) }],
                         props: [] },
            crane:     { name: 'Crane Yard',  sky: 'storm',  spawn: [210, 814], noScatter: true,
                         plats: [{ x0: 60, x1: 372, top: 420 }, { x0: 652, x1: 964, top: 420 },
                                 { x0: 442, x1: 582, top: 300, bottom: 314, beam: true, move: { ax: 196, period: 440 } }],
                         props: [{ t: 'crane', x: 900 }, { t: 'ac', x: 300 }] }
        };
        const ARENA_ORDER = ['random', 'tower', 'gap', 'step', 'billboard', 'chimneys', 'shingles', 'observatory', 'zigzag', 'crane'];
        for (const id in ARENAS) for (const p of ARENAS[id].plats) {
            if (p.pts) { p.x0 = p.pts[0][0]; p.x1 = p.pts[p.pts.length - 1][0]; p.top = Math.min(...p.pts.map(q => q[1])); }
            if (p.bottom === undefined) p.bottom = ROOF_BOTTOM;
        }""")
rep("""                plats: A.plats.map(pl => {
                    if (!pl.chimney && !pl.sign) return { ...pl, x0: pl.x0 * 2, x1: pl.x1 * 2 };
                    const c = pl.x0 + pl.x1, w = (pl.x1 - pl.x0) * (pl.sign ? 1.5 : 1);
                    return { ...pl, x0: c - w / 2, x1: c + w / 2 };
                })""",
"""                plats: A.plats.map(pl => {
                    if (pl.pts) return { ...pl, pts: pl.pts.map(([x, y]) => [x * 2, y]), x0: pl.x0 * 2, x1: pl.x1 * 2 };
                    if (pl.move) {
                        const c = pl.x0 + pl.x1, w = (pl.x1 - pl.x0) * 1.3;
                        return { ...pl, x0: c - w / 2, x1: c + w / 2, move: { ...pl.move, ax: pl.move.ax * 2.2, period: pl.move.period * 1.6 } };
                    }
                    if (!pl.chimney && !pl.sign) return { ...pl, x0: pl.x0 * 2, x1: pl.x1 * 2 };
                    const c = pl.x0 + pl.x1, w = (pl.x1 - pl.x0) * (pl.sign ? 1.5 : 1);
                    return { ...pl, x0: c - w / 2, x1: c + w / 2 };
                })""")

# ---------- Power-ups + settings ----------
rep("""        const STORAGE_KEY = 'wobblyRooftops.settings.v1';""",
"""        // Power-up crates: parachute in, grab them by touching them, or shoot them off the roof
        const POWERS = {
            shield: { name: 'SHIELD',    color: '#7df9ff', icon: '🛡️', desc: 'Blocks one hit' },
            mega:   { name: 'MEGA SHOT', color: '#ff6b6b', icon: '💥', desc: 'Next 3 shots knock twice as hard' },
            triple: { name: 'TRIPLE',    color: '#c3ff7a', icon: '✳️', desc: 'Next 3 shots fire three ways' },
            anchor: { name: 'ANCHOR',    color: '#a29bfe', icon: '⚓', desc: 'Half the knockback for 8 seconds' }
        };
        const POWER_IDS = Object.keys(POWERS);
        const ON_OFF = [{ id: true, name: 'On' }, { id: false, name: 'Off' }];
        const STORAGE_KEY = 'wobblyRooftops.settings.v1';""")
rep("""arena: 'random', blaster: 'random', roof: 'short',""", """arena: 'random', blaster: 'random', roof: 'short', crates: true, music: true,""")
rep("""        settings.muted = !!settings.muted;
        function saveSettings()""", """        settings.muted = !!settings.muted;
        settings.crates = settings.crates !== false;
        settings.music = settings.music !== false;
        function saveSettings()""")

# ---------- Sounds ----------
rep("""            round()   { [523, 659, 784].forEach((f, i) => this.tone(f, 0.2, 'square', 0.06, null, i * 0.08)); },""",
"""            round()   { [523, 659, 784].forEach((f, i) => this.tone(f, 0.2, 'square', 0.06, null, i * 0.08)); },
            power()   { [660, 880, 1320].forEach((f, i) => this.tone(f, 0.12, 'triangle', 0.08, null, i * 0.06)); },
            shield()  { this.noise(0.25, 0.2, 3500, 1.5); this.tone(1400, 0.2, 'sine', 0.08, 500); },
            chute()   { this.noise(0.4, 0.06, 900, 0.5); },
            uhoh()    { this.tone(520, 0.1, 'triangle', 0.05); this.tone(390, 0.16, 'triangle', 0.05, null, 0.11); },
            close()   { this.tone(392, 0.1, 'square', 0.05); this.tone(784, 0.18, 'square', 0.05, null, 0.08); },
            thunder() { this.noise(1.6, 0.3, 160, 0.4, 0.25); this.noise(0.5, 0.15, 600, 0.6, 0.25); },""")
rep("""        // =====================================================================
        //  PLAYERS
        // =====================================================================""",
"""        // =====================================================================
        //  MUSIC: a little synth loop. Faster with snare and arpeggio at match point and sudden death.
        // =====================================================================
        let musicIntense = false;
        const Music = {
            timer: 0, next: 0, step: 0,
            start() {
                if (this.timer || !settings.music) return;
                Sound.init();
                if (!Sound.ac) return;
                this.next = Sound.ac.currentTime + 0.1;
                this.step = 0;
                this.timer = setInterval(() => this.pump(), 40);
            },
            stop() { clearInterval(this.timer); this.timer = 0; },
            pump() {
                if (!Sound.ac) return;
                const intense = musicIntense || sudden;
                const spb = 60 / (intense ? 140 : 116) / 4;
                if (this.next < Sound.ac.currentTime) this.next = Sound.ac.currentTime + 0.02;
                while (this.next < Sound.ac.currentTime + 0.12) {
                    this.note(this.step, this.next - Sound.ac.currentTime, intense);
                    this.step = (this.step + 1) % 64;
                    this.next += spb;
                }
            },
            note(st, d, intense) {
                if (settings.muted || !settings.music) return;
                const i = st & 15, r = [110, 87.31, 130.81, 98][(st >> 4) & 3];   // A, F, C, G
                if (i % 4 === 0) Sound.tone(150, 0.12, 'sine', 0.1, 45, d);
                if (i % 4 === 2) Sound.noise(0.03, 0.02, 7000, 1, d);
                if (intense && (i === 4 || i === 12)) Sound.noise(0.1, 0.05, 1800, 0.8, d);
                if ([0, 3, 6, 8, 11, 14].includes(i)) Sound.tone(r, 0.16, 'triangle', 0.06, null, d);
                if (intense && i % 2 === 1) Sound.tone(r * [2, 3, 4, 3][(i >> 1) & 3], 0.08, 'triangle', 0.025, null, d);
            }
        };

        // =====================================================================
        //  PLAYERS
        // =====================================================================""")
rep("""                hatOn: true, fell: false, isBot: false, lastHit: 0, squash: 0
            };""", """                hatOn: true, fell: false, isBot: false, lastHit: -9999, lastHitDist: 0, squash: 0,
                ground: null, wasGround: false, voidFrames: 0, teeter: 0,
                shield: false, mega: 0, triple: 0, anchor: 0, megaNow: false, tripleNow: false
            };""")

# ---------- State ----------
rep("""        const hats = [];     // hats knocked off this round""",
"""        const hats = [];     // hats knocked off this round
        const popTexts = []; // floating callouts (HEADSHOT!, CLOSE CALL!, power-up names)
        let crate = null, crateTimer = 0;
        let platClock = 0, streak = 0, lastWinner = 0, koFocus = null, matchPointNow = false;
        let lightning = { timer: 300, bolt: null };""")

# ---------- Collisions ----------
rep("""        // =====================================================================
        //  ROOF COLLISIONS
        // =====================================================================
        // Move one axis at a time against the platform rectangles. A blob is a box from its head
        // (y - HEAD) to its feet (y + FOOT), HALF_W wide.
        function moveAndCollide(p) {
            const plats = arena.plats;
            p.x += p.vx;
            for (const pl of plats) {
                if (pl.oneWay) continue;
                if (p.x + HALF_W <= pl.x0 || p.x - HALF_W >= pl.x1) continue;
                if (p.y + FOOT <= pl.top + 0.5 || p.y - HEAD >= pl.bottom) continue;
                if (p.vx > 0 || (p.vx === 0 && p.x < (pl.x0 + pl.x1) / 2)) p.x = pl.x0 - HALF_W;
                else p.x = pl.x1 + HALF_W;
                p.vx = -p.vx * 0.2;
            }
            const prevBottom = p.y + FOOT, prevTop = p.y - HEAD;
            p.y += p.vy;
            p.onGround = false;
            for (const pl of plats) {
                if (p.x + HALF_W <= pl.x0 || p.x - HALF_W >= pl.x1) continue;
                if (p.vy >= 0 && prevBottom <= pl.top + 0.5 && p.y + FOOT >= pl.top) {
                    const impact = p.vy;
                    p.y = pl.top - FOOT;
                    p.vy = impact > 3 ? -impact * 0.15 : 0;
                    p.vx *= FRICTION;
                    p.onGround = true;
                    if (impact > 6) onLand(p, impact);
                } else if (!pl.oneWay && p.vy < 0 && prevTop >= pl.bottom - 0.5 && p.y - HEAD <= pl.bottom) {
                    p.y = pl.bottom + HEAD;
                    p.vy = 0;
                }
            }
        }
        // The roof a blob is standing on (or the one under it)
        function supportOf(p) {
            let best = null;
            for (const pl of arena.plats) {
                if (p.x < pl.x0 - HALF_W || p.x > pl.x1 + HALF_W || pl.top < p.y) continue;
                if (!best || pl.top < best.top) best = pl;
            }
            return best;
        }
        function solidAt(x, y) {
            for (const pl of arena.plats) if (!pl.oneWay && x >= pl.x0 && x <= pl.x1 && y >= pl.top && y <= pl.bottom) return pl;
            return null;
        }""",
"""        // =====================================================================
        //  ROOF COLLISIONS
        //  A blob is a box from its head (y - HEAD) to its feet (y + FOOT), HALF_W wide. Flat roofs work
        //  as before. On shaped roofs the feet follow the surface: gentle slopes are walked up (and slid
        //  down: they're slippery), anything steeper than STEP_UP per move is a wall.
        // =====================================================================
        const STEP_UP = 16, SLOPE_FRICTION = 0.93, SLIDE = 0.6;
        const plX0 = (pl) => pl.x0 + (pl.ox || 0), plX1 = (pl) => pl.x1 + (pl.ox || 0);
        // Height of a platform's top at world x (x is clamped to the platform)
        function topAt(pl, x) {
            const oy = pl.oy || 0;
            if (!pl.pts) return pl.top + oy;
            const pts = pl.pts, lx = Math.max(pts[0][0], Math.min(pts[pts.length - 1][0], x - (pl.ox || 0)));
            for (let i = 1; i < pts.length; i++) {
                if (lx <= pts[i][0]) {
                    const a = pts[i - 1], b = pts[i];
                    return (b[0] === a[0] ? b[1] : a[1] + (b[1] - a[1]) * (lx - a[0]) / (b[0] - a[0])) + oy;
                }
            }
            return pts[pts.length - 1][1] + oy;
        }
        // Rise over run of the surface at x (positive = going down to the right)
        function slopeAt(pl, x) {
            if (!pl.pts) return 0;
            const pts = pl.pts, lx = x - (pl.ox || 0);
            for (let i = 1; i < pts.length; i++) if (lx <= pts[i][0]) { const a = pts[i - 1], b = pts[i]; return b[0] === a[0] ? 0 : (b[1] - a[1]) / (b[0] - a[0]); }
            return 0;
        }
        // Moving platforms: swing on a sine; anyone standing on one is carried along
        function updatePlatforms() {
            platClock++;
            for (const pl of arena.plats) {
                if (!pl.move) continue;
                const ph = platClock / pl.move.period * Math.PI * 2;
                const nx = (pl.move.ax || 0) * Math.sin(ph), ny = (pl.move.ay || 0) * Math.sin(ph);
                pl.mvx = nx - (pl.ox || 0); pl.mvy = ny - (pl.oy || 0);
                pl.ox = nx; pl.oy = ny;
            }
        }
        function resetPlatforms() { platClock = 0; for (const pl of arena.plats) { pl.ox = 0; pl.oy = 0; pl.mvx = 0; pl.mvy = 0; } }
        function moveAndCollide(p) {
            const plats = arena.plats;
            p.wasGround = p.onGround;
            if (p.onGround && p.ground && p.ground.move) { p.x += p.ground.mvx; p.y += p.ground.mvy; }
            p.x += p.vx;
            for (const pl of plats) {
                if (pl.oneWay) continue;
                const X0 = plX0(pl), X1 = plX1(pl);
                if (p.x + HALF_W <= X0 || p.x - HALF_W >= X1) continue;
                if (p.y - HEAD >= pl.bottom + (pl.oy || 0)) continue;
                const feet = p.y + FOOT;
                if (pl.pts) {
                    const ty = topAt(pl, p.x);
                    if (feet <= ty + 0.5) continue;
                    if (feet - ty <= STEP_UP) { p.y = ty - FOOT; continue; }   // walk up the slope
                    p.x -= p.vx;                                               // too steep: a wall
                } else {
                    if (feet <= topAt(pl, p.x) + 0.5) continue;
                    p.x = (p.vx > 0 || (p.vx === 0 && p.x < (X0 + X1) / 2)) ? X0 - HALF_W : X1 + HALF_W;
                }
                p.vx = -p.vx * 0.2;
            }
            const prevBottom = p.y + FOOT, prevTop = p.y - HEAD;
            p.y += p.vy;
            p.onGround = false;
            p.ground = null;
            for (const pl of plats) {
                const X0 = plX0(pl), X1 = plX1(pl);
                if (p.x + HALF_W <= X0 || p.x - HALF_W >= X1) continue;
                const ty = topAt(pl, p.x), feet = p.y + FOOT;
                const tol = (pl.pts ? STEP_UP : 0.5) + Math.abs(pl.mvy || 0);
                // Stay stuck to a roof you're walking or sliding down (instead of hopping off every bump)
                const snap = p.wasGround && p.vy >= 0 && feet < ty && ty - feet < 10;
                if ((p.vy >= (pl.mvy || 0) - 0.01 && prevBottom <= ty + tol && feet >= ty) || snap) {
                    const impact = p.vy - (pl.mvy || 0);
                    p.y = ty - FOOT;
                    p.vy = impact > 3 && !snap ? -impact * 0.15 : 0;
                    const slope = slopeAt(pl, p.x);
                    if (slope) { p.vx *= SLOPE_FRICTION; p.vx += CONFIG.gravity * slope * SLIDE; }
                    else p.vx *= FRICTION;
                    p.onGround = true;
                    p.ground = pl;
                    if (impact > 6) onLand(p, impact);
                } else if (!pl.oneWay && !pl.pts && p.vy < 0 && prevTop >= pl.bottom + (pl.oy || 0) - 0.5 && p.y - HEAD <= pl.bottom + (pl.oy || 0)) {
                    p.y = pl.bottom + (pl.oy || 0) + HEAD;
                    p.vy = 0;
                }
            }
        }
        // The roof a blob is standing on (or the one under it)
        function supportOf(p) {
            let best = null, bestY = Infinity;
            for (const pl of arena.plats) {
                if (p.x < plX0(pl) - HALF_W || p.x > plX1(pl) + HALF_W) continue;
                const ty = topAt(pl, p.x);
                if (ty < p.y) continue;
                if (ty < bestY) { bestY = ty; best = pl; }
            }
            return best;
        }
        function groundUnder(x) {
            for (const pl of arena.plats) if (!pl.oneWay && x >= plX0(pl) && x <= plX1(pl)) return pl;
            return null;
        }
        function solidAt(x, y) {
            for (const pl of arena.plats) {
                if (pl.oneWay || x < plX0(pl) || x > plX1(pl)) continue;
                if (y >= topAt(pl, x) && y <= pl.bottom + (pl.oy || 0)) return pl;
            }
            return null;
        }""")

# ---------- Player update: teeter, close calls, speed lines, anchor timer ----------
rep("""        function updatePlayer(p) {
            if (p.fell) return;
            p.vy += CONFIG.gravity;
            p.vx *= CONFIG.airResistance;
            p.vy *= CONFIG.airResistance;
            moveAndCollide(p);
""", """        function updatePlayer(p) {
            if (p.fell) return;
            p.vy += CONFIG.gravity;
            p.vx *= CONFIG.airResistance;
            p.vy *= CONFIG.airResistance;
            moveAndCollide(p);
            if (p.anchor > 0) p.anchor--;

            // Over the void after a hit, then back on a roof: CLOSE CALL!
            if (!p.onGround && !groundUnder(p.x)) p.voidFrames++;
            else if (p.onGround) {
                if (p.voidFrames >= 10 && tickCount - p.lastHit < 150 && state === 'PLAYING') { popText(p.x, p.y - 70, 'CLOSE CALL!', '#f1c40f', 26); Sound.close(); }
                p.voidFrames = 0;
            }
            // Teetering on the very edge of a drop
            const wasTeeter = p.teeter;
            p.teeter = 0;
            if (p.onGround && p.ground && !p.ground.pts) {
                const out = p.x < plX0(p.ground) + 6 ? -1 : p.x > plX1(p.ground) - 6 ? 1 : 0;
                if (out && !groundUnder(p.x + out * 40)) p.teeter = out;
            } else if (p.onGround && p.ground) {
                const out = p.x < plX0(p.ground) + 10 ? -1 : p.x > plX1(p.ground) - 10 ? 1 : 0;
                if (out && !groundUnder(p.x + out * 40)) p.teeter = out;
            }
            if (p.teeter && !wasTeeter && state === 'PLAYING') Sound.uhoh();
            // Speed lines when flying fast
            const sp = Math.hypot(p.vx, p.vy);
            if (!p.onGround && sp > 9 && tickCount % 2 === 0) {
                if (particles.length > 700) particles.shift();
                particles.push({ x: p.x + (Math.random() - 0.5) * 30, y: p.y + (Math.random() - 0.5) * 50, vx: 0, vy: 0, life: 9, max: 9, size: 2, color: 'rgba(255,255,255,0.8)', g: 0, drag: 1, streak: true, sx: p.vx, sy: p.vy, rot: 0, vr: 0 });
            }
""")
rep("""            if (p.burstLeft > 0 && --p.burstTimer <= 0) { fireShot(p); p.burstLeft--; p.burstTimer = weapon.burstGap; }""",
    """            if (p.burstLeft > 0 && --p.burstTimer <= 0) { fireShot(p); p.burstLeft--; p.burstTimer = weapon.burstGap; }
            if (crate && !p.fell && Math.abs(p.x - crate.x) < HALF_W + 14 && crate.y > p.y - HEAD - 14 && crate.y < p.y + FOOT + 14) givePower(p, crate.type);""")

# ---------- Shooting with powers ----------
rep("""            p.cooldown = weapon.cooldown;
            if (weapon.burst) { p.burstLeft = weapon.burst - 1; p.burstTimer = weapon.burstGap; p.burstAim = worldAim(p); }
            fireShot(p);""", """            p.cooldown = weapon.cooldown;
            p.megaNow = p.mega > 0; if (p.megaNow) p.mega--;
            p.tripleNow = p.triple > 0; if (p.tripleNow) p.triple--;
            if (weapon.burst) { p.burstLeft = weapon.burst - 1; p.burstTimer = weapon.burstGap; p.burstAim = worldAim(p); }
            fireShot(p);""")
rep("""            for (let i = 0; i < w.shots; i++) {
                const a = base + (w.shots > 1 ? (i / (w.shots - 1) - 0.5) * w.spread : 0) + (Math.random() - 0.5) * (w.shots > 1 ? 0.05 : w.spread);
                const dx = p.face * Math.cos(a), dy = -Math.sin(a);
                bullets.push({ x: m.x, y: m.y, vx: dx * w.speed * (w.shots > 1 ? 0.85 + Math.random() * 0.3 : 1), vy: dy * w.speed, owner: p, age: 0, life: Math.round(w.life * rangeMult()), bounces: w.bounces || 0, w });
            }""", """            for (const extra of p.tripleNow ? [0, -0.17, 0.17] : [0]) {
                for (let i = 0; i < w.shots; i++) {
                    const a = base + extra + (w.shots > 1 ? (i / (w.shots - 1) - 0.5) * w.spread : 0) + (Math.random() - 0.5) * (w.shots > 1 ? 0.05 : w.spread);
                    const dx = p.face * Math.cos(a), dy = -Math.sin(a);
                    bullets.push({ x: m.x, y: m.y, vx: dx * w.speed * (w.shots > 1 ? 0.85 + Math.random() * 0.3 : 1), vy: dy * w.speed, owner: p, age: 0, life: Math.round(w.life * rangeMult()), bounces: w.bounces || 0, w, mega: p.megaNow, dist: 0 });
                }
            }""")
rep("""        function knock(q, dx, dy, k, hx, hy) {
            k *= CONFIG.knockMult * (sudden ? 1.6 : 1);""", """        function knock(q, dx, dy, k, hx, hy, dist = 0) {
            // Shield: the hit pops the bubble instead
            if (q.shield) {
                q.shield = false;
                Sound.shield();
                emit(q.x, q.y, 24, { color: ['#7df9ff', '#ffffff'], speed: 5, life: 22, size: 3, gravity: 0.05, drag: 0.92 });
                popText(q.x, q.y - 70, 'BLOCKED!', '#7df9ff', 22);
                return;
            }
            k *= CONFIG.knockMult * (sudden ? 1.6 : 1) * (q.anchor > 0 ? 0.5 : 1);
            q.lastHitDist = dist;""")
rep("""            if (hy < q.y - R * 0.45) popHat(q, dx);
        }""", """            if (hy < q.y - R * 0.45 && q.hatOn && hatOf(q) !== Cosmetics.resolve('hat', undefined)) { popHat(q, dx); popText(q.x, q.y - 80, 'HEADSHOT!', '#f1c40f', 24); }
            if (dist > 450) popText(q.x, q.y - 104, 'LONG SHOT!', '#7df9ff', 20);
        }""")
rep("""                if (d < bl.radius * 0.5) popHat(q, nx);
            }
        }""", """                if (d < bl.radius * 0.5) popHat(q, nx);
            }
            if (crate) {
                const dx = crate.x - b.x, dy = crate.y - b.y, d = Math.hypot(dx, dy);
                if (d < bl.radius) { crate.vx += (dx / (d || 1)) * 7; crate.vy -= 6; crate.chute = false; crate.landed = false; }
            }
        }""")
rep("""                b.x += b.vx; b.y += b.vy; b.age++; b.life--;""", """                b.x += b.vx; b.y += b.vy; b.age++; b.life--; b.dist += Math.hypot(b.vx, b.vy);
                if (b.mega && tickCount % 2 === 0) emit(b.x, b.y, 1, { color: ['#ff6b6b', '#ffd166'], speed: 0.5, life: 12, size: 3, gravity: 0 });""")
rep("""                    else { const sp = Math.hypot(b.vx, b.vy) || 1; knock(q, b.vx / sp, b.vy / sp, b.w.knock, b.x, b.y); }
                    dead = true;
                    break;
                }""", """                    else { const sp = Math.hypot(b.vx, b.vy) || 1; knock(q, b.vx / sp, b.vy / sp, b.w.knock * (b.mega ? 1.9 : 1), b.x, b.y, b.dist); }
                    dead = true;
                    break;
                }
                // Shoot the crate: push it around (or right off the roof)
                if (!dead && crate && Math.abs(b.x - crate.x) < 16 + b.w.size && Math.abs(b.y - crate.y) < 16 + b.w.size) {
                    if (b.w.blast) explode(b);
                    else {
                        const sp = Math.hypot(b.vx, b.vy) || 1;
                        crate.vx += b.vx / sp * b.w.knock * 0.6; crate.vy -= 2.5; crate.chute = false; crate.landed = false;
                        emit(b.x, b.y, 6, { color: ['#c8a165', '#ffffff'], speed: 3, life: 12, size: 2.5, gravity: 0.15 });
                        Sound.land(4);
                    }
                    dead = true;
                }""")
rep("""                        if (b.bounces > 0) {
                            b.bounces--;
                            if (py < pl.top) { b.y = pl.top - 1; b.vy = -Math.abs(b.vy) * 0.65; b.vx *= 0.8; }
                            else { b.x = px; b.vx = -b.vx * 0.65; }
                            Sound.boing();""", """                        if (b.bounces > 0) {
                            b.bounces--;
                            if (py <= topAt(pl, px) + 2) {   // off the top surface, along its slope
                                const sl = slopeAt(pl, b.x), nl = Math.hypot(sl, 1), nx = sl / nl, ny = -1 / nl;
                                const vn = b.vx * nx + b.vy * ny;
                                b.vx = (b.vx - 2 * vn * nx) * 0.8; b.vy = (b.vy - 2 * vn * ny) * 0.65;
                                b.y = topAt(pl, b.x) - 1;
                            } else { b.x = px; b.vx = -b.vx * 0.65; }
                            Sound.boing();""")
rep("""                const pl = solidAt(h.x, h.y + 4);
                if (pl && h.vy > 0 && h.y - h.vy <= pl.top + 2) {
                    h.y = pl.top - 4;""", """                const pl = solidAt(h.x, h.y + 4);
                if (pl && h.vy > 0 && h.y - h.vy <= topAt(pl, h.x) + 6) {
                    h.y = topAt(pl, h.x) - 4;
                    if (pl.move) { h.vy = 0; h.x += pl.mvx; continue; }""")

# ---------- Bots: long-roof fix (WORLD_W), shaped/moving roofs, gaps, crates ----------
rep("""                    const mid = sup ? (Math.max(sup.x0, 0) + Math.min(sup.x1, W)) / 2 : W / 2;
                    const inward = Math.sign(mid - p.x) || 1;
                    const tiltIn = Math.sign(Math.sin(p.angle)) === inward;
                    const edgeD = sup ? Math.min(p.x - sup.x0, sup.x1 - p.x) : 0;""",
"""                    const mid = sup ? (Math.max(plX0(sup), 0) + Math.min(plX1(sup), WORLD_W)) / 2 : WORLD_W / 2;
                    const inward = Math.sign(mid - p.x) || 1;
                    const tiltIn = Math.sign(Math.sin(p.angle)) === inward;
                    const edgeD = sup ? Math.min(p.x - plX0(sup), plX1(sup) - p.x) : 0;
                    const slope = sup ? slopeAt(sup, p.x) : 0;
                    const toward = Math.sign(o.x - p.x) || inward;""")
rep("""                    if (this.far > 20 && Math.random() < L.care * 0.3 + 0.05) { this.hop(rnd(30, 55), Math.sign(o.x - p.x) || inward); this.far = 0; }
                    else if (threatened && Math.random() < L.dodge * 4) this.hop(rnd(4, 20), inward);
                    else if (edgeD < 80 && Math.random() < L.care * 0.08) this.hop(rnd(14, 36), inward);""",
"""                    // ...but never hop at them across a drop
                    if (this.far > 20 && groundUnder(p.x + toward * 150) && Math.random() < L.care * 0.3 + 0.05) { this.hop(rnd(30, 55), toward); this.far = 0; }
                    else if (threatened && Math.random() < L.dodge * 4) this.hop(rnd(4, 20), inward);
                    else if (edgeD < 80 && Math.random() < L.care * 0.08) this.hop(rnd(14, 36), inward);
                    // Sliding down a slope towards a drop: hop back up
                    else if (Math.abs(slope) > 0.2 && Math.sign(slope) !== inward && Math.random() < L.care * 0.1) this.hop(rnd(18, 40), inward);
                    // A power-up crate nearby on solid ground: go get it
                    else if (crate && crate.landed && Math.abs(crate.x - p.x) > 24 && Math.abs(crate.x - p.x) < 320 && groundUnder(crate.x) && Math.random() < L.care * 0.05 + 0.01) this.hop(rnd(10, 34), Math.sign(crate.x - p.x));""")
rep("""                const behind = p.face > 0 ? p.x - sup.x0 : sup.x1 - p.x;""",
    """                const behind = p.face > 0 ? p.x - plX0(sup) : plX1(sup) - p.x;""")

# ---------- Effects: floating texts, crates ----------
rep("""        function showBanner(text, sub, color, dur, small = false) { banner = { text, sub, color, dur, t: 0, small }; }""",
"""        function showBanner(text, sub, color, dur, small = false) { banner = { text, sub, color, dur, t: 0, small }; }
        function popText(x, y, text, color, size = 22) { popTexts.push({ x, y, text, color, size, t: 0, dur: 60 }); }
        function updatePopTexts() {
            let w = 0;
            for (const t of popTexts) { t.t++; t.y -= 0.8; if (t.t < t.dur) popTexts[w++] = t; }
            popTexts.length = w;
        }

        // ---------- Power-up crates ----------
        function spawnCrate() {
            const roofs = arena.plats.filter(pl => !pl.oneWay && !pl.chimney && (pl.bottom === ROOF_BOTTOM || pl.move));
            const pl = roofs[(Math.random() * roofs.length) | 0];
            const x = plX0(pl) + 40 + Math.random() * Math.max(10, plX1(pl) - plX0(pl) - 80);
            crate = { x, y: toWorld(0, 0).y - 40, vx: 0, vy: 0.5, type: POWER_IDS[(Math.random() * POWER_IDS.length) | 0], chute: true, landed: false, life: 12 * 60, rot: 0 };
            Sound.chute();
        }
        function updateCrate() {
            if (!crate) {
                if (settings.crates && state === 'PLAYING' && --crateTimer <= 0) spawnCrate();
                return;
            }
            const c = crate;
            if (c.chute) { c.vy = Math.min(c.vy + 0.05, 1.3); c.vx = Math.sin(tickCount * 0.03) * 0.5; c.rot = Math.sin(tickCount * 0.05) * 0.15; }
            else { c.vy += CONFIG.gravity; c.vx *= 0.99; c.rot += c.vx * 0.03; }
            const prevY = c.y;
            c.x += c.vx; c.y += c.vy;
            const pl = solidAt(c.x, c.y + 14) || solidAt(c.x, c.y + 14 - c.vy);
            if (pl && c.vy >= 0) {
                const ty = topAt(pl, c.x);
                if (prevY + 14 <= ty + 10) {
                    c.y = ty - 14;
                    if (!c.landed && c.vy > 3) c.vy = -c.vy * 0.3;
                    else { c.vy = 0; c.landed = true; c.chute = false; c.rot *= 0.8; }
                    const sl = slopeAt(pl, c.x);
                    c.vx = (c.vx + CONFIG.gravity * sl * 0.6) * (sl ? 0.95 : 0.8);
                    if (pl.move) c.x += pl.mvx;
                } else { c.vx = -c.vx * 0.5; c.x -= c.vx * 2; }
            }
            if (c.landed && --c.life <= 0) { emit(c.x, c.y, 12, { color: ['#c8a165', '#ffffff'], speed: 3, life: 18, size: 3 }); crate = null; crateTimer = 420 + Math.random() * 300; return; }
            if (c.y > fallLine()) { crate = null; crateTimer = 420 + Math.random() * 300; }
        }
        function givePower(p, type) {
            const P = POWERS[type];
            if (type === 'shield') p.shield = true;
            if (type === 'mega') p.mega = 3;
            if (type === 'triple') p.triple = 3;
            if (type === 'anchor') p.anchor = 8 * 60;
            Sound.power();
            popText(p.x, p.y - 80, P.name + '!', P.color, 26);
            emit(crate.x, crate.y, 24, { color: [P.color, '#ffffff', '#f1c40f'], speed: 5, life: 26, size: 3, gravity: 0.05, drag: 0.92 });
            crate = null;
            crateTimer = 420 + Math.random() * 300;
        }""")

# ---------- Flow ----------
rep("""            weaponId = settings.blaster === 'random' ? pick(BLASTER_ORDER, first ? '' : weaponId) : settings.blaster;""",
    """            weaponId = settings.blaster === 'random' ? pick(BLASTER_ORDER.filter(id => !(arena.noScatter && id === 'scatter')), first ? '' : weaponId) : settings.blaster;""")
rep("""            buildBackground();
            bullets.length = 0;
            hats.length = 0;
            particles.length = 0;""", """            resetPlatforms();
            buildBackground();
            bullets.length = 0;
            hats.length = 0;
            particles.length = 0;
            popTexts.length = 0;
            crate = null;
            crateTimer = 240 + Math.random() * 180;
            koFocus = null;
            const m0 = mode();
            matchPointNow = m0.kind !== 'endless' && (scores[1] === settings.target - 1 || scores[2] === settings.target - 1);
            musicIntense = matchPointNow;""")
rep("""                const sup = arena.plats.filter(pl => sx >= pl.x0 && sx <= pl.x1 && pl.bottom === ROOF_BOTTOM).sort((a, b) => a.top - b.top)[0];
                Object.assign(p, { x: sx, y: (sup ? sup.top : 400) - FOOT, vx: 0, vy: 0, angle: 0, av: 0, charging: false, charge: 0, aiming: false, aim: AIM_REST, cooldown: 0, burstLeft: 0, hatOn: true, fell: false, onGround: true, face: p.n === 1 ? 1 : -1, squash: 0 });""",
"""                const sup = arena.plats.filter(pl => sx >= pl.x0 && sx <= pl.x1 && pl.bottom === ROOF_BOTTOM).sort((a, b) => topAt(a, sx) - topAt(b, sx))[0];
                Object.assign(p, { x: sx, y: (sup ? topAt(sup, sx) : 400) - FOOT, vx: 0, vy: 0, angle: 0, av: 0, charging: false, charge: 0, aiming: false, aim: AIM_REST, cooldown: 0, burstLeft: 0, hatOn: true, fell: false, onGround: true, face: p.n === 1 ? 1 : -1, squash: 0,
                    ground: sup || null, wasGround: true, voidFrames: 0, teeter: 0, lastHit: -9999, lastHitDist: 0, shield: false, mega: 0, triple: 0, anchor: 0, megaNow: false, tripleNow: false });""")
rep("""            if (!first) showBanner(`ROUND ${round}`, `${weapon.name} · ${arena.name}`, '#ffffff', 80, true);
            updateInfo();
        }""", """            if (!first) {
                const both = scores[1] === settings.target - 1 && scores[2] === settings.target - 1;
                if (matchPointNow) showBanner(both ? 'FINAL ROUND' : 'MATCH POINT', `${weapon.name} · ${arena.name}`, '#ff6b6b', 90, true);
                else showBanner(`ROUND ${round}`, `${weapon.name} · ${arena.name}`, '#ffffff', 80, true);
            }
            updateInfo();
            Music.start();
        }""")
rep("""            round = 0; elapsed = 0; matchOver = false;""", """            round = 0; elapsed = 0; matchOver = false; streak = 0; lastWinner = 0;""")
rep("""        function goMenu() {
            state = 'MENU';""", """        function goMenu() {
            state = 'MENU';
            Music.stop();""")
rep("""            if (state === 'PAUSED') { state = prevState; pauseScreen.classList.add('hidden'); }
            else if (['PLAYING', 'COUNTDOWN', 'ROUNDOVER'].includes(state)) {
                prevState = state; state = 'PAUSED'; clearAllInput(); pauseScreen.classList.remove('hidden');
            }""", """            if (state === 'PAUSED') { state = prevState; pauseScreen.classList.add('hidden'); Music.start(); }
            else if (['PLAYING', 'COUNTDOWN', 'ROUNDOVER'].includes(state)) {
                prevState = state; state = 'PAUSED'; clearAllInput(); pauseScreen.classList.remove('hidden'); Music.stop();
            }""")
rep("""        function toggleMute() { settings.muted = !settings.muted; muteBtn.textContent = settings.muted ? '🔇' : '🔊'; saveSettings(); }""",
"""        function toggleMute() { settings.muted = !settings.muted; muteBtn.textContent = settings.muted ? '🔇' : '🔊'; saveSettings(); }
        function toggleMusic() {
            settings.music = !settings.music;
            $('music-btn').classList.toggle('off', !settings.music);
            if (!settings.music) Music.stop(); else if (['PLAYING', 'COUNTDOWN', 'ROUNDOVER'].includes(state)) Music.start();
            saveSettings();
        }""")
rep("""            roundWinner = bothOff ? 0 : o.n;
            state = 'ROUNDOVER';
            overTimer = 110;
            if (roundWinner) {
                scores[roundWinner]++;
                setScoreUI(roundWinner);
                const m = mode();
                matchOver = m.kind !== 'endless' && scores[roundWinner] >= settings.target;
                Sound.round();
                flash = 0.3;
                emit(o.x, o.y - R, 40, { color: [TEAM[roundWinner], '#ffffff', '#f1c40f'], speed: 6, life: 50, size: 5, gravity: 0.15, confetti: true });
                showBanner(matchOver ? 'GAME!' : 'KNOCKED OFF!', `${playerName(roundWinner)} takes round ${round}`, TEAM[roundWinner], 105);""",
"""            roundWinner = bothOff ? 0 : o.n;
            state = 'ROUNDOVER';
            overTimer = 110;
            // Slow-motion zoom on where they went over
            const edgeX = Math.max(30, Math.min(WORLD_W - 30, p.x));
            koFocus = { x: edgeX, y: Math.min(p.y - 120, 460) };
            if (roundWinner) {
                const before = scores[o.n === 1 ? 2 : 1] - scores[o.n];   // how far behind the winner was
                scores[roundWinner]++;
                setScoreUI(roundWinner);
                const m = mode();
                matchOver = m.kind !== 'endless' && scores[roundWinner] >= settings.target;
                streak = roundWinner === lastWinner ? streak + 1 : 1;
                lastWinner = roundWinner;
                Sound.round();
                flash = 0.3;
                emit(o.x, o.y - R, 40, { color: [TEAM[roundWinner], '#ffffff', '#f1c40f'], speed: 6, life: 50, size: 5, gravity: 0.15, confetti: true });
                const selfKO = tickCount - p.lastHit > 150;
                const longShot = !selfKO && p.lastHitDist > 450;
                const title = matchOver ? 'GAME!' : selfKO ? 'OOPS!' : longShot ? 'LONG SHOT!' : 'KNOCKED OFF!';
                const tags = [];
                if (before >= 2 && scores[roundWinner] >= scores[p.n]) tags.push('COMEBACK!');
                if (streak >= 3) tags.push(`ON FIRE · ${streak} in a row`);
                const sub = (selfKO ? `${playerName(p.n)} fell off all alone` : `${playerName(roundWinner)} takes round ${round}`) + (tags.length ? ' · ' + tags.join(' · ') : '');
                showBanner(title, sub, TEAM[roundWinner], 105);""")
rep("""            clearAllInput();
            celebrationScreen.classList.remove('hidden');
            Sound.fanfare();""", """            clearAllInput();
            Music.stop();
            celebrationScreen.classList.remove('hidden');
            Sound.fanfare();""")
rep("""                    if (hitstop > 0) { hitstop--; break; }
                    if (state === 'ROUNDOVER' && tickCount % 2) break;   // slow motion after a knock-off
                    readLean();
                    for (const b of bots) b.think();
                    for (const p of players) updatePlayer(p);
                    updateBullets();
                    updateHats();""", """                    updatePopTexts();
                    if (hitstop > 0) { hitstop--; break; }
                    if (state === 'ROUNDOVER' && tickCount % 2) break;   // slow motion after a knock-off
                    readLean();
                    updatePlatforms();
                    for (const b of bots) b.think();
                    for (const p of players) updatePlayer(p);
                    updateBullets();
                    updateHats();
                    updateCrate();""")
rep("""            if (flash > 0) { flash -= 0.03; if (flash < 0) flash = 0; }
            if (banner && ++banner.t >= banner.dur) banner = null;

            switch (state) {""", """            if (flash > 0) { flash -= 0.03; if (flash < 0) flash = 0; }
            if (banner && ++banner.t >= banner.dur) banner = null;
            // Storm: lightning now and then
            if (arena.sky === 'storm') {
                if (lightning.bolt && --lightning.bolt.t <= 0) lightning.bolt = null;
                if (--lightning.timer <= 0) {
                    lightning.timer = 300 + Math.random() * 400;
                    const x = 100 + Math.random() * (W - 200), segs = [[x, 0]];
                    for (let y = 0; y < 330; ) { y += 30 + Math.random() * 30; segs.push([segs[segs.length - 1][0] + (Math.random() - 0.5) * 70, y]); }
                    lightning.bolt = { segs, t: 10 };
                    flash = Math.max(flash, 0.35);
                    Sound.thunder();
                }
            }

            switch (state) {""")
rep("""            if (e.code === 'KeyM') { toggleMute(); return; }""", """            if (e.code === 'KeyM') { toggleMute(); return; }
            if (e.code === 'KeyN') { Sound.init(); toggleMusic(); return; }""")

# =====================================================================
#  RENDERING
# =====================================================================
rep("""        const CAM_Y = H * 0.62;
        const cam = { x: W / 2, z: 1 };
        function updateCamera(snap) {
            let tx = W / 2, tz = 1;""", """        const CAM_Y = H * 0.62;
        const cam = { x: W / 2, y: CAM_Y, z: 1 };
        function updateCamera(snap) {
            let tx = W / 2, ty = CAM_Y, tz = 1;""")
rep("""            if (snap) { cam.x = tx; cam.z = tz; }
            else { cam.z += (tz - cam.z) * 0.08; cam.x += (tx - cam.x) * 0.12; }
        }
        const toScreen = (x, y) => ({ x: (x - cam.x) * cam.z + W / 2, y: (y - CAM_Y) * cam.z + CAM_Y });
        const toWorld = (x, y) => ({ x: (x - W / 2) / cam.z + cam.x, y: (y - CAM_Y) / cam.z + CAM_Y });""",
"""            // Knock-off: punch in on the edge they went over (in slow motion)
            if (state === 'ROUNDOVER' && koFocus && overTimer > 30) {
                tz = Math.min(1.5, tz * 1.45);
                const half = W / 2 / tz;
                tx = WORLD_W > W ? Math.max(half, Math.min(WORLD_W - half, koFocus.x)) : Math.max(half - 160, Math.min(W - half + 160, koFocus.x));
                ty = koFocus.y;
            }
            if (snap) { cam.x = tx; cam.y = ty; cam.z = tz; }
            else { cam.z += (tz - cam.z) * 0.08; cam.x += (tx - cam.x) * 0.12; cam.y += (ty - cam.y) * 0.1; }
        }
        const toScreen = (x, y) => ({ x: (x - cam.x) * cam.z + W / 2, y: (y - cam.y) * cam.z + CAM_Y });
        const toWorld = (x, y) => ({ x: (x - W / 2) / cam.z + cam.x, y: (y - CAM_Y) / cam.z + cam.y });""")
rep("""            day:    { sky: ['#4aa8e8', '#8fd0f7', '#cdeefd'], far: '#8fb4cf', near: '#6b8fae', lit: 0.0, stars: false, clouds: true }
        };""", """            day:    { sky: ['#4aa8e8', '#8fd0f7', '#cdeefd'], far: '#8fb4cf', near: '#6b8fae', lit: 0.0, stars: false, clouds: true },
            storm:  { sky: ['#14171f', '#262c3a', '#3b4252'], far: '#1f2430', near: '#161a23', lit: 0.18, stars: false, rain: true }
        };""")
rep("""            for (const pr of A.props) drawProp(wg, pr, A);
            for (const pl of A.plats) {
                if (pl.sign) drawSign(wg, pl);
                else if (pl.chimney) drawChimney(wg, pl);
                else drawBuilding(wg, pl, rnd, S);
            }
        }""", """            for (const pr of A.props) drawProp(wg, pr, A);
            for (const pl of A.plats) {
                if (pl.move) continue;   // moving platforms are drawn every frame
                if (pl.sign) drawSign(wg, pl);
                else if (pl.chimney) drawChimney(wg, pl);
                else if (pl.pts) drawShapedBuilding(wg, pl, rnd, S, A.style);
                else drawBuilding(wg, pl, rnd, S);
            }
        }
        // A building with a shaped roof: the body follows the roof line, then the roof is dressed by style
        function drawShapedBuilding(g, pl, rnd, S, style) {
            const pts = pl.pts, lowest = Math.max(...pts.map(q => q[1]));
            g.save();
            g.beginPath(); g.moveTo(pl.x0, WY1);
            for (const [x, y] of pts) g.lineTo(x, y);
            g.lineTo(pl.x1, WY1); g.closePath();
            const body = g.createLinearGradient(pl.x0, 0, pl.x1, 0);
            body.addColorStop(0, '#3d4455'); body.addColorStop(0.5, '#4b5263'); body.addColorStop(1, '#353b4a');
            g.fillStyle = body; g.fill();
            g.clip();
            for (let wy = lowest + 34; wy < WY1; wy += 30) for (let wx = pl.x0 + 18; wx < pl.x1 - 24; wx += 34) {
                g.fillStyle = rnd() < 0.3 + S.lit ? 'rgba(255,214,140,0.75)' : 'rgba(20,24,34,0.8)';
                g.fillRect(wx, wy, 16, 18);
            }
            if (style === 'shingle') {
                // Red tiles above the walls
                g.fillStyle = '#8e3b2f';
                g.beginPath(); g.moveTo(pl.x0, lowest + 14);
                for (const [x, y] of pts) g.lineTo(x, y);
                g.lineTo(pl.x1, lowest + 14); g.closePath(); g.fill();
                g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 2;
                for (let k = 10; k < 90; k += 12) {
                    g.beginPath(); g.moveTo(pl.x0, lowest + 14 - k);
                    for (const [x, y] of pts) g.lineTo(x, y + k);
                    g.stroke();
                }
            } else if (style === 'dome') {
                const d = pts.filter(q => q[1] < lowest - 1);
                const dx0 = d[0][0] - 8, dx1 = d[d.length - 1][0] + 8, c = (dx0 + dx1) / 2;
                const gr = g.createLinearGradient(dx0, 0, dx1, 0);
                gr.addColorStop(0, '#d5dbe0'); gr.addColorStop(0.45, '#aeb6bf'); gr.addColorStop(1, '#6c7a86');
                g.fillStyle = gr;
                g.beginPath(); g.moveTo(dx0, lowest);
                for (const [x, y] of pts) if (x >= dx0 && x <= dx1) g.lineTo(x, y);
                g.lineTo(dx1, lowest); g.closePath(); g.fill();
                g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 1.5;
                for (let k = -3; k <= 3; k++) { g.beginPath(); g.ellipse(c, lowest, Math.abs(k) * (dx1 - dx0) / 7 + 1, lowest - Math.min(...d.map(q => q[1])), 0, Math.PI, 0); g.stroke(); }
                g.fillStyle = '#1b1f29'; g.fillRect(c - 12, Math.min(...d.map(q => q[1])) + 4, 24, 70);   // telescope slit
                g.fillStyle = '#5c6478'; g.fillRect(pl.x0, lowest, pl.x1 - pl.x0, 10);
            } else if (style === 'zigzag') {
                // Factory roof: glass on the faces that point left, sheet metal on the others
                for (let i = 1; i < pts.length; i++) {
                    const a = pts[i - 1], b = pts[i];
                    g.fillStyle = b[1] < a[1] ? 'rgba(169,204,227,0.85)' : '#7f8c8d';
                    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(b[0], lowest + 12); g.lineTo(a[0], lowest + 12); g.closePath(); g.fill();
                    if (b[1] < a[1]) { g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 1; for (let k = 0.25; k < 1; k += 0.25) { g.beginPath(); g.moveTo(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k); g.lineTo(a[0] + (b[0] - a[0]) * k, lowest + 12); g.stroke(); } }
                }
            }
            g.restore();
            // Roof edge
            g.strokeStyle = style === 'shingle' ? '#6b2a20' : '#5c6478'; g.lineWidth = 6; g.lineJoin = 'round';
            g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y + 2) : g.moveTo(x, y + 2))); g.stroke();
            g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 2;
            g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
        }
        // Moving platforms (the crane beam), drawn every frame
        function drawMovers(g) {
            for (const pl of arena.plats) {
                if (!pl.move) continue;
                const X0 = plX0(pl), X1 = plX1(pl), top = pl.top + (pl.oy || 0), bot = pl.bottom + (pl.oy || 0), cx = (X0 + X1) / 2;
                g.strokeStyle = '#2d3436'; g.lineWidth = 2;
                g.beginPath(); g.moveTo(cx, 84); g.lineTo(cx, top - 40); g.lineTo(X0 + 12, top); g.moveTo(cx, top - 40); g.lineTo(X1 - 12, top); g.stroke();
                g.fillStyle = '#2d3436'; g.fillRect(cx - 14, 76, 28, 12);                 // trolley on the jib
                g.fillStyle = '#636e72'; g.beginPath(); g.arc(cx, top - 40, 6, 0, Math.PI * 2); g.fill();
                g.fillStyle = '#f1c40f'; g.fillRect(X0, top, X1 - X0, bot - top);         // steel beam
                g.fillStyle = 'rgba(0,0,0,0.35)';
                for (let x = X0 + 10; x < X1 - 10; x += 20) { g.beginPath(); g.arc(x, (top + bot) / 2, 3, 0, Math.PI * 2); g.fill(); }
                g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(X0, top, X1 - X0, 2);
            }
        }""")
rep("""        function drawProp(g, pr, A) {
            const top = (A.plats.find(p => pr.x >= p.x0 && pr.x <= p.x1 && !p.sign && !p.chimney) || A.plats[0]).top;""",
"""        function drawProp(g, pr, A) {
            const on = A.plats.find(p => pr.x >= p.x0 && pr.x <= p.x1 && !p.sign && !p.chimney && !p.move) || A.plats[0];
            const top = topAt(on, pr.x);
            if (pr.t === 'crane') {   // tower crane: lattice tower and a jib reaching left over the yard
                g.strokeStyle = '#e1b12c'; g.lineWidth = 3;
                for (const dx of [-14, 14]) { g.beginPath(); g.moveTo(pr.x + dx, top); g.lineTo(pr.x + dx, 70); g.stroke(); }
                for (let y = top; y > 80; y -= 28) { g.beginPath(); g.moveTo(pr.x - 14, y); g.lineTo(pr.x + 14, y - 28); g.moveTo(pr.x + 14, y); g.lineTo(pr.x - 14, y - 28); g.stroke(); }
                g.lineWidth = 4; g.beginPath(); g.moveTo(pr.x + 90, 74); g.lineTo(80, 74); g.stroke();
                g.lineWidth = 2; g.beginPath(); g.moveTo(80, 84); g.lineTo(pr.x + 90, 84); g.stroke();
                for (let x = 80; x < pr.x + 90; x += 24) { g.beginPath(); g.moveTo(x, 74); g.lineTo(x + 12, 84); g.lineTo(x + 24, 74); g.stroke(); }
                g.fillStyle = '#2d3436'; g.fillRect(pr.x + 40, 84, 50, 30);              // counterweight
                g.fillStyle = '#e1b12c'; g.fillRect(pr.x - 20, 86, 40, 26);              // cab
                g.fillStyle = 'rgba(169,204,227,0.8)'; g.fillRect(pr.x - 16, 90, 18, 12);
                g.fillStyle = '#ff3838'; g.beginPath(); g.arc(80, 72, 4, 0, Math.PI * 2); g.fill();
                return;
            }""")

# Drawing: crates, popups, power icons, teeter, streak particles, rain + lightning
rep("""        function drawParticles(g) {
            for (const p of particles) {
                g.globalAlpha = Math.max(0, p.life / p.max);
                g.fillStyle = p.color;
                if (p.confetti)""", """        function drawParticles(g) {
            for (const p of particles) {
                g.globalAlpha = Math.max(0, p.life / p.max);
                g.fillStyle = p.color;
                if (p.streak) { g.strokeStyle = p.color; g.lineWidth = 2; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.sx * 2.5, p.y - p.sy * 2.5); g.stroke(); }
                else if (p.confetti)""")
rep("""        // Arrows at the screen edge for anyone out of view""", """        function drawCrate(g) {
            if (!crate) return;
            const c = crate, P = POWERS[c.type];
            if (c.landed && c.life < 120 && Math.floor(c.life / 6) % 2) return;   // blinking: about to vanish
            g.save();
            g.translate(c.x, c.y);
            if (c.chute) {
                g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 1;
                g.beginPath(); g.moveTo(-14, -12); g.lineTo(-30, -52); g.moveTo(14, -12); g.lineTo(30, -52); g.moveTo(0, -14); g.lineTo(0, -60); g.stroke();
                g.fillStyle = P.color; g.beginPath(); g.arc(0, -52, 34, Math.PI, 0); g.closePath(); g.fill();
                g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.arc(0, -52, 34, Math.PI, Math.PI * 1.33); g.lineTo(0, -52); g.closePath(); g.fill();
            }
            g.rotate(c.rot);
            g.fillStyle = '#a0784a'; g.fillRect(-15, -15, 30, 30);
            g.strokeStyle = '#6d4c2f'; g.lineWidth = 3; g.strokeRect(-14, -14, 28, 28);
            g.beginPath(); g.moveTo(-14, -14); g.lineTo(14, 14); g.stroke();
            g.shadowBlur = 10; g.shadowColor = P.color;
            g.font = '18px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
            g.fillText(P.icon, 0, 1);
            g.restore();
        }
        function drawPopTexts(g) {
            g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
            for (const t of popTexts) {
                const k = t.t / t.dur, pop = t.t < 8 ? 0.6 + 0.4 * easeOutBack(t.t / 8) : 1;
                g.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
                g.font = `900 ${Math.round(t.size * pop)}px Segoe UI, Roboto, sans-serif`;
                g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.strokeText(t.text, t.x, t.y);
                g.fillStyle = t.color; g.fillText(t.text, t.x, t.y);
            }
            g.globalAlpha = 1;
        }
        // Active power-ups: a bubble for the shield, icons above the head for the rest
        function drawPowers(g, p, t) {
            if (p.fell) return;
            if (p.shield) {
                g.strokeStyle = `rgba(125,249,255,${0.55 + 0.25 * Math.sin(t * 0.01)})`; g.lineWidth = 3;
                g.fillStyle = 'rgba(125,249,255,0.08)';
                g.beginPath(); g.ellipse(p.x, p.y + 5, 46, 58, 0, 0, Math.PI * 2); g.fill(); g.stroke();
            }
            const icons = [];
            if (p.mega) icons.push(POWERS.mega.icon + p.mega);
            if (p.triple) icons.push(POWERS.triple.icon + p.triple);
            if (p.anchor) icons.push(POWERS.anchor.icon + Math.ceil(p.anchor / 60));
            if (!icons.length) return;
            const lift = p.hatOn ? Cosmetics.hatLift(Cosmetics.get('hat', hatOf(p)), R) : 0;
            g.font = '800 14px Segoe UI, Roboto, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
            g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,0.6)';
            const text = icons.join('  '), y = Math.max(30, p.y - R * 2.25 - lift - 22);
            g.strokeText(text, p.x, y); g.fillStyle = '#ffffff'; g.fillText(text, p.x, y);
        }
        // On the edge: a nervous wobble and a sweat drop
        function drawTeeter(g, p, t) {
            if (!p.teeter || p.fell) return;
            const hx = p.x - p.teeter * 22, hy = p.y - 40;
            g.fillStyle = '#74b9ff';
            g.beginPath(); g.moveTo(hx, hy - 8); g.quadraticCurveTo(hx + 6, hy + 2, hx, hy + 5); g.quadraticCurveTo(hx - 6, hy + 2, hx, hy - 8); g.fill();
            if (Math.floor(t / 150) % 2) {
                g.font = '900 22px Segoe UI, Roboto, sans-serif'; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,0.6)';
                g.strokeText('!', p.x + p.teeter * 30, p.y - 72); g.fillStyle = '#ff6b6b'; g.fillText('!', p.x + p.teeter * 30, p.y - 72);
            }
        }
        function drawWeather(t) {
            if (arena.sky !== 'storm') return;
            if (lightning.bolt) {
                ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3; ctx.shadowBlur = 16; ctx.shadowColor = '#c8d6e5';
                ctx.beginPath(); lightning.bolt.segs.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
                ctx.shadowBlur = 0;
            }
        }
        function drawRain(t) {
            if (arena.sky !== 'storm') return;
            ctx.strokeStyle = 'rgba(174,194,224,0.45)'; ctx.lineWidth = 1.2;
            ctx.beginPath();
            for (let i = 0; i < 90; i++) {
                const x = ((i * 137.5 + t * 0.35) % (W + 60)) - 30, y = ((i * 71.3 + t * 0.9) % (H + 40)) - 20;
                ctx.moveTo(x, y); ctx.lineTo(x - 6, y + 16);
            }
            ctx.stroke();
        }
        // Arrows at the screen edge for anyone out of view""")
rep("""            ctx.drawImage(skyCanvas, 0, 0, W, H);
            if (sudden) { ctx.fillStyle = `rgba(255,40,40,${0.06 + 0.04 * Math.sin(t * 0.006)})`; ctx.fillRect(0, 0, W, H); }
            ctx.save();
            ctx.translate(W / 2, CAM_Y); ctx.scale(cam.z, cam.z); ctx.translate(-cam.x, -CAM_Y);
            ctx.drawImage(worldCanvas, 0, WY0, WORLD_W, WY1 - WY0);
            if (state !== 'MENU') {
                drawHats(ctx, t);
                for (const p of players) if (!p.fell || p.y < H + 200) { drawGuide(ctx, p, weapon); }
                for (const p of players) {
                    if (p.y - HEAD > H + 60) continue;
                    drawBlob(ctx, p, t, { lookAt: other(p) });
                    drawArm(ctx, p, weapon);
                }
                drawBullets(ctx);
                drawMarkers(ctx);
                drawParticles(ctx);
            }
            ctx.restore();
            if (state !== 'MENU') drawEdgeArrows();""", """            ctx.drawImage(skyCanvas, 0, 0, W, H);
            drawWeather(t);
            if (sudden) { ctx.fillStyle = `rgba(255,40,40,${0.06 + 0.04 * Math.sin(t * 0.006)})`; ctx.fillRect(0, 0, W, H); }
            ctx.save();
            ctx.translate(W / 2, CAM_Y); ctx.scale(cam.z, cam.z); ctx.translate(-cam.x, -cam.y);
            ctx.drawImage(worldCanvas, 0, WY0, WORLD_W, WY1 - WY0);
            drawMovers(ctx);
            if (state !== 'MENU') {
                drawHats(ctx, t);
                drawCrate(ctx);
                for (const p of players) if (!p.fell || p.y < H + 200) { drawGuide(ctx, p, weapon); }
                for (const p of players) {
                    if (p.y - HEAD > fallLine() + 60) continue;
                    const wob = p.teeter ? Math.sin(t * 0.045) * 0.12 : 0;   // nervous wobble on the edge (drawing only)
                    p.angle += wob;
                    drawBlob(ctx, p, t, { lookAt: other(p) });
                    drawArm(ctx, p, weapon);
                    p.angle -= wob;
                    drawTeeter(ctx, p, t);
                    drawPowers(ctx, p, t);
                }
                drawBullets(ctx);
                drawMarkers(ctx);
                drawParticles(ctx);
                drawPopTexts(ctx);
            }
            ctx.restore();
            drawRain(t);
            if (state !== 'MENU') drawEdgeArrows();""")
rep("""            g.fillStyle = w.body; g.fillRect(-6, -6, 28, 11);""", """            g.fillStyle = w.body; g.fillRect(-6, -6, 28, 11);
            if (p.mega > 0 || (p.megaNow && p.burstLeft > 0)) { g.shadowBlur = 14; g.shadowColor = '#ff6b6b'; g.fillStyle = '#ff6b6b'; g.fillRect(-6, -6, 28, 3); g.shadowBlur = 0; }""")
rep("""                const sp = Math.hypot(b.vx, b.vy) || 1, tl = Math.min(26, sp * 1.2);
                g.strokeStyle = w.color; g.lineWidth = w.size; g.lineCap = 'round';""", """                const sp = Math.hypot(b.vx, b.vy) || 1, tl = Math.min(26, sp * 1.2);
                g.strokeStyle = b.mega ? '#ff6b6b' : w.color; g.lineWidth = w.size * (b.mega ? 1.7 : 1); g.lineCap = 'round';""")

# ---------- Menu ----------
rep("""            buildChips($('roof-chips'), ROOF_SIZES, it => it.id === settings.roof, it => { settings.roof = it.id; menuBackdrop(); });""",
"""            buildChips($('roof-chips'), ROOF_SIZES, it => it.id === settings.roof, it => { settings.roof = it.id; menuBackdrop(); });
            buildChips($('crate-chips'), ON_OFF, it => it.id === settings.crates, it => { settings.crates = it.id; });
            buildChips($('music-chips'), ON_OFF, it => it.id === settings.music, it => { if (settings.music !== it.id) toggleMusic(); });
            $('music-btn').classList.toggle('off', !settings.music);""")
rep("""        muteBtn.addEventListener('click', (e) => { Sound.init(); toggleMute(); e.currentTarget.blur(); });""",
    """        muteBtn.addEventListener('click', (e) => { Sound.init(); toggleMute(); e.currentTarget.blur(); });
        $('music-btn').addEventListener('click', (e) => { Sound.init(); toggleMusic(); refreshMenu(); e.currentTarget.blur(); });""")
rep("""            WORLD_W = settings.roof === 'long' ? LONG_W : W;
            arena = roofSet()[arenaId];
            buildBackground();""", """            WORLD_W = settings.roof === 'long' ? LONG_W : W;
            arena = roofSet()[arenaId];
            resetPlatforms();
            buildBackground();""")

# ---------- Tuning after play-testing ----------
# The crane's jib sits near the top of the screen: start the world layer higher so it isn't cut off
rep("""let worldScale = 1, WY0 = 120, WY1 = H;""", """let worldScale = 1, WY0 = 20, WY1 = H;""")
# Bots also close in when something (the dome, a chimney) blocks every shot, not only when out of range
rep("""                    this.far = outOfRange ? this.far + 1 : 0;""",
    """                    this.far = (outOfRange || (this.want && this.want.miss >= 70)) ? this.far + 1 : 0;""")

# Lobbed blasters (the Boing) launch faster on long roofs, or they could never reach across the long Gap
rep("""        const rangeMult = () => (WORLD_W > W ? 1.6 : 1);         // shots fly further on long roofs""",
    """        const rangeMult = () => (WORLD_W > W ? 1.6 : 1);         // shots fly further on long roofs
        const shotSpeed = (w) => w.speed * (w.grav && WORLD_W > W ? 1.35 : 1);   // and lobbed ones launch faster""")
rep("""vx: dx * w.speed * (w.shots > 1 ? 0.85 + Math.random() * 0.3 : 1), vy: dy * w.speed, owner: p,""",
    """vx: dx * shotSpeed(w) * (w.shots > 1 ? 0.85 + Math.random() * 0.3 : 1), vy: dy * shotSpeed(w), owner: p,""")
rep("""let x = s.x + dx * (ARM_LEN + 20), y = s.y + dy * (ARM_LEN + 20), vx = dx * w.speed, vy = dy * w.speed;""",
    """let x = s.x + dx * (ARM_LEN + 20), y = s.y + dy * (ARM_LEN + 20), vx = dx * shotSpeed(w), vy = dy * shotSpeed(w);""")
rep("""let x = m.x, y = m.y, vx = m.dx * w.speed, vy = m.dy * w.speed, d = 0;""",
    """let x = m.x, y = m.y, vx = m.dx * shotSpeed(w), vy = m.dy * shotSpeed(w), d = 0;""")
rep("""const reach = weapon.speed * weapon.life * rangeMult() * (weapon.shots > 1 ? 0.5 : 0.85);""",
    """const reach = (weapon.grav ? shotSpeed(weapon) ** 2 / (weapon.grav * (CONFIG.gravity / BASE_GRAVITY)) : weapon.speed * weapon.life * rangeMult()) * (weapon.shots > 1 ? 0.5 : 0.85);""")

# Bots lob bombs at your feet (they explode where they land) and fire when the blast would reach
rep("""                    const d = Math.hypot(x - tx, y - (ty - 5));""",
    """                    const d = Math.hypot(x - tx, y - (w.blast ? ty + FOOT - 15 : ty - 5));""")
rep("""                if (p.aiming && p.cooldown === 0 && this.want && this.want.miss < 70 && !outOfRange) {""",
    """                const missOk = weapon.blast ? 85 : 70;
                if (p.aiming && p.cooldown === 0 && this.want && this.want.miss < missOk && !outOfRange) {""")
rep("""                    this.far = (outOfRange || (this.want && this.want.miss >= 70)) ? this.far + 1 : 0;""",
    """                    this.far = (outOfRange || (this.want && this.want.miss >= missOk)) ? this.far + 1 : 0;""")

# Boing: proximity fuse. It goes off as soon as it bounces near the other blob
rep("""                if (b.mega && tickCount % 2 === 0) emit(""",
    """                if (b.w.blast && b.age > 12 && players.some(q => q !== b.owner && !q.fell && Math.hypot(q.x - b.x, q.y + 10 - b.y) < 40)) { explode(b); continue; }
                if (b.mega && tickCount % 2 === 0) emit(""")
rep("""bounces: 2, blast: { radius: 100, power: 11 } }""", """bounces: 2, blast: { radius: 100, power: 11 } }   // explodes near the other blob, or after its bounces""")

rep("""                const f = bl.power * (1 - (d / bl.radius) * 0.7);""", """                const f = bl.power * (1 - (d / bl.radius) * 0.5);""")

# Random blaster skips combos that stall: the Scatter at Crane Yard, the Boing on the long Gap
rep("""            gap:       { name: 'The Gap',     sky: 'dusk',   spawn: [270, 754],""",
    """            gap:       { name: 'The Gap',     sky: 'dusk',   spawn: [270, 754], noLobLong: true,""")
rep("""pick(BLASTER_ORDER.filter(id => !(arena.noScatter && id === 'scatter')), first ? '' : weaponId)""",
    """pick(BLASTER_ORDER.filter(id => !(arena.noScatter && id === 'scatter') && !(arena.noLobLong && WORLD_W > W && id === 'boing')), first ? '' : weaponId)""")

# Knock-off camera, take two: start the slow-mo zoom the moment a blob is doomed (past the edge and
# below every roof it could land on), and follow it down. Sharper world layer for the zoom.
rep("""                shield: false, mega: 0, triple: 0, anchor: 0, megaNow: false, tripleNow: false
            };""", """                shield: false, mega: 0, triple: 0, anchor: 0, megaNow: false, tripleNow: false, doomed: false
            };""")
rep("""shield: false, mega: 0, triple: 0, anchor: 0, megaNow: false, tripleNow: false });""",
    """shield: false, mega: 0, triple: 0, anchor: 0, megaNow: false, tripleNow: false, doomed: false });""")
rep("""            if (p.teeter && !wasTeeter && state === 'PLAYING') Sound.uhoh();""",
    """            if (p.teeter && !wasTeeter && state === 'PLAYING') Sound.uhoh();
            if (state === 'PLAYING' && !p.doomed && !p.onGround && p.vy > 0 && !groundUnder(p.x)) {
                let lowTop = -Infinity;
                for (const pl of arena.plats) {
                    if (pl.bottom !== ROOF_BOTTOM) continue;
                    if (Math.abs((plX0(pl) + plX1(pl)) / 2 - p.x) < (plX1(pl) - plX0(pl)) / 2 + 260) lowTop = Math.max(lowTop, topAt(pl, p.x));
                }
                if (lowTop > -Infinity && p.y - HEAD > lowTop + 10) { p.doomed = true; Sound.fall(); }
            }
            if (p.doomed) koFocus = { x: p.x, y: Math.min(p.y - 30, 560) };""")
rep("""            p.fell = true;
            Sound.fall();""", """            p.fell = true;
            if (!p.doomed) Sound.fall();""")
rep("""            koFocus = { x: edgeX, y: Math.min(p.y - 120, 460) };""", """            koFocus = koFocus || { x: edgeX, y: Math.min(p.y - 120, 460) };""")
rep("""                    if (state === 'ROUNDOVER' && tickCount % 2) break;   // slow motion after a knock-off""",
    """                    if ((state === 'ROUNDOVER' || players.some(q => q.doomed && !q.fell)) && tickCount % 2) break;   // slow motion for a knock-off""")
rep("""            if (state === 'ROUNDOVER' && koFocus && overTimer > 30) {""",
    """            if (koFocus && ((state === 'ROUNDOVER' && overTimer > 30) || players.some(q => q.doomed && !q.fell))) {""")
rep("""            worldScale = WORLD_W > W ? Math.min(renderScale, 1.5) : renderScale;""",
    """            worldScale = WORLD_W > W ? Math.min(renderScale * 1.5, 2) : Math.min(renderScale * 1.5, 3);   // extra detail for zooming in""")

# Buildings run further down so the zoomed-in fall never shows where they end
rep("""            WY1 = WORLD_W > W ? 1000 : H;""", """            WY1 = WORLD_W > W ? 1000 : 800;""")
a = """            if (p.doomed) koFocus = { x: p.x, y: Math.min(p.y - 30, 560) };"""

open(p, 'w', encoding='utf-8').write(s)
print(f'{n} edits applied')
