"""Builds Wobbly Volleyball from the (team-picking) Wobbly Soccer file.

Usage: python3 -I build_volley.py <wobbly-soccer.html> <out.html> [--test]
Every replacement must match exactly once, so a changed source fails loudly instead of half-patching.
--test also exposes a small window.__wv handle for automated play-testing (never ship that build).
"""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from patchlib import Patcher, cut

src, out = sys.argv[1], sys.argv[2]
TEST = '--test' in sys.argv
P = Patcher(open(src, encoding='utf-8').read())
SEP = "        // =====================================================================\n"

# =====================================================================
#  HTML
# =====================================================================
P.sub("<title>Wobbly Soccer - Charge Jump Edition</title>", "<title>Wobbly Volleyball - Charge Jump Edition</title>")
P.sub('<h1 class="game-title">Wobbly <span>Soccer</span></h1>', '<h1 class="game-title">Wobbly <span>Volleyball</span></h1>')
P.sub('<p class="subtitle">Hold jump to charge · lean to aim · release to launch</p>',
      '<p class="subtitle">Hold jump to charge · lean to aim · tap down in the air to spike</p>')
P.sub('                        <div class="setting" style="flex: none; width: 140px;"><label>Field</label><div class="chips tight" id="field-chips"></div></div>\n', '')
P.sub('<button id="start-btn" class="big-btn">Kick Off</button>', '<button id="start-btn" class="big-btn">Serve</button>')
P.sub('<p class="hint">Enter: start · P / Esc: pause · M: mute · hold S / ↓ to charge a dig</p>',
      '<p class="hint">Enter: start · P / Esc: pause · M: mute · three touches per side · win by 2</p>')
P.sub('Controls: W / ↑ jump · A D / ← → lean · S / ↓ dig.</p>', 'Controls: W / ↑ jump · A D / ← → lean · S / ↓ spike (in the air).</p>')
P.sub('                            <div class="setting" style="flex: none;"><label>Field</label><div class="chips tight" id="ol-field-chips"></div></div>\n', '')
P.sub('<button id="ol-start" class="big-btn hide">Kick Off</button>', '<button id="ol-start" class="big-btn hide">Serve</button>')
P.sub('<div class="ft-label">FULL TIME</div>', '<div class="ft-label">FINAL SCORE</div>')

# =====================================================================
#  CONFIG + CONTENT
# =====================================================================
P.sub("""            goalWidth: 90,
            goalHeight: 180,""",
"""            netX: 512,       // the net stands in the middle of the court
            netTop: 360,     // top of the net tape (the ground is at 480)
            netHalf: 6,      // half the net's thickness, for collisions""")
P.sub("""        const TEAM = { 1: '#00d2ff', 2: '#ff3838' };""",
"""        const TEAM = { 1: '#00d2ff', 2: '#ff3838' };
        // Volleyball: a bigger, floatier ball with a speed cap so rallies stay readable
        const BALL_R = 21;            // ball radius
        const BALL_GRAVITY = 0.5;     // the ball falls at half of normal gravity
        const BALL_MAX_SPEED = 13;    // px per frame: slow enough that a good dive can still reach it
        const NET_BOUNCE = 0.45;      // how lively the net is
        const TOUCH_GAP = 14;         // frames before the same player's contact counts as a new touch
        const SPIKE_FRAMES = 12;      // how long a spike lunge can smash the ball
        // Movement: walk properly, steer in the air, and hang in the air long enough to line up a spike
        const WALK_ACCEL = 1.5;       // x the lean (0.6) per frame on the ground (soccer uses 0.15)
        const WALK_MAX = 5;           // px per frame top walking speed
        const AIR_ACCEL = 0.35;       // x the lean per frame while airborne (soccer has no air control)
        const AIR_MAX = 6;            // px per frame top steering speed in the air
        const AIR_GRAVITY = 0.6;      // players fall at 60% gravity while airborne...
        const APEX_BAND = 3;          // ...and hang near the top of the jump (|vy| below this)
        const APEX_HANG = 0.5;        // at half that again
        const JUMP_SCALE = Math.sqrt(AIR_GRAVITY);   // jumps keep roughly the same height, they just last longer""")
P.sub("""            classic: { name: 'Classic',     kind: 'goals', desc: 'First to the target score wins.' },
            timed:   { name: 'Timed',       kind: 'time',  desc: 'Most goals when the clock hits zero. Ties go to golden goal.' },
            golden:  { name: 'Golden Goal', kind: 'none',  desc: 'One goal. Winner takes all.' },
            multi:   { name: 'Multi-Ball',  kind: 'goals', desc: 'Three balls in play at once. Pure chaos.', balls: 3, tag: 'MULTI-BALL' },
            moon:    { name: 'Moon Ball',   kind: 'goals', desc: 'Low gravity. Huge, floaty jumps.', gravity: 0.3, tag: 'MOON BALL' },
            infinite:{ name: 'Infinite',    kind: 'endless', desc: 'No score limit, no clock. Play forever.' }""",
"""            classic: { name: 'Classic',     kind: 'goals', desc: 'First to the target, win by 2. Three touches per side.' },
            timed:   { name: 'Timed',       kind: 'time',  desc: 'Most points when the clock hits zero. Ties go to sudden death.' },
            multi:   { name: 'Multi-Ball',  kind: 'goals', desc: 'Two balls at once and no touch limit. Pure chaos.', balls: 2, tag: 'MULTI-BALL', noTouchLimit: true },
            moon:    { name: 'Moon Ball',   kind: 'goals', desc: 'Low gravity. Sky-high rallies.', gravity: 0.3, tag: 'MOON BALL' },
            infinite:{ name: 'Infinite',    kind: 'endless', desc: 'No score limit, no clock. Rally forever.' }""")
P.sub("const MODE_ORDER = ['classic', 'timed', 'golden', 'multi', 'moon', 'infinite'];",
      "const MODE_ORDER = ['classic', 'timed', 'multi', 'moon', 'infinite'];")
P.sub("const TARGETS = [3, 5, 7];", "const TARGETS = [7, 11, 15];")
P.sub("const STORAGE_KEY = 'wobblySoccer.settings.v2';", "const STORAGE_KEY = 'wobblyVolleyball.settings.v1';")
P.sub("const DEFAULTS = { mode: 'classic', target: 5,", "const DEFAULTS = { mode: 'classic', target: 11,")
P.sub("p2Acc: 'none', ball: 'classic', arena: 'night', muted: false };", "p2Acc: 'none', ball: 'beach', arena: 'beach', muted: false };")
P.sub("const NET_STORE = 'wobblySoccer.online.v1';", "const NET_STORE = 'wobblyVolleyball.online.v1';")
P.sub("const GAME_ID = 'soccer';", "const GAME_ID = 'volleyball';")

# =====================================================================
#  SOUND
# =====================================================================
P.sub("""            dig(r = 0) { this.noise(0.14 + r * 0.1, 0.25 + r * 0.1, 500, 0.8); this.tone(260 - r * 60, 0.14 + r * 0.08, 'triangle', 0.1, 620 + r * 500); },
            digFull() { this.tone(660, 0.1, 'sine', 0.06); this.tone(880, 0.12, 'sine', 0.05, null, 0.05); },""",
"""            spike()   { this.noise(0.16, 0.3, 2400, 0.7); this.tone(140, 0.2, 'sine', 0.35, 45); this.tone(1200, 0.08, 'square', 0.04, 500); },
            swoosh()  { this.noise(0.14, 0.1, 1600, 1.2); },""")
P.sub("const FX_SOUNDS = ['kick', 'bounce', 'bump', 'jump', 'charged', 'beep', 'whistle', 'dig', 'digFull', 'goal', 'fanfare', 'tone', 'noise'];",
      "const FX_SOUNDS = ['kick', 'bounce', 'bump', 'jump', 'charged', 'beep', 'whistle', 'spike', 'swoosh', 'goal', 'fanfare', 'tone', 'noise'];")

# =====================================================================
#  ACTOR: ball gravity scale, ball speed cap, spike timers
# =====================================================================
P.sub("""                this.isBot = false;
            }""",
"""                this.isBot = false;
                this.gScale = 1;        // gravity multiplier (the ball floats)
                this.spikeT = 0;        // frames left in a spike lunge
                this.spikeUsed = false; // one spike per jump
            }""")
P.sub("""                this.digCharge = 0;
            }

            update() {
                this.vy += CONFIG.gravity;""",
"""                this.digCharge = 0;
                this.spikeT = 0;
                this.spikeUsed = false;
            }

            update() {
                if (!this.isPlayer) {
                    const sp = Math.hypot(this.vx, this.vy);
                    if (sp > BALL_MAX_SPEED) { this.vx *= BALL_MAX_SPEED / sp; this.vy *= BALL_MAX_SPEED / sp; }
                }
                let gs = this.gScale;
                if (this.isPlayer && this.y + this.radius < CONFIG.groundY - 2) {
                    gs = AIR_GRAVITY * (Math.abs(this.vy) < APEX_BAND ? APEX_HANG : 1);
                }
                this.vy += CONFIG.gravity * gs;""")

# Walking and air steering
P.sub("""                    if (controlLean !== 0) {
                        this.targetAngle = controlLean;
                        if (onGround && !this.isCharging) this.vx += controlLean * 0.15;
                    } else {""",
"""                    if (controlLean !== 0) {
                        this.targetAngle = controlLean;
                        const dir = Math.sign(controlLean);
                        if (onGround && !this.isCharging) { if (this.vx * dir < WALK_MAX) this.vx += controlLean * WALK_ACCEL; }
                        else if (!onGround && this.vx * dir < AIR_MAX) this.vx += controlLean * AIR_ACCEL;
                    } else {""")

# Jump force scaled so the floatier jump keeps about the same height
P.sub("""                    let jumpForce = 8.5 + (chargeRatio * 9.5);""",
      """                    let jumpForce = (8.5 + (chargeRatio * 9.5)) * JUMP_SCALE;""")
P.sub("""                if (this.isPlayer) {
                    if (this.isCharging && onGround) {""",
"""                if (this.isPlayer) {
                    if (this.spikeT > 0) this.spikeT--;
                    if (onGround) this.spikeUsed = false;
                    if (this.isCharging && onGround) {""")

P.sub("""        function buildBalls(n) {
            const c = CONFIG.fieldW / 2;
            const spots = n === 1 ? [[c, 150]] : [[c, 150], [c - 82, 80], [c + 82, 80]];
            balls = spots.slice(0, n).map(([x, y]) => new Actor(x, y, 18, '#ffffff', false));
        }

        function applyFieldSetting() {
            const fw = settings.field === 'long' ? 2048 : 1024;
            if (fw !== CONFIG.fieldW) { CONFIG.fieldW = fw; buildBackground(); }
        }
""",
"""        function buildBalls(n) {
            balls = Array.from({ length: n }, () => {
                const b = new Actor(CONFIG.netX, 150, BALL_R, '#ffffff', false);
                b.gScale = BALL_GRAVITY;
                return b;
            });
        }
""")
P.sub("const off = settings.field === 'long' ? 524 : 262; // standard 1v1 keeps the original 250 / 774 spawns",
      "const off = 262; // 1v1: middle of each half. 2v2: one player near the net, one at the back")

# =====================================================================
#  GAME STATE
# =====================================================================
cut(P, "        // Deadlock -> duel\n", "        const particles = [];",
"""        // Serving: the team that wins a point serves the next one (rally scoring), rotating servers on a side-out
        let servingTeam = 1, serverIdx = { 1: 0, 2: 0 };
""")
P.sub("const ACTIVE_STATES = ['PLAYING', 'GOAL', 'COUNTDOWN', 'DUEL'];", "const ACTIVE_STATES = ['PLAYING', 'GOAL', 'COUNTDOWN'];")

# =====================================================================
#  INPUT: dig -> spike (tap in the air)
# =====================================================================
P.sub("""        //   P1: W jump, A/D lean, S dig
        //   P2: ↑ jump, ←/→ lean, ↓ dig   (vs CPU, the arrows go to P1, or to P3 in 2v2 Humans)
        //   P3: T jump, F/H lean, G dig   (2v2 Humans with 2 players)
        //   P4: I jump, J/L lean, K dig   (2v2 Humans with 2 players)""",
"""        //   P1: W jump, A/D lean, S spike
        //   P2: ↑ jump, ←/→ lean, ↓ spike   (vs CPU, the arrows go to P1, or to P3 in 2v2 Humans)
        //   P3: T jump, F/H lean, G spike   (2v2 Humans with 2 players)
        //   P4: I jump, J/L lean, K spike   (2v2 Humans with 2 players)""")
P.sub("        function digTarget(code) {", "        function spikeTarget(code) {")
P.sub("""            const p = jumpTarget(e.code);
            if (state === 'DUEL') {
                if (p && !e.repeat) duelTap(p.playerNum);
                return;
            }
            const dp = digTarget(e.code);
            if (dp && !e.repeat) startDigCharge(dp);
            if (p) pressJump(p);""",
"""            const p = jumpTarget(e.code);
            const sp = spikeTarget(e.code);
            if (sp && !e.repeat) spikeFor(sp);
            if (p) pressJump(p);""")
P.sub("""            const dp = digTarget(e.code);
            if (dp) releaseDig(dp);
            const p = jumpTarget(e.code);""",
"""            const p = jumpTarget(e.code);""")
P.sub("""                if (act === 'jump') { if (state === 'DUEL') duelTap(player.playerNum); else pressJump(player); }
                else if (act === 'dig') startDigCharge(player);""",
"""                if (act === 'jump') pressJump(player);
                else if (act === 'dig') spikeFor(player);""")
P.sub("""                if (act === 'jump') releaseFor(player);
                else if (act === 'dig') releaseDig(player);
                else touchState[pn][act] = false;""",
"""                if (act === 'jump') releaseFor(player);
                else if (act !== 'dig') touchState[pn][act] = false;""")
P.sub("makeTouchBtn('DIG',", "makeTouchBtn('SPIKE',", count=3)

# =====================================================================
#  DIG section -> NET, TOUCHES AND SPIKES
# =====================================================================
cut(P, SEP + "        //  DIG: scoop", SEP + "        //  BOTS",
SEP + """        //  NET, TOUCHES AND SPIKES
        // =====================================================================
        // The net is a post from netTop down to the ground with a rounded top. Players can't
        // cross the centre line at any height; the ball bounces off the post and can roll over the tape.
        // Returns the speed the ball hit the net with (0 if it didn't).
        function courtCollide(a) {
            const NX = CONFIG.netX, half = CONFIG.netHalf;
            if (a.isPlayer) {
                if (a.playerNum === 1) {
                    if (a.x + a.radius > NX - half) { a.x = NX - half - a.radius; if (a.vx > 0) a.vx = -a.vx * a.restitution; }
                } else if (a.x - a.radius < NX + half) { a.x = NX + half + a.radius; if (a.vx < 0) a.vx = -a.vx * a.restitution; }
                return 0;
            }
            const cy = Math.max(CONFIG.netTop, Math.min(CONFIG.groundY, a.y));   // closest point on the post
            const dx = a.x - NX, dy = a.y - cy;
            const d = Math.hypot(dx, dy), min = a.radius + half;
            if (d >= min) return 0;
            let nx, ny;
            if (d > 0.0001) { nx = dx / d; ny = dy / d; } else { nx = a.vx > 0 ? -1 : 1; ny = 0; }
            a.x = NX + nx * min;
            a.y = cy + ny * min;
            const vn = a.vx * nx + a.vy * ny;
            if (vn < 0) {
                a.vx -= (1 + NET_BOUNCE) * vn * nx;
                a.vy -= (1 + NET_BOUNCE) * vn * ny;
            }
            // Never let the ball balance on the tape
            if (ny < -0.7 && Math.abs(a.vx) < 0.4) a.vx = a.x <= NX ? -0.6 : 0.6;
            return Math.max(0, -vn);
        }

        // Three touches per side. Contacts from the same player within TOUCH_GAP frames count as one touch.
        let pendingFault = null;
        function registerTouch(p, b) {
            if (state !== 'PLAYING') return;
            const team = p.playerNum;
            if (b.touchTeam === team) {
                if (b.lastToucher === p && tickCount - b.lastTouchTick < TOUCH_GAP) { b.lastTouchTick = tickCount; return; }
                b.touchCount++;
            } else {
                b.touchTeam = team;
                b.touchCount = 1;
            }
            b.hits = (b.hits || 0) + 1;
            b.lastToucher = p;
            b.lastTouchTick = tickCount;
            if (b.touchCount > 3 && !mode().noTouchLimit && !pendingFault) pendingFault = { team: team === 1 ? 2 : 1, ball: b };
        }

        // Spike: tap S / ↓ in the air to lunge at the net. A ball you hit during the lunge is smashed down over it.
        function applySpike(p) {   // physics only, also used by the bots' look-ahead
            if (p.spikeUsed || p.y + p.radius >= CONFIG.groundY - 2) return false;
            const dir = p.playerNum === 1 ? 1 : -1;
            p.spikeUsed = true;
            p.spikeT = SPIKE_FRAMES;
            p.vx += dir * 2.5;
            p.vy = Math.max(p.vy, 0) + 3;
            p.angularVelocity += dir * 0.35;
            return true;
        }
        function spikeHit(p, b) {
            if (!(p.spikeT > 0)) return false;
            const dir = p.playerNum === 1 ? 1 : -1;
            b.vx = dir * 12 + p.vx * 0.3;
            b.vy = Math.max(2, b.vy * 0.2 + 4);
            p.spikeT = 0;
            return true;
        }
        function spikeFor(p) {
            if (p.isBot && !p.__ai) return;
            if (!controlsLive() || !applySpike(p)) return;
            p.digAnim = 12;   // reuses the squash animation
            Sound.swoosh();
            emit(p.x, p.y, 8, { color: ['#ffffff', TEAM[p.playerNum]], speed: 2.5, life: 14, size: 2.5, gravity: 0 });
        }
        function onSpikeHit(p, b) {
            b.lastSpike = tickCount;
            b.lastSpikeTeam = p.playerNum;
            Sound.spike();
            shake = Math.max(shake, 7);
            emit(b.x, b.y, 22, { color: ['#f1c40f', '#ffffff', TEAM[p.playerNum]], speed: 6, life: 22, size: 3, gravity: 0.05, drag: 0.9 });
        }
        function onNetHit(b, v) {
            if (tickCount - (b.lastNetSound || 0) > 6) { Sound.bounce(v); b.lastNetSound = tickCount; }
            emit(b.x, b.y, Math.min(8, v | 0), { color: ['#ffffff', 'rgba(255,255,255,0.6)'], speed: 2, life: 14, size: 2, gravity: 0.1 });
        }

""")

# =====================================================================
#  BOTS
# =====================================================================
P.sub("//  a couple of seconds ahead for every lean/charge (and dig), then picks the best.",
      "//  a couple of seconds ahead for every lean/charge (and a short walk), then picks the best.\n        //  In the air they spike balls that are high and in front of them.")
P.sub("""            easy:   { react: 40, noise: 500, blunder: 0.3,  charges: [1, 15, 30, 45, 60] },
            normal: { react: 16, noise: 150, blunder: 0.08, charges: [1, 5, 10, 15, 20, 26, 32, 40, 48, 56, 60] },
            hard:   { react: 3,  noise: 12,  blunder: 0,    charges: [1, 4, 8, 12, 16, 20, 25, 30, 36, 42, 48, 54, 60] }""",
"""            easy:   { react: 40, noise: 500, blunder: 0.25, spike: 0.03, walks: [12, 30], charges: [1, 15, 30, 45, 60] },
            normal: { react: 16, noise: 150, blunder: 0.06, spike: 0.12, walks: [8, 20, 40], charges: [1, 5, 10, 15, 20, 26, 32, 40, 48, 56, 60] },
            hard:   { react: 3,  noise: 12,  blunder: 0,    spike: 0.4,  walks: [6, 14, 28, 48], charges: [1, 4, 8, 12, 16, 20, 25, 30, 36, 42, 48, 54, 60] }""")
P.sub("""            dst.playerNum = src.playerNum;
            dst.chargeAmount = 0; dst.isCharging = false;""",
"""            dst.playerNum = src.playerNum;
            dst.radius = src.radius; dst.gScale = src.gScale;
            dst.spikeT = src.spikeT || 0; dst.spikeUsed = !!src.spikeUsed;
            dst.chargeAmount = 0; dst.isCharging = false;""")
cut(P, "        // Which team a ball just scored for", "        let bots = [];",
"""        // Where a rally ends: 1 = point for Blue (the ball hit the floor on Red's side), 2 = point for Red, 0 = still in play
        function scoredFor(b) {
            if (b.y + b.radius < CONFIG.groundY - 1) return 0;
            return b.x < CONFIG.netX ? 2 : 1;
        }
        // Run one plan through the real physics: lean (while charging, or for `walk` frames on foot),
        // then jump after n frames of charge. Touch faults count against us too.
        function simulatePlan(p, ball, lean, n, walk = 0) {
            const me = sim.me, b = sim.ball;
            copyActor(me, p); copyActor(b, ball);
            const os = [];
            for (const q of players) {
                if (q === p) continue;
                const o = sim.others[os.length];
                copyActor(o, q);
                os.push(o);
            }
            me.isCharging = n > 0;
            const limit = !mode().noTouchLimit;
            let touches = ball.touchTeam === p.playerNum ? (ball.touchCount || 0) : 0, lastTouch = -99;
            let result = 0, touched = false, f = 0;
            simulating = true;
            for (; f < AI_HORIZON; f++) {
                if (n > 0 && f === n) me.releaseJump();
                const leanNow = (f <= n || f < walk) ? lean : 0;
                me.input.left = leanNow < 0;
                me.input.right = leanNow > 0;
                for (const o of os) o.update();
                me.update(); b.update();
                for (const o of os) resolveCollision(o, b);
                if (resolveCollision(me, b) > 0) {
                    if (f - lastTouch > TOUCH_GAP) touches++;
                    lastTouch = f;
                    touched = true;
                }
                for (const o of os) resolveCollision(o, me);
                courtCollide(me);
                for (const o of os) courtCollide(o);
                courtCollide(b);
                if (limit && touches > 3) { result = -1; break; }
                if ((b.x < CONFIG.netX ? 1 : 2) !== p.playerNum) touches = 0;   // it went over: a fresh count next time
                const g = scoredFor(b);
                if (g) { result = g === p.playerNum ? 1 : -1; break; }
            }
            simulating = false;
            return { result, touched, f, ballX: b.x, ballY: b.y, meX: me.x, jumped: n > 0 };
        }
        function scorePlan(r, p, support) {
            const team = p.playerNum;
            let s = 0;
            if (r.result === 1) s += 2000 - r.f * 4;          // we win the point
            else if (r.result === -1) {                        // we lose it, but still try to get there
                s -= 3000 - r.f * 4;
                s -= Math.abs(r.meX - r.ballX) * 1.5;
            } else {
                const theirs = team === 1 ? r.ballX > CONFIG.netX : r.ballX < CONFIG.netX;
                if (theirs) s += 300;                                          // sent over and still flying
                else {
                    s -= Math.abs(r.meX - r.ballX) * (support ? 0.35 : 0.9);    // still on our side: get under it
                    if (r.ballY < CONFIG.groundY - 160) s += 60;               // and keep it up
                }
            }
            s -= Math.abs(r.meX - p.startX) * (support ? 0.5 : 0.12);        // drift back towards our spot
            if (r.touched && r.result >= 0) s += support ? 10 : 30;
            if (r.jumped && !r.touched && r.result >= 0) s -= 80;   // a jump that doesn't reach the ball just leaves us stuck charging
            return s;
        }

        // The last time anyone touched any ball. Bots drop a plan made before the latest touch.
        const lastTouchAny = () => balls.reduce((m, b) => Math.max(m, b.lastTouchTick || -999), -999);

        class Bot {
            constructor(p, level) { this.p = p; this.level = level; this.reset(); }
            reset() { this.charging = false; this.walking = 0; this.frames = 0; this.target = 0; this.lean = 0; this.cooldown = 20; this.seen = -999; }
            start(lean, frames) {
                const p = this.p;
                this.lean = lean;
                this.target = Math.max(1, Math.min(60, frames));
                this.frames = 0;
                this.charging = true;
                this.seen = lastTouchAny();
                p.input.left = lean < 0;
                p.input.right = lean > 0;
                p.__ai = true; pressJump(p); p.__ai = false;
            }
            think() {
                const p = this.p;
                const L = AI_LEVELS[this.level] || AI_LEVELS.normal;
                const onGround = p.y + p.radius >= CONFIG.groundY - 2;
                // Someone hit the ball since we planned: the plan is stale, so drop it and think again
                if ((this.charging || this.walking > 0) && lastTouchAny() !== this.seen) {
                    if (this.charging) { p.isCharging = false; p.chargeAmount = 0; }
                    this.charging = false; this.walking = 0; this.cooldown = 0;
                    p.input.left = p.input.right = false;
                }
                // In the air: spike a ball that's high and just in front of us
                if (!onGround && !p.spikeUsed && controlsLive() && Math.random() < L.spike) {
                    const dir = p.playerNum === 1 ? 1 : -1;
                    for (const b of balls) {
                        const dx = (b.x - p.x) * dir, dy = b.y - p.y;
                        if (dx > -6 && dx < 64 && dy > -80 && dy < 6 && b.y < CONFIG.netTop - 10 && Math.abs(b.x - CONFIG.netX) < 320) {
                            p.__ai = true; spikeFor(p); p.__ai = false;
                            break;
                        }
                    }
                }
                if (this.walking > 0) {
                    p.input.left = this.lean < 0;
                    p.input.right = this.lean > 0;
                    if (--this.walking === 0) { p.input.left = p.input.right = false; this.cooldown = Math.max(2, L.react >> 2); }
                    return;
                }
                if (this.charging) {
                    p.input.left = this.lean < 0;
                    p.input.right = this.lean > 0;
                    if (!p.isCharging) { this.charging = false; return; }
                    this.frames++;
                    if (this.frames >= this.target) {
                        releaseFor(p);
                        this.charging = false;
                        this.lean = 0;
                        this.cooldown = Math.round(L.react * (0.5 + Math.random()));
                    }
                    return;
                }
                p.input.left = false;
                p.input.right = false;
                if (!onGround || !controlsLive()) return;
                if (this.cooldown > 0) { this.cooldown--; return; }

                const team = p.playerNum;
                // Focus on the ball that matters most: on our side, close, and low
                let ball = balls[0], best = Infinity;
                for (const bl of balls) {
                    const ours = (bl.x < CONFIG.netX ? 1 : 2) === team;
                    const s = Math.hypot(bl.x - p.x, bl.y - p.y) + (ours ? 0 : 400) - (CONFIG.groundY - bl.y) * 0.2;
                    if (s < best) { best = s; ball = bl; }
                }
                // In 2v2, whoever is further from the ball covers their own spot
                const myD = Math.hypot(ball.x - p.x, ball.y - p.y);
                const support = players.some(q => q !== p && q.playerNum === team && Math.hypot(ball.x - q.x, ball.y - q.y) < myD - 20);

                if (Math.random() < L.blunder) {
                    this.start([-1, 0, 1][(Math.random() * 3) | 0], L.charges[(Math.random() * L.charges.length) | 0]);
                    return;
                }

                const noise = () => (Math.random() * 2 - 1) * L.noise;
                let bestScore = scorePlan(simulatePlan(p, ball, 0, 0), p, support) + noise();
                let bestLean = 0, bestN = 0, bestWalk = 0;
                for (const lean of [-1, 1]) {
                    for (const w of L.walks) {
                        const sc = scorePlan(simulatePlan(p, ball, lean, 0, w), p, support) + noise();
                        if (sc > bestScore) { bestScore = sc; bestLean = lean; bestN = 0; bestWalk = w; }
                    }
                }
                for (const lean of [-1, 0, 1]) {
                    for (const n of L.charges) {
                        const sc = scorePlan(simulatePlan(p, ball, lean, n), p, support) + noise();
                        if (sc > bestScore) { bestScore = sc; bestLean = lean; bestN = n; bestWalk = 0; }
                    }
                }
                if (bestN > 0) this.start(bestLean, bestN);
                else if (bestWalk > 0) { this.walking = bestWalk; this.lean = bestLean; this.seen = lastTouchAny(); }
                else this.cooldown = Math.max(6, L.react);
            }
        }
""")

# =====================================================================
#  FLOW: serving, points, win by 2
# =====================================================================
P.sub("""                if (overtime) text = 'OVERTIME · NEXT GOAL WINS';""", """                if (overtime) text = 'OVERTIME · NEXT POINT WINS';""")
P.sub("""                text = (m.tag ? m.tag + ' · ' : '') + 'FIRST TO ' + settings.target;""",
      """                text = (m.tag ? m.tag + ' · ' : '') + 'FIRST TO ' + settings.target + ' · WIN BY 2';""")
P.sub("""        function resetPositions() {
            for (const p of players) p.reset();
            balls.forEach(b => b.reset());
            AI.reset();
            lockFrames = 0; lockBall = null; lastLockSec = -1; duel = null;
        }""",
"""        // A team's players, back row first (the back player serves first in 2v2)
        function teamPlayers(t) {
            return players.filter(p => p.playerNum === t).sort((a, b) => Math.abs(b.startX - CONFIG.netX) - Math.abs(a.startX - CONFIG.netX));
        }
        // The serve: the ball drops onto the server's head. In Multi-Ball the second ball drops on the other side.
        function placeServe() {
            balls.forEach((b, i) => {
                const t = i === 0 ? servingTeam : (servingTeam === 1 ? 2 : 1);
                const tp = teamPlayers(t);
                const s = tp[(i === 0 ? serverIdx[t] : 0) % tp.length];
                b.startX = s.startX + (t === 1 ? 4 : -4);
                b.startY = CONFIG.groundY - 260;
                b.reset();
                b.touchTeam = 0; b.touchCount = 0; b.hits = 0; b.lastToucher = null; b.lastTouchTick = -999;
                b.lastSpike = -999; b.lastSpikeTeam = 0;
                b.side = b.x < CONFIG.netX ? 1 : 2;
            });
        }
        // What the ref calls before a serve
        function serveCall() {
            if (mode().kind !== 'goals') return 'READY';
            const t = targetGoals(), a = scores[1], b = scores[2];
            if (a >= t - 1 && a === b) return 'DEUCE';
            if ((a >= t - 1 && a > b) || (b >= t - 1 && b > a)) return 'MATCH POINT';
            return 'READY';
        }

        function resetPositions() {
            for (const p of players) p.reset();
            placeServe();
            AI.reset();
            pendingFault = null;
        }""")
P.sub("""            if (short) showBanner('READY', '', '#ffffff', 70, true);""",
      """            if (short) showBanner(serveCall(), `${playerName(servingTeam)} to serve`, '#ffffff', 70, true);""")
P.sub("""            CONFIG.fieldW = settings.field === 'long' ? 2048 : 1024;
            buildBackground();
            buildBalls(m.balls || 1);
            layoutTeams();""",
"""            buildBackground();
            buildBalls(m.balls || 1);
            layoutTeams();
            servingTeam = Math.random() < 0.5 ? 1 : 2;   // coin toss for the first serve
            serverIdx = { 1: 0, 2: 0 };""")
cut(P, "        function checkGoals() {", "        function showGameOver() {",
"""        // A rally ends when a ball touches the floor: the point goes to the other side
        function checkGoals() {
            for (const ball of balls) {
                if (ball.y + ball.radius >= CONFIG.groundY - 1) {
                    goalScored(ball.x < CONFIG.netX ? 2 : 1, ball, 'floor');
                    return true;
                }
            }
            return false;
        }

        function goalScored(side, ball, why = 'floor') {
            scores[side]++;
            setScoreUI(side);
            const kind = mode().kind, other = side === 1 ? 2 : 1;
            matchOver = kind === 'endless' ? false
                : kind === 'time' ? overtime
                : (scores[side] >= targetGoals() && scores[side] - scores[other] >= 2);   // win by 2
            streak = side === lastScorer ? streak + 1 : 1;
            lastScorer = side;
            const ace = why === 'floor' && side === servingTeam && ball.hits === 1;
            const kill = why === 'floor' && tickCount - ball.lastSpike < 90 && ball.lastSpikeTeam === side;
            if (side !== servingTeam) { servingTeam = side; serverIdx[side]++; }   // side-out: winners serve, next player up
            state = 'GOAL';
            goalTimer = 120;
            flash = why === 'floor' ? 0.4 : 0.2;
            shake = kill ? 12 : 8;
            Sound.goal();
            if (why === 'floor') {
                const pal = curBall().goal || [TEAM[side], '#ffffff', '#f1c40f'];
                emit(ball.x, CONFIG.groundY - 4, 60, { color: pal, speed: 7, angle: -Math.PI / 2, spread: Math.PI * 0.9, life: 60, size: 5, gravity: 0.2, drag: 0.96, confetti: true });
                emit(ball.x, CONFIG.groundY, 24, { color: groundDustColor(), speed: 4, angle: -Math.PI / 2, spread: Math.PI * 0.8, life: 30, size: 4, gravity: 0.2 });
            } else {
                Sound.whistle();
            }
            const title = why === 'touches' ? '4 TOUCHES' : ace ? 'ACE!' : kill ? 'SPIKE!' : 'POINT!';
            const sub = why === 'touches' ? `Point to ${playerName(side)}` : `${playerName(side)} scores` + (streak >= 2 ? ` · ${streak} in a row` : '');
            showBanner(title, sub, TEAM[side], 115, why === 'touches');
        }

""")
cut(P, SEP + "        //  DEADLOCK -> DUEL\n", SEP + "        //  SIMULATION")

# =====================================================================
#  SIMULATION STEP
# =====================================================================
P.sub("""            for (const b of balls) {
                for (const p of players) { const h = resolveCollision(p, b); if (h > 0) onKick(p, b, h); }
            }""",
"""            for (const b of balls) {
                for (const p of players) {
                    const h = resolveCollision(p, b);
                    if (h > 0) {
                        onKick(p, b, h);
                        registerTouch(p, b);
                        if (spikeHit(p, b)) onSpikeHit(p, b);
                    }
                }
            }""")
P.sub("""            for (let i = 0; i < balls.length; i++) {
                for (let j = i + 1; j < balls.length; j++) resolveCollision(balls[i], balls[j]);
            }
""",
"""            for (let i = 0; i < balls.length; i++) {
                for (let j = i + 1; j < balls.length; j++) resolveCollision(balls[i], balls[j]);
            }
            for (const p of players) courtCollide(p);
            for (const b of balls) {
                const hn = courtCollide(b);
                if (hn > 2.5) onNetHit(b, hn);
                const side = b.x < CONFIG.netX ? 1 : 2;   // crossing the net starts a fresh touch count
                if (side !== b.side) { b.side = side; b.touchTeam = 0; b.touchCount = 0; }
            }
""")
P.sub("""                if (p.digCD > 0) p.digCD--;
                if (p.digAnim > 0) p.digAnim--;
                if (p.digCharging && p.digCharge < DIG_MAX && p.y + p.radius >= CONFIG.groundY - 2) {
                    p.digCharge++;
                    if (p.digCharge === DIG_MAX && !p.isBot) Sound.digFull();
                    if (tickCount % 5 === 0) emit(p.x + (Math.random() - 0.5) * 30, CONFIG.groundY - 1, 1, { color: groundDustColor(), speed: 1.4, angle: -Math.PI / 2, spread: 1, life: 18, size: 2.2, gravity: 0.1 });
                }
""",
"""                if (p.digAnim > 0) p.digAnim--;
""")
P.sub("""                            showBanner(String(sec), '', '#ffffff', 60);""",
      """                            showBanner(String(sec), `${playerName(servingTeam)} serves first`, '#ffffff', 60);""")
P.sub("""                    if (checkGoals()) break;
                    updateDeadlock();
                    if (state === 'DUEL') break;""",
"""                    if (pendingFault) { const f = pendingFault; pendingFault = null; goalScored(f.team, f.ball, 'touches'); break; }
                    if (checkGoals()) break;""")
P.sub("showBanner('OVERTIME', 'Next goal wins', '#f1c40f', 120);", "showBanner('OVERTIME', 'Next point wins', '#f1c40f', 120);")
cut(P, "                case 'DUEL':\n", "                case 'GOAL':\n")

# =====================================================================
#  RENDERING
# =====================================================================
cut(P, "            // Goals (same rectangles as before)\n", "        // ---------- Player drawing ----------",
"""            // Attack lines
            g.fillStyle = A.line;
            for (const x of [MID - 180, MID + 180]) g.fillRect(x - 2, GY, 4, 10);

            // Net: a post with a mesh band under the tape (the ball bounces off the same shape, see courtCollide)
            const NX = CONFIG.netX, NT = CONFIG.netTop, band = 70, bw = 9;
            g.fillStyle = 'rgba(0,0,0,0.25)';
            g.beginPath(); g.ellipse(NX, GY + 3, 22, 4, 0, 0, Math.PI * 2); g.fill();
            g.fillStyle = 'rgba(0,0,0,0.22)';
            g.fillRect(NX - bw, NT, bw * 2, band);
            g.strokeStyle = A.net; g.lineWidth = 1;
            for (let x = NX - bw; x <= NX + bw + 0.1; x += 6) { g.beginPath(); g.moveTo(x, NT); g.lineTo(x, NT + band); g.stroke(); }
            for (let y = NT; y <= NT + band; y += 6) { g.beginPath(); g.moveTo(NX - bw, y); g.lineTo(NX + bw, y); g.stroke(); }
            g.strokeStyle = A.post; g.lineWidth = 6; g.lineCap = 'round';
            if (A.ground === 'neon') { g.shadowBlur = 14; g.shadowColor = A.post; }
            g.beginPath(); g.moveTo(NX, GY); g.lineTo(NX, NT + 2); g.stroke();
            g.shadowBlur = 0; g.lineCap = 'butt';
            g.fillStyle = '#ffffff';
            g.fillRect(NX - bw - 3, NT - 4, bw * 2 + 6, 7);
            g.fillStyle = 'rgba(0,0,0,0.2)';
            g.fillRect(NX - bw - 3, NT + 1, bw * 2 + 6, 2);
        }

""")
P.sub("""            const digK = Math.max((p.digAnim || 0) / 12, (p.digCharge || 0) / DIG_MAX * 0.7);""",
      """            const digK = (p.digAnim || 0) / 12;   // spike squash""")
cut(P, "        function drawDigMeters() {", "        function easeOutBack(",
"""        // Touch counter for the side that has the ball (hidden when there's no limit)
        function drawTouches() {
            if (mode().noTouchLimit || (state !== 'PLAYING' && state !== 'GOAL')) return;
            const b = balls[0];
            if (!b || !b.touchTeam || !b.touchCount) return;
            const t = b.touchTeam;
            const cx = t === 1 ? CONFIG.netX / 2 : (CONFIG.netX + CONFIG.fieldW) / 2, y = CONFIG.groundY + 42;
            ctx.save();
            ctx.fillStyle = 'rgba(0,0,0,0.5)';
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(cx - 62, y - 13, 124, 26, 13); else ctx.rect(cx - 62, y - 13, 124, 26);
            ctx.fill();
            ctx.font = '800 11px Segoe UI, Roboto, sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillStyle = '#ffffff';
            ctx.fillText('TOUCHES', cx - 22, y + 1);
            for (let i = 0; i < 3; i++) {
                const x = cx + 18 + i * 14;
                ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2);
                if (i < b.touchCount) { ctx.fillStyle = b.touchCount >= 3 ? '#f1c40f' : TEAM[t]; ctx.fill(); }
                else { ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1.5; ctx.stroke(); }
            }
            ctx.restore();
        }

""")
P.sub("""                drawMarkers();
                drawDigMeters();
                drawParticles();
                drawOffscreen();
                drawDeadlockTimer();
                ctx.restore();
                drawSideArrows();
            }
            ctx.restore();
            if (state !== 'MENU') drawMinimap();
            if (flash > 0) { ctx.fillStyle = `rgba(255,255,255,${flash})`; ctx.fillRect(0, 0, W, H); }
            if (state !== 'MENU') { drawDuel(); drawBanner(); }""",
"""                drawMarkers();
                drawTouches();
                drawParticles();
                drawOffscreen();
                ctx.restore();
            }
            ctx.restore();
            if (flash > 0) { ctx.fillStyle = `rgba(255,255,255,${flash})`; ctx.fillRect(0, 0, W, H); }
            if (state !== 'MENU') drawBanner();""")
P.sub("""                g.strokeStyle = A.post; g.lineWidth = 3; g.beginPath(); g.moveTo(8, gy); g.lineTo(8, gy - 26); g.lineTo(22, gy - 26); g.stroke();""",
      """                g.strokeStyle = A.post; g.lineWidth = 3; g.beginPath(); g.moveTo(THUMB / 2, gy); g.lineTo(THUMB / 2, gy - 22); g.stroke();
                g.fillStyle = '#ffffff'; g.fillRect(THUMB / 2 - 5, gy - 24, 10, 3);""")

# =====================================================================
#  MENU
# =====================================================================
P.sub("""            buildChips($('field-chips'), FIELDS, it => it.id === settings.field, it => { settings.field = it.id; applyFieldSetting(); });\n""", "")
P.sub("`${n} goals`", "`${n} points`", count=2)
P.sub("""<b>${l}</b> <b>${r}</b> lean · <b>${d}</b> dig`;""", """<b>${l}</b> <b>${r}</b> lean · <b>${d}</b> spike`;""")
P.sub("""                    ? 'Hold &amp; release <b>W</b> or <b>↑</b> to jump<br><b>A</b> <b>D</b> or <b>←</b> <b>→</b> lean · <b>S</b> or <b>↓</b> dig'
                    : 'Hold &amp; release <b>W</b> to jump<br><b>A</b> <b>D</b> lean · <b>S</b> dig';""",
"""                    ? 'Hold &amp; release <b>W</b> or <b>↑</b> to jump<br><b>A</b> <b>D</b> or <b>←</b> <b>→</b> lean · <b>S</b> or <b>↓</b> spike'
                    : 'Hold &amp; release <b>W</b> to jump<br><b>A</b> <b>D</b> lean · <b>S</b> spike (in the air)';""")
P.sub("""                $('p2-keys').innerHTML = 'Hold &amp; release <b>↑</b> to jump<br><b>←</b> <b>→</b> lean · <b>↓</b> dig';""",
      """                $('p2-keys').innerHTML = 'Hold &amp; release <b>↑</b> to jump<br><b>←</b> <b>→</b> lean · <b>↓</b> spike (in the air)';""")

# =====================================================================
#  ONLINE
# =====================================================================
P.sub("const NET_STATES = ['COUNTDOWN', 'PLAYING', 'GOAL', 'DUEL', 'GAMEOVER'];", "const NET_STATES = ['COUNTDOWN', 'PLAYING', 'GOAL', 'GAMEOVER'];")
P.sub("""            CONFIG.fieldW = settings.field === 'long' ? 2048 : 1024;
            if (wasPlaying) buildBackground();""", """            if (wasPlaying) buildBackground();""")
P.sub("""            if (cur.j && !prev.j) { if (state === 'DUEL') duelTap(p.playerNum); else pressJump(p); }""",
      """            if (cur.j && !prev.j) pressJump(p);""")
P.sub("""            if (cur.d && !prev.d) startDigCharge(p);
            else if (!cur.d && prev.d) releaseDig(p);""",
"""            if (cur.d && !prev.d) spikeFor(p);""")
P.sub("""                sh: r2(shake), fl: r2(flash), lk: lockFrames, lb: lockBall ? balls.indexOf(lockBall) : -1,
                du: duel ? [r2(duel.v), duel.frames, duel.intro, duel.taps[1], duel.taps[2]] : null,""",
"""                sh: r2(shake), fl: r2(flash),""")
P.sub("""                b: balls.map(b => [r2(b.x), r2(b.y), r2(b.vx), r2(b.vy), r2(b.spin)]),""",
      """                b: balls.map(b => [r2(b.x), r2(b.y), r2(b.vx), r2(b.vy), r2(b.spin), b.touchTeam | 0, b.touchCount | 0]),""")
P.sub("""            lockFrames = s.lk | 0;
            lockBall = s.lb >= 0 ? (balls[s.lb] || null) : null;
            duel = Array.isArray(s.du) ? { v: +s.du[0] || 0, frames: s.du[1] | 0, intro: s.du[2] | 0, taps: { 1: s.du[3] | 0, 2: s.du[4] | 0 } } : null;
""", "")
P.sub("""                bl.vx = A[2]; bl.vy = A[3]; bl.spin = L(A[4], B[4]);""",
      """                bl.vx = A[2]; bl.vy = A[3]; bl.spin = L(A[4], B[4]);
                const D = k < 0.5 ? A : B;
                bl.touchTeam = D[5] | 0; bl.touchCount = D[6] | 0;""")
P.sub("""            if (idx < 0 || !Array.isArray(A) || state === 'DUEL') { net.pred = null; return; }""",
      """            if (idx < 0 || !Array.isArray(A)) { net.pred = null; return; }""")
P.sub("""            if (ty + p.radius > CONFIG.groundY) ty = CONFIG.groundY - p.radius;""",
      """            if (ty + p.radius > CONFIG.groundY) ty = CONFIG.groundY - p.radius;
            if (p.playerNum === 1) tx = Math.min(tx, CONFIG.netX - CONFIG.netHalf - p.radius);   // never draw ourselves through the net
            else tx = Math.max(tx, CONFIG.netX + CONFIG.netHalf + p.radius);""")
P.sub("""                buildChips($('ol-field-chips'), FIELDS, it => it.id === settings.field, it => { settings.field = it.id; resync(); });\n""", "")
P.sub("""[m.name + (len ? ` · ${len}` : ''), settings.field === 'long' ? 'Long field' : 'Standard field', two ? '2v2' : '1v1',""",
      """[m.name + (len ? ` · ${len}` : ''), two ? '2v2' : '1v1',""")

P.sub("""            let tx = A[0] + A[3] * lead + (grounded ? lean * 0.15 * lead * lead / 4 : 0);""",
      """            let tx = A[0] + A[3] * lead + lean * 0.6 * (grounded ? WALK_ACCEL * 0.5 : AIR_ACCEL) * lead * lead / 2;   // walking and air steering""")

if TEST:
    P.sub("""            if (side !== servingTeam) { servingTeam = side; serverIdx[side]++; }   // side-out: winners serve, next player up""",
          """            if (window.__wv) __wv.log.push({ side, server: servingTeam, why, ace, kill, hits: ball.hits, x: Math.round(ball.x), lastToucher: ball.lastToucher ? ball.lastToucher.playerNum : 0 });
            if (side !== servingTeam) { servingTeam = side; serverIdx[side]++; }   // side-out: winners serve, next player up""")
    P.sub("""        fit();
        buildBackground();
        refreshMenu();""",
"""        // TEST BUILD ONLY: handle for automated play-testing
        window.__wv = {
            get players() { return players; }, get balls() { return balls; }, get state() { return state; },
            get scores() { return scores; }, get servingTeam() { return servingTeam; }, settings, startMatch, CONFIG, Actor,
            cpuVsCpu(level) { const b = new Bot(p1, level); bots.push(b); p1.isBot = true; },
            log: [],
        };
        fit();
        buildBackground();
        refreshMenu();""")

# Leftover soccer words that must not survive
for word in ['duel', 'DUEL', 'lockBall', 'DIG_MAX', 'startDigCharge', 'releaseDig', 'goalWidth', 'goalHeight', 'drawMinimap', 'drawSideArrows', 'applyFieldSetting', "'field-chips'"]:
    body = P.s[P.s.index('    <script>\n    (() => {'):]
    if word in body:
        i = body.index(word)
        raise SystemExit(f'leftover "{word}": ...{body[max(0, i-200):i+100]}...')

open(out, 'w', encoding='utf-8').write(P.s)
print(f'{P.n} patches applied -> {out}')
