"""Wobble Clash v2, part 2: comic-book art. Fighters get a skeleton (head, torso, two-part arms and legs)
posed per state and per attack, drawn with thick ink outlines; comic hit sparks and sound-effect words."""
p='clash_template.html'; s=open(p).read()
def sub(a,b,n=1):
    global s
    assert s.count(a)==n, (s.count(a), a[:80]); s=s.replace(a,b)
def cut(a, b, new):
    global s
    i = s.index(a); j = s.index(b, i); assert s.count(a) == 1
    s = s[:i] + new + s[j:]

# ---------- which limb throws each attack ----------
for k, limb in [('jab', 'punch'), ('ftilt', 'kick'), ('utilt', 'punch'), ('dtilt', 'kick'), ('dash', 'kick'), ('fsmash', 'punch'),
                ('usmash', 'both'), ('dsmash', 'split'), ('nair', 'star'), ('fair', 'both'), ('bair', 'kickB'), ('uair', 'kick'),
                ('dair', 'stomp'), ('grab', 'both'), ('ledgeatk', 'kick'), ('getup', 'star')]:
    import re
    pat = re.compile(r"(\n            " + k + r":\s*\{ )f:")
    assert len(pat.findall(s)) == 1, k
    s = pat.sub(lambda mm: mm.group(1) + f"limb: '{limb}', f:", s)
for name, limb in [("'Pop Shot', f: 30", "limb: 'point', act: [7, 14], "), ("'Shoulder Rush', f: 36", "limb: 'shoulder', "), ("'Wobble Rocket', f: 40", "limb: 'up', "),
                   ("'Ground Pound', f: 999", "limb: 'stomp', "), ("'Boing Lob', f: 38", "limb: 'point', act: [11, 18], "), ("'Brick Bash', f: 48", "limb: 'punch', "),
                   ("'Spin Lift', f: 46", "limb: 'star', "), ("'Quake Stomp', f: 999", "limb: 'stomp', "), ("'Zap', f: 18", "limb: 'point', act: [3, 8], "),
                   ("'Dive Kick', f: 32", "limb: 'kick', "), ("'Zip Dash', f: 34", "limb: 'tuck', "), ("'Counter', f: 40", "limb: 'guard', "),
                   ("'Bubble', f: 32", "limb: 'cast', act: [9, 16], "), ("'Gust', f: 38", "limb: 'cast', "), ("'Big Bounce', f: 26", "limb: 'up', "), ("'Balloon', f: 52", "limb: 'star', ")]:
    sub("{ name: " + name, "{ " + limb + "name: " + name)

# ---------- fighter state for art ----------
sub("i, slot, F, id: slot.fighter, moves:", "i, slot, F, id: slot.fighter, alt: slot.alt | 0, runPhase: 0, moves:")
sub("            if (f.spin > 0) { f.spin = Math.max(0, f.spin - 0.06); }",
    "            if (f.state === 'run') f.runPhase += Math.abs(f.vx) * 0.075 + 0.02;\n            if (f.spin > 0) { f.spin = Math.max(0, f.spin - 0.06); }")
# the whole-body lean is smaller now that limbs show the attack
sub("if (p === 'fwd') return f.face * 0.35 * k;\n            if (p === 'back') return -f.face * 0.4 * k;", "if (p === 'fwd') return f.face * 0.12 * k;\n            if (p === 'back') return -f.face * 0.12 * k;")
sub("const lean = f.state === 'run' ? f.face * 0.18 :", "const lean = f.state === 'run' ? f.face * 0.06 :")
# same fighter + same colour for two players: give the later one the next colour
sub("            fighters = active.map(({ s, i }) => makeFighter(s, i));", """            fighters = active.map(({ s, i }) => makeFighter(s, i));
            fighters.forEach((f, k) => { while (fighters.slice(0, k).some(o => o.id === f.id && o.alt === f.alt)) f.alt = (f.alt + 1) % 4; });""")

# ---------- the art ----------
ART = r"""        // ---------- Fighters: comic-book brawlers on a little skeleton ----------
        // Every fighter is a head, a torso and two-part arms and legs, drawn with thick ink outlines.
        // Poses come from the fighter's state; attacks swing the right limb toward the hitbox.
        const INK = '#15151c';
        const LOOKS = {   // sizes in units of the fighter's radius; alts are [name, main, second, skin, hair]
            bumper: { head: 0.5, torso: 0.86, thigh: 0.66, shin: 0.62, upper: 0.54, fore: 0.5, limb: 0.27, hand: 0.25, boot: 0.27, style: 'bumper',
                      alts: [['Red', '#e63946', '#1d3557', '#ffd2a1', '#3b2416'], ['Blue', '#1e88e5', '#263238', '#f1c27d', '#f9a825'], ['Green', '#2e9e4f', '#4e342e', '#8d5524', '#111111'], ['Pink', '#ec407a', '#4a148c', '#ffe0bd', '#ffffff']] },
            brick:  { head: 0.42, torso: 1.22, thigh: 0.6, shin: 0.56, upper: 0.62, fore: 0.56, limb: 0.37, hand: 0.38, boot: 0.36, style: 'brick', square: true,
                      alts: [['Orange', '#ef6c00', '#37474f', '#e0ac69', '#3e2723'], ['Steel', '#607d8b', '#212121', '#c68642', '#bdbdbd'], ['Lime', '#7cb342', '#33691e', '#ffcc80', '#5d4037'], ['Crimson', '#b71c1c', '#ffb300', '#8d5524', '#111111']] },
            zip:    { head: 0.44, torso: 0.62, thigh: 0.78, shin: 0.74, upper: 0.5, fore: 0.48, limb: 0.22, hand: 0.2, boot: 0.24, style: 'zip',
                      alts: [['Volt', '#fdd835', '#00838f', '#ffd2a1', '#00bcd4'], ['Mint', '#26c6da', '#ff7043', '#f1c27d', '#ff7043'], ['Shadow', '#455a64', '#e53935', '#c68642', '#e53935'], ['Bubblegum', '#f48fb1', '#7e57c2', '#ffe0bd', '#7e57c2']] },
            drift:  { head: 0.54, torso: 1.05, thigh: 0.5, shin: 0.48, upper: 0.5, fore: 0.46, limb: 0.25, hand: 0.24, boot: 0.26, style: 'drift', robe: true,
                      alts: [['Violet', '#7e57c2', '#ffd54f', '#ffe0bd', '#ede7f6'], ['Sea', '#00897b', '#80deea', '#f1c27d', '#e0f2f1'], ['Ember', '#d84315', '#ffcc80', '#c68642', '#fff3e0'], ['Midnight', '#283593', '#90caf9', '#8d5524', '#e8eaf6']] }
        };
        const shadeHex = (hex, k) => { const n = parseInt(hex.slice(1), 16); return `rgb(${[n >> 16, (n >> 8) & 255, n & 255].map(v => Math.max(0, Math.min(255, Math.round(v * k)))).join(',')})`; };
        const lerp = (a, b, k) => a + (b - a) * k;
        const ease = (k) => k * k * (3 - 2 * k);
        function rigOf(f) {
            const L = LOOKS[f.id], r = f.r;
            const legLen = (L.thigh + L.shin) * r, headR = L.head * r, headY = -f.head + headR;
            return { L, headR, headY, shY: headY + headR * 0.92, hipY: f.foot - legLen * 0.96,
                     thigh: L.thigh * r, shin: L.shin * r, upper: L.upper * r, fore: L.fore * r };
        }
        // Two-bone IK. Angles are measured from straight down, positive toward the front.
        // bend +1 = elbow (joint swings back), -1 = knee (joint swings forward).
        function ik(rx, ry, tx, ty, L1, L2, bend) {
            let dx = tx - rx, dy = ty - ry, d = Math.hypot(dx, dy);
            const max = (L1 + L2) * 0.995;
            if (d > max) { dx *= max / d; dy *= max / d; d = max; }
            d = Math.max(d, Math.abs(L1 - L2) + 0.5);
            const base = Math.atan2(dx, dy);
            const alpha = Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))));
            const beta = Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2))));
            return [base - bend * alpha, bend * (Math.PI - beta)];
        }
        const mixA = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];

        function poseOf(f, c) {
            const R = rigOf(f), r = f.r, st = f.state;
            const P = { lean: 0, hipDY: 0, head: 0, aF: [0.95, 1.55], aB: [0.55, 1.65], lF: [0.15, -0.2], lB: [-0.1, -0.15], eyes: 'open', brow: 0, mouth: 'smile', tuck: 0 };
            const hipY = () => R.hipY + P.hipDY;
            const plant = (fx, bx) => { P.lF = ik(0, hipY(), fx * r, f.foot, R.thigh, R.shin, -1); P.lB = ik(0, hipY(), bx * r, f.foot, R.thigh, R.shin, -1); };
            const shoulder = () => { const Lt = R.hipY - R.shY; return { x: Math.sin(P.lean) * Lt, y: hipY() - Math.cos(P.lean) * Lt }; };
            const vy = (f.vy || 0) + (f.lvy || 0), vx = (f.vx || 0) + (f.lvx || 0);
            const grounded = f.grounded !== false;
            const stand = () => { P.hipDY = Math.sin(c * 0.07 + (f.i || 0)) * 0.025 * r; plant(0.3, -0.26); P.aF = [0.95 + Math.sin(c * 0.07) * 0.06, 1.55]; P.aB = [0.55, 1.65]; };
            const airPose = () => {
                if (f.fastfall) { P.aF = [2.95, 0.1]; P.aB = [2.8, 0.15]; P.lF = [0.08, -0.05]; P.lB = [-0.08, -0.05]; }
                else if (vy < -1) { P.lF = [1.35, -1.95]; P.lB = [0.55, -1.35]; P.aF = [2.3, 0.6]; P.aB = [-0.5, 0.9]; }
                else { P.lF = [0.5, -0.75]; P.lB = [-0.15, -0.5]; P.aF = [2.25, 0.55]; P.aB = [1.9, 0.6]; }
            };
            switch (st) {
                case 'run': {
                    const k = Math.min(1, Math.abs(vx) / (f.F ? f.F.run : 5)), ph = f.runPhase || 0, stride = 0.5 * k;
                    P.lean = 0.24 * k; P.hipDY = (0.05 - Math.abs(Math.cos(ph)) * 0.07 * k) * r;
                    P.lF = ik(0, hipY(), Math.sin(ph) * stride * r, f.foot - Math.max(0, Math.cos(ph)) * 0.4 * k * r, R.thigh, R.shin, -1);
                    P.lB = ik(0, hipY(), -Math.sin(ph) * stride * r, f.foot - Math.max(0, -Math.cos(ph)) * 0.4 * k * r, R.thigh, R.shin, -1);
                    P.aF = [0.35 - Math.sin(ph) * 1.0 * k, 1.5]; P.aB = [0.35 + Math.sin(ph) * 1.0 * k, 1.5];
                    break;
                }
                case 'crouch': P.hipDY = 0.42 * r; plant(0.4, -0.34); P.aF = [1.15, 1.35]; P.aB = [0.75, 1.5]; P.lean = 0.15; break;
                case 'jumpsquat': case 'land': case 'shielddrop': case 'ledgeclimb':
                    P.hipDY = 0.3 * r; plant(0.32, -0.28); P.aF = [-0.4, 0.5]; P.aB = [-0.6, 0.5]; P.lean = 0.12; break;
                case 'shield': P.hipDY = 0.15 * r; plant(0.32, -0.3); P.aF = [1.45, 1.95]; P.aB = [1.25, 2.05]; P.brow = 1; P.mouth = 'flat'; break;
                case 'dizzy': plant(0.2, -0.2); P.aF = [0.15, 0.35]; P.aB = [-0.1, 0.3]; P.head = Math.sin(c * 0.2) * 0.3; P.lean = Math.sin(c * 0.1) * 0.15; P.eyes = 'dizzy'; P.mouth = 'o'; break;
                case 'knockdown': P.aF = [0.4, 0.4]; P.aB = [0.2, 0.3]; P.eyes = 'hurt'; P.mouth = 'o'; break;
                case 'roll': case 'spotdodge': case 'airdodge':
                    P.lF = [1.75, -2.5]; P.lB = [1.45, -2.4]; P.aF = [1.3, 1.8]; P.aB = [1.1, 1.9]; P.eyes = 'closed'; P.mouth = 'flat'; P.tuck = 1;
                    if (st === 'spotdodge') { P.hipDY = 0.35 * r; plant(0.35, -0.35); P.tuck = 0; }
                    break;
                case 'hitstun': case 'grabbed':
                    P.aF = [2.6 + Math.sin(c * 0.5) * 0.25, 0.5]; P.aB = [2.0, 0.9]; P.lF = [0.85, -0.4]; P.lB = [-0.65, -0.3]; P.eyes = 'hurt'; P.mouth = 'o'; break;
                case 'helpless': P.aF = [2.9, 0.2]; P.aB = [2.7, 0.3]; P.lF = [0.25, -0.3]; P.lB = [0.05, -0.2]; P.eyes = 'tired'; P.mouth = 'o'; break;
                case 'ledge': {
                    const sh = shoulder(), tx = (f.hw || r) * 0.75, ty = -f.head * 0.65;
                    P.aF = ik(sh.x, sh.y, tx, ty, R.upper, R.fore, 1); P.aB = ik(sh.x, sh.y, tx - r * 0.25, ty, R.upper, R.fore, 1);
                    P.lF = [0.2, -0.35]; P.lB = [-0.15, -0.25]; P.mouth = 'flat'; break;
                }
                case 'holding': {
                    plant(0.3, -0.3); const sh = shoulder(), reach = (r + (f.holding ? f.holding.r : r)) * 0.8;
                    P.aF = ik(sh.x, sh.y, reach, -0.1 * r, R.upper, R.fore, 1); P.aB = ik(sh.x, sh.y, reach - r * 0.2, 0.1 * r, R.upper, R.fore, 1);
                    P.brow = 1; P.mouth = 'grit'; break;
                }
                case 'air': airPose(); break;
                case 'move': if (grounded) stand(); else airPose(); attackPose(f, P, R, shoulder); break;
                default: if (grounded) stand(); else airPose();
            }
            return P;
        }
        // Wind up, strike toward the hitbox, then ease back
        function attackPose(f, P, R, shoulder) {
            const m = f.move, r = f.r, t = f.mt, limb = m.limb || 'punch';
            if (!m._se) {
                const hs = (m.hits || []).filter(h => !h.wind || true);
                m._se = hs.length ? [Math.min(...hs.map(h => h.s)), Math.max(...hs.map(h => h.e))] : (m.act || [4, Math.max(6, Math.round(m.f * 0.5))]);
                if (m.pound) m._se = [10, 999];
            }
            const [s, e] = m._se;
            let wind = 0, act = 0;
            if (f.charging) wind = 1;
            else if (t < s) wind = ease(Math.min(1, t / Math.max(1, s - 1)));
            else if (t <= e) act = 1;
            else act = 1 - ease(Math.min(1, (t - e) / Math.max(1, m.f - e)));
            if (t > e) wind = 0;
            const k = Math.max(wind, act);
            const hits = m.hits || [], h = hits.find(q => t <= q.e) || hits[hits.length - 1];
            const tgt = h ? { x: h.x * r, y: h.y * r } : { x: 1.6 * r, y: -0.1 * r };
            const sh = shoulder(), hipY = R.hipY + P.hipDY;
            const armTo = (x, y) => ik(sh.x, sh.y, x, y, R.upper, R.fore, 1);
            const legTo = (x, y) => ik(0, hipY, x, y, R.thigh, R.shin, -1);
            P.brow = 1; P.mouth = act > 0.5 ? 'yell' : 'grit';
            if (m.pound) { if (t < 10) { P.lF = [1.75, -2.5]; P.lB = [1.45, -2.4]; P.aF = [2.6, 0.4]; P.aB = [2.4, 0.5]; } else { P.lF = [0.15, -0.05]; P.lB = [-0.15, -0.05]; P.aF = [2.9, 0.2]; P.aB = [2.7, 0.2]; } return; }
            switch (limb) {
                case 'punch': P.aF = mixA(mixA(P.aF, [-0.8, 2.2], wind), armTo(tgt.x, tgt.y), act); P.aB = mixA(P.aB, [1.4, 1.9], k); P.lean += 0.25 * act - 0.1 * wind; break;
                case 'point': P.aF = mixA(mixA(P.aF, [0.2, 2.0], wind), armTo(1.8 * r, -0.15 * r), act); P.lean += 0.1 * act; break;
                case 'cast': { const a = armTo(1.7 * r, -0.1 * r); P.aF = mixA(mixA(P.aF, [-0.3, 1.9], wind), a, act); P.aB = mixA(mixA(P.aB, [-0.5, 1.9], wind), [a[0] - 0.15, a[1]], act); break; }
                case 'both': { const a = armTo(tgt.x, tgt.y); P.aF = mixA(mixA(P.aF, [-0.4, 2.0], wind), a, act); P.aB = mixA(mixA(P.aB, [-0.6, 2.0], wind), [a[0] - 0.2, a[1] + 0.1], act); P.lean += (tgt.y < -r ? -0.15 : 0.2) * act; break; }
                case 'kick': P.lF = mixA(mixA(P.lF, [1.4, -2.3], wind), legTo(tgt.x, tgt.y), act); P.aF = mixA(P.aF, [2.2, 0.6], k); P.aB = mixA(P.aB, [-0.9, 0.8], k); P.lean -= 0.25 * act; break;
                case 'kickB': P.lB = mixA(mixA(P.lB, [1.2, -2.3], wind), legTo(tgt.x, tgt.y), act); P.aF = mixA(P.aF, [1.6, 1.2], k); P.lean += 0.3 * act; break;
                case 'split': P.lF = mixA(P.lF, legTo(hits[0].x * r, hits[0].y * r), act); P.lB = mixA(P.lB, legTo(hits[1].x * r, hits[1].y * r), act); P.hipDY += 0.3 * r * k; P.aF = mixA(P.aF, [1.7, 0.3], act); P.aB = mixA(P.aB, [-1.7, -0.3], act); break;
                case 'stomp': P.lF = mixA(mixA(P.lF, [1.7, -2.4], wind), [0.15, -0.05], act); P.lB = mixA(mixA(P.lB, [1.4, -2.3], wind), [-0.15, -0.05], act); P.aF = mixA(P.aF, [2.6, 0.3], k); P.aB = mixA(P.aB, [2.4, 0.4], k); break;
                case 'star': P.aF = mixA(P.aF, [1.9, 0.15], k); P.aB = mixA(P.aB, [-1.9, -0.15], k); P.lF = mixA(P.lF, [0.9, -0.2], k); P.lB = mixA(P.lB, [-0.9, -0.2], k); break;
                case 'up': P.aF = mixA(P.aF, [2.95, 0.05], k); P.aB = mixA(P.aB, [2.8, 0.1], k); P.lF = mixA(P.lF, [0.1, -0.1], act); P.lB = mixA(P.lB, [-0.15, -0.3], act); break;
                case 'guard': P.aF = mixA(P.aF, [1.5, 2.25], k); P.aB = mixA(P.aB, [1.3, 2.35], k); break;
                case 'tuck': P.lF = mixA(P.lF, [1.75, -2.5], k); P.lB = mixA(P.lB, [1.45, -2.4], k); P.aF = mixA(P.aF, [2.0, 0.3], k); P.aB = mixA(P.aB, [1.7, 0.4], k); P.tuck = k; break;
                case 'shoulder': P.lean += 0.55 * k; P.aF = mixA(P.aF, [0.4, 2.3], k); P.aB = mixA(P.aB, [-0.6, 1.7], k); break;
            }
        }

        // Draw one two-part limb: outline pass, then colour; ends in a glove or a boot
        function drawLimb(g, x, y, a, L1, L2, w, c1, c2, endR, endC, foot, ow) {
            const kx = x + Math.sin(a[0]) * L1, ky = y + Math.cos(a[0]) * L1, a2 = a[0] + a[1];
            const ex = kx + Math.sin(a2) * L2, ey = ky + Math.cos(a2) * L2;
            g.lineCap = 'round'; g.lineJoin = 'round';
            g.strokeStyle = INK; g.lineWidth = w + ow * 2;
            g.beginPath(); g.moveTo(x, y); g.lineTo(kx, ky); g.lineTo(ex, ey); g.stroke();
            g.strokeStyle = c1; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(kx, ky); g.stroke();
            g.strokeStyle = c2; g.lineWidth = w * 0.92; g.beginPath(); g.moveTo(kx, ky); g.lineTo(ex, ey); g.stroke();
            g.fillStyle = endC; g.strokeStyle = INK; g.lineWidth = ow;
            g.beginPath();
            if (foot) { const px = Math.cos(a2), py = -Math.sin(a2); g.ellipse(ex + px * endR * 0.45, ey + py * endR * 0.45, endR * 1.15, endR * 0.72, -a2, 0, Math.PI * 2); }
            else g.arc(ex, ey, endR, 0, Math.PI * 2);
            g.fill(); g.stroke();
        }
        // Scarves, headbands, capes and ponytails trail behind with the wind of movement
        function trail(f, c, len) {
            const vx = ((f.vx || 0) + (f.lvx || 0)) * (f.face || 1), vy = (f.vy || 0) + (f.lvy || 0);
            const dx = -0.6 - Math.max(-1, Math.min(2.2, vx * 0.25)), dy = 0.55 - Math.max(-2, Math.min(2, vy * 0.18));
            const n = Math.hypot(dx, dy) || 1, pts = [];
            for (let i = 0; i <= 4; i++) { const w = Math.sin(c * 0.3 - i * 1.1) * len * 0.07 * i; pts.push([dx / n * len * i / 4 - dy / n * w, dy / n * len * i / 4 + dx / n * w]); }
            return pts;
        }
        function strokeTrail(g, x, y, pts, w, col, ow) {
            for (const pass of [0, 1]) {
                g.strokeStyle = pass ? col : INK; g.lineWidth = pass ? w : w + ow * 2; g.lineCap = 'round'; g.lineJoin = 'round';
                g.beginPath(); g.moveTo(x, y); for (const [px, py] of pts) g.lineTo(x + px, y + py); g.stroke();
            }
        }

        function drawFighter(g, f, c, opt = {}) {
            const L = LOOKS[f.id], R = rigOf(f), r = f.r;
            const [, main, second, skin, hair] = L.alts[f.alt || 0];
            const P = poseOf(f, c), ow = Math.max(1.5, r * 0.09);
            g.save();
            let sx = f.shakeT > 0 ? (Math.random() - 0.5) * 6 : 0;
            if (f.charging) sx += (Math.random() - 0.5) * 3;
            g.translate((f.x || 0) + sx, f.y || 0);
            let rot = f.angle || 0;
            if (f.state === 'hitstun' && f.tumble) rot += tick * 0.3 * ((f.lvx || 0) >= 0 ? 1 : -1);
            if (f.state === 'move' && f.move && f.move.limb === 'star' && !f.grounded) rot += f.mt * 0.35 * f.face;
            if (f.spin > 0 && f.state === 'air') rot += (1 - f.spin) * Math.PI * 2 * f.face;
            if (f.state === 'roll') rot += (26 - f.timer) * 0.25 * f.rollDir;
            if (f.state === 'airdodge') rot += (32 - f.timer) * 0.2 * f.face;
            if (f.state === 'knockdown') { g.translate(0, f.foot - r * 0.55); rot -= Math.PI / 2 * f.face; }
            if (P.tuck) g.translate(0, -r * 0.3 * P.tuck);
            g.rotate(rot);
            let kx = 1, ky = 1;
            if (f.squish) { kx += f.squish * 0.35; ky -= f.squish * 0.35; }
            if (f.puff) { kx *= 1 + f.puff * 0.45; ky *= 1 + f.puff * 0.45; }
            g.scale(kx * (f.face || 1), ky);
            const flicker = (f.intang > 0 && f.state !== 'ledge' && Math.floor(tick / 3) % 2) || opt.ghost;
            if (flicker) g.globalAlpha = 0.5;
            if (f.state === 'helpless') g.globalAlpha = 0.8;
            const ink = f.flashT > 0 ? '#ffffff' : f.charging && Math.floor(tick / 4) % 2 ? '#ffd23f' : INK;
            const old = INK_NOW; INK_NOW = ink;
            // skeleton positions
            const hip = { x: 0, y: R.hipY + P.hipDY }, Lt = R.hipY - R.shY;
            const sh = { x: hip.x + Math.sin(P.lean) * Lt, y: hip.y - Math.cos(P.lean) * Lt };
            const hd = { x: sh.x + Math.sin(P.lean + P.head) * R.headR * 0.92, y: sh.y - Math.cos(P.lean + P.head) * R.headR * 0.92 };
            const hr = R.headR, lw = L.limb * r, tw = L.torso * r;
            const back = (col) => shadeHex(col, 0.72);
            const boot = shadeHex(second, 0.55);
            // things that trail behind
            if (L.style === 'drift') {   // cape
                const pts = trail(f, c, r * 1.5);
                g.fillStyle = shadeHex(second, 0.85); g.strokeStyle = ink; g.lineWidth = ow;
                g.beginPath(); g.moveTo(sh.x + r * 0.3, sh.y);
                for (const [px, py] of pts) g.lineTo(sh.x - r * 0.1 + px, sh.y + py + r * 0.9 * (Math.abs(px) / (r * 1.5)));
                g.lineTo(hip.x - r * 0.3, hip.y + r * 0.3); g.closePath(); g.fill(); g.stroke();
            }
            if (L.style === 'zip') strokeTrail(g, sh.x, sh.y - r * 0.05, trail(f, c, r * 1.6), r * 0.22, main, ow);         // scarf
            if (L.style === 'zip') strokeTrail(g, hd.x - hr * 0.7, hd.y - hr * 0.45, trail(f, c + 7, r * 0.9), r * 0.2, hair, ow); // ponytail
            if (L.style === 'bumper') {    // headband tails
                const pts = trail(f, c, r * 0.9);
                strokeTrail(g, hd.x - hr * 0.85, hd.y - hr * 0.3, pts, r * 0.13, main, ow * 0.8);
                strokeTrail(g, hd.x - hr * 0.85, hd.y - hr * 0.3, pts.map(([x, y], i) => [x * 0.8, y * 0.8 + i * r * 0.06]), r * 0.11, main, ow * 0.8);
            }
            // back limbs
            drawLimb(g, hip.x - r * 0.08, hip.y, P.lB, R.thigh, R.shin, lw * 1.05, back(second), back(second), r * L.boot, back(boot), true, ow);
            if (L.robe) drawLimb(g, hip.x + r * 0.08, hip.y, P.lF, R.thigh, R.shin, lw * 1.05, second, second, r * L.boot, boot, true, ow);
            drawLimb(g, sh.x - r * 0.1, sh.y + r * 0.08, P.aB, R.upper, R.fore, lw, back(main), back(skin), r * L.hand, back(second), false, ow);
            // torso
            g.lineCap = 'round';
            if (L.robe) {
                g.save(); g.translate((sh.x + hip.x) / 2, (sh.y + hip.y) / 2 + r * 0.12); g.rotate(P.lean);
                g.beginPath(); g.moveTo(-tw * 0.32, -Lt * 0.62); g.quadraticCurveTo(-tw * 0.62, Lt * 0.2, -tw * 0.58, Lt * 0.62); g.lineTo(tw * 0.58, Lt * 0.62); g.quadraticCurveTo(tw * 0.62, Lt * 0.2, tw * 0.32, -Lt * 0.62); g.closePath();
                g.fillStyle = main; g.fill(); g.strokeStyle = ink; g.lineWidth = ow; g.stroke();
                g.fillStyle = second; g.fillRect(-tw * 0.58, Lt * 0.42, tw * 1.16, Lt * 0.2); g.strokeRect(-tw * 0.58, Lt * 0.42, tw * 1.16, Lt * 0.2);
                g.restore();
            } else {
                g.strokeStyle = ink; g.lineWidth = tw + ow * 2; g.beginPath(); g.moveTo(sh.x, sh.y); g.lineTo(hip.x, hip.y); g.stroke();
                g.strokeStyle = main; g.lineWidth = tw; g.beginPath(); g.moveTo(sh.x, sh.y); g.lineTo(hip.x, hip.y); g.stroke();
                // belt
                const bx = lerp(hip.x, sh.x, 0.12), by = lerp(hip.y, sh.y, 0.12);
                g.strokeStyle = second; g.lineWidth = tw * 0.98; g.beginPath(); g.moveTo(hip.x, hip.y + tw * 0.05); g.lineTo(bx, by); g.stroke();
                if (L.style === 'bumper') { g.fillStyle = '#ffffff'; g.strokeStyle = ink; g.lineWidth = ow * 0.8; star(g, lerp(hip.x, sh.x, 0.62) + tw * 0.12, lerp(hip.y, sh.y, 0.62), r * 0.2, 5); }
                if (L.style === 'brick') { g.strokeStyle = shadeHex(main, 0.75); g.lineWidth = ow; g.beginPath(); g.moveTo(sh.x - tw * 0.15, sh.y + r * 0.05); g.lineTo(lerp(hip.x, sh.x, 0.35), lerp(hip.y, sh.y, 0.35)); g.stroke(); }
                if (L.style === 'zip') { g.strokeStyle = second; g.lineWidth = r * 0.12; g.beginPath(); g.moveTo(sh.x + tw * 0.25, sh.y); g.lineTo(lerp(hip.x, sh.x, 0.45) - tw * 0.2, lerp(hip.y, sh.y, 0.45)); g.stroke(); }
            }
            if (!L.robe) drawLimb(g, hip.x + r * 0.08, hip.y, P.lF, R.thigh, R.shin, lw * 1.05, second, second, r * L.boot, boot, true, ow);
            // head
            drawHead(g, f, L, hd, hr, main, second, skin, hair, P, ow, c, ink);
            // front arm on top
            drawLimb(g, sh.x + r * 0.1, sh.y + r * 0.08, P.aF, R.upper, R.fore, lw, main, skin, r * L.hand, second, false, ow);
            INK_NOW = old;
            g.globalAlpha = 1;
            g.restore();
            if (opt.portrait) return;
            if (f.state === 'respawn') {
                g.fillStyle = PCOL[f.i]; g.strokeStyle = INK; g.lineWidth = 2;
                g.beginPath(); g.ellipse(f.x, f.y + f.foot + 5, r * 1.6, 7, 0, 0, Math.PI * 2); g.fill(); g.stroke();
            }
            if (f.state === 'shield') {
                const k = Math.max(0.25, f.shieldHP / SHIELD_MAX);
                g.fillStyle = hexA(PCOL[f.i], 0.32 + (f.shieldStun > 0 ? 0.25 : 0));
                g.strokeStyle = INK; g.lineWidth = 2.5;
                g.beginPath(); g.arc(f.x, f.y + r * 0.1, r * 1.75 * k + r * 0.3, 0, Math.PI * 2); g.fill(); g.stroke();
                g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 2; g.beginPath(); g.arc(f.x, f.y + r * 0.1, (r * 1.75 * k + r * 0.3) * 0.75, -2.4, -1.6); g.stroke();
            }
            if (f.state === 'dizzy') for (let k = 0; k < 3; k++) { const a = tick * 0.12 + k * 2.1; g.fillStyle = '#ffd23f'; g.strokeStyle = INK; g.lineWidth = 1.5; star(g, f.x + Math.cos(a) * r, f.y - f.head - 10 + Math.sin(a) * 5, 6, 5); }
            if (f.charging && tick % 3 === 0) emit(f.x + (Math.random() - 0.5) * r * 2, f.y + (Math.random() - 0.5) * r * 2, 1, { color: '#ffd23f', speed: 1, life: 12, size: 2.5, gravity: -0.05 });
        }
        let INK_NOW = INK;
        function star(g, x, y, rad, n, inner = 0.45, rot = -Math.PI / 2) {
            g.beginPath();
            for (let i = 0; i < n * 2; i++) { const a = rot + i * Math.PI / n, rr = i % 2 ? rad * inner : rad; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
            g.closePath(); g.fill(); g.stroke();
        }
        function drawHead(g, f, L, hd, hr, main, second, skin, hair, P, ow, c, ink) {
            const st = L.style;
            g.lineWidth = ow * 1.1; g.strokeStyle = ink;
            // hair behind the head
            if (st === 'bumper') {
                g.fillStyle = hair; g.beginPath();
                const spikes = [[-0.2, 1.3], [-0.75, 1.5], [-1.35, 1.5], [-1.95, 1.45], [-2.55, 1.3]];
                g.moveTo(hd.x + Math.cos(0.1) * hr, hd.y + Math.sin(0.1) * hr * 0.2 - hr * 0.2);
                for (const [a, len] of spikes) { const aa = a - Math.PI * 0.1; g.lineTo(hd.x + Math.cos(aa - 0.25) * hr * 0.95, hd.y + Math.sin(aa - 0.25) * hr * 0.95); g.lineTo(hd.x + Math.cos(aa - 0.55) * hr * len, hd.y + Math.sin(aa - 0.55) * hr * len); }
                g.lineTo(hd.x - hr * 0.95, hd.y + hr * 0.3); g.closePath(); g.fill(); g.stroke();
            }
            // head shape
            g.fillStyle = skin; g.beginPath();
            if (L.square) { if (g.roundRect) g.roundRect(hd.x - hr, hd.y - hr * 1.02, hr * 2, hr * 2.08, hr * 0.5); else g.rect(hd.x - hr, hd.y - hr, hr * 2, hr * 2); }
            else g.arc(hd.x, hd.y, hr, 0, Math.PI * 2);
            g.fill(); g.stroke();
            // hair / headgear on top
            g.save(); g.beginPath();
            if (L.square) { if (g.roundRect) g.roundRect(hd.x - hr, hd.y - hr * 1.02, hr * 2, hr * 2.08, hr * 0.5); else g.rect(hd.x - hr, hd.y - hr, hr * 2, hr * 2); } else g.arc(hd.x, hd.y, hr, 0, Math.PI * 2);
            g.clip();
            if (st === 'bumper') { g.fillStyle = hair; g.beginPath(); g.ellipse(hd.x - hr * 0.35, hd.y - hr * 0.75, hr * 1.05, hr * 0.55, -0.25, 0, Math.PI * 2); g.fill(); g.fillStyle = main; g.fillRect(hd.x - hr * 1.2, hd.y - hr * 0.48, hr * 2.4, hr * 0.32); }
            if (st === 'brick') { g.fillStyle = hair; g.fillRect(hd.x - hr * 1.2, hd.y - hr * 1.3, hr * 2.4, hr * 0.62); g.beginPath(); g.ellipse(hd.x + hr * 0.25, hd.y + hr * 0.75, hr * 0.85, hr * 0.6, 0, 0, Math.PI * 2); g.fill(); }
            if (st === 'zip') { g.fillStyle = hair; g.beginPath(); g.ellipse(hd.x - hr * 0.25, hd.y - hr * 0.7, hr * 1.15, hr * 0.62, -0.2, 0, Math.PI * 2); g.fill(); g.fillStyle = second; g.fillRect(hd.x - hr * 1.2, hd.y - hr * 0.62, hr * 2.4, hr * 0.26); }
            if (st === 'drift') { g.fillStyle = hair; g.beginPath(); g.ellipse(hd.x + hr * 0.2, hd.y + hr * 0.95, hr * 0.75, hr * 0.55, 0, 0, Math.PI * 2); g.fill(); }
            g.restore();
            // redraw the outline over the clipped hair
            g.beginPath();
            if (L.square) { if (g.roundRect) g.roundRect(hd.x - hr, hd.y - hr * 1.02, hr * 2, hr * 2.08, hr * 0.5); else g.rect(hd.x - hr, hd.y - hr, hr * 2, hr * 2); } else g.arc(hd.x, hd.y, hr, 0, Math.PI * 2);
            g.stroke();
            // face (3/4 view: near eye forward, far eye smaller)
            const ex = hd.x + hr * 0.42, ey = hd.y - hr * 0.02, ex2 = hd.x + hr * 0.02;
            const eye = (x, sc) => {
                const rx = hr * 0.19 * sc, ry = hr * 0.25 * sc;
                if (P.eyes === 'hurt') { g.strokeStyle = ink; g.lineWidth = ow; g.beginPath(); g.moveTo(x - rx, ey - ry * 0.7); g.lineTo(x + rx, ey + ry * 0.7); g.moveTo(x + rx, ey - ry * 0.7); g.lineTo(x - rx, ey + ry * 0.7); g.stroke(); return; }
                if (P.eyes === 'closed') { g.strokeStyle = ink; g.lineWidth = ow; g.beginPath(); g.moveTo(x - rx, ey); g.lineTo(x + rx, ey); g.stroke(); return; }
                g.fillStyle = '#ffffff'; g.strokeStyle = ink; g.lineWidth = ow * 0.8;
                g.beginPath(); g.ellipse(x, ey, rx, ry, 0, 0, Math.PI * 2); g.fill(); g.stroke();
                if (P.eyes === 'dizzy') { g.beginPath(); g.arc(x, ey, rx * 0.55, c * 0.3, c * 0.3 + 4.5); g.stroke(); return; }
                g.fillStyle = ink; g.beginPath(); g.arc(x + rx * 0.35, ey + ry * 0.1, rx * 0.55, 0, Math.PI * 2); g.fill();
                g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x + rx * 0.5, ey - ry * 0.15, rx * 0.18, 0, Math.PI * 2); g.fill();
                if (P.eyes === 'tired') { g.fillStyle = skin; g.fillRect(x - rx * 1.2, ey - ry * 1.2, rx * 2.4, ry * 0.9); g.strokeStyle = ink; g.beginPath(); g.moveTo(x - rx, ey - ry * 0.3); g.lineTo(x + rx, ey - ry * 0.3); g.stroke(); }
            };
            eye(ex2, 0.82); eye(ex, 1);
            // brows: angry when attacking
            g.strokeStyle = ink; g.lineWidth = ow * 1.2; g.lineCap = 'round';
            const bt = P.brow ? 0.16 : -0.04;
            for (const [x, sc] of [[ex2, 0.82], [ex, 1]]) { g.beginPath(); g.moveTo(x - hr * 0.2 * sc, ey - hr * (0.38 + bt * 0.2) - (P.brow ? 0 : hr * 0.04)); g.lineTo(x + hr * 0.2 * sc, ey - hr * (0.38 - bt)); g.stroke(); }
            // mouth
            const mx = hd.x + hr * 0.4, my = hd.y + hr * 0.48;
            if (st !== 'brick' || P.mouth === 'yell' || P.mouth === 'o') {
                g.lineWidth = ow; g.strokeStyle = ink;
                if (P.mouth === 'o') { g.fillStyle = '#5d1a1a'; g.beginPath(); g.ellipse(mx, my, hr * 0.12, hr * 0.15, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
                else if (P.mouth === 'yell') { g.fillStyle = '#5d1a1a'; g.beginPath(); g.moveTo(mx - hr * 0.22, my - hr * 0.08); g.lineTo(mx + hr * 0.2, my - hr * 0.1); g.lineTo(mx + hr * 0.05, my + hr * 0.18); g.closePath(); g.fill(); g.stroke(); }
                else if (P.mouth === 'grit') { g.fillStyle = '#ffffff'; g.fillRect(mx - hr * 0.2, my - hr * 0.07, hr * 0.38, hr * 0.14); g.strokeRect(mx - hr * 0.2, my - hr * 0.07, hr * 0.38, hr * 0.14); }
                else if (P.mouth === 'flat') { g.beginPath(); g.moveTo(mx - hr * 0.15, my); g.lineTo(mx + hr * 0.15, my); g.stroke(); }
                else { g.beginPath(); g.arc(mx, my - hr * 0.12, hr * 0.17, 0.4, Math.PI - 0.4); g.stroke(); }
            }
            // headgear in front
            if (st === 'zip') {   // goggles pushed up on the forehead
                g.fillStyle = '#b3e5fc'; g.strokeStyle = ink; g.lineWidth = ow;
                g.beginPath(); g.arc(hd.x + hr * 0.45, hd.y - hr * 0.5, hr * 0.24, 0, Math.PI * 2); g.fill(); g.stroke();
                g.beginPath(); g.arc(hd.x + hr * 0.02, hd.y - hr * 0.52, hr * 0.2, 0, Math.PI * 2); g.fill(); g.stroke();
            }
            if (st === 'drift') {   // floppy wizard hood
                const sway = Math.max(-0.5, Math.min(0.5, -(((f.vx || 0) + (f.lvx || 0)) * (f.face || 1)) * 0.06 - ((f.vy || 0) + (f.lvy || 0)) * 0.03)) + Math.sin(c * 0.08) * 0.08;
                g.fillStyle = main; g.strokeStyle = ink; g.lineWidth = ow;
                g.beginPath();
                g.moveTo(hd.x - hr * 1.1, hd.y - hr * 0.25);
                g.quadraticCurveTo(hd.x - hr * 0.6, hd.y - hr * 1.6, hd.x - hr * (0.9 + sway * 1.2), hd.y - hr * (2.1 - Math.abs(sway) * 0.4));
                g.quadraticCurveTo(hd.x + hr * 0.4, hd.y - hr * 1.5, hd.x + hr * 1.08, hd.y - hr * 0.3);
                g.closePath(); g.fill(); g.stroke();
                g.fillStyle = second; g.beginPath(); g.ellipse(hd.x, hd.y - hr * 0.32, hr * 1.2, hr * 0.24, -0.05, 0, Math.PI * 2); g.fill(); g.stroke();
                g.fillStyle = second; star(g, hd.x - hr * 0.35, hd.y - hr * 1.0, hr * 0.2, 5);
            }
        }
        // A fighter-shaped stand-in for menus and the HUD
        function dummyFighter(id, alt, r, i) {
            return { id, alt, i, r, foot: r * 1.62, head: r * 1.31, hw: r * 0.95, x: 0, y: 0, face: 1, angle: 0, state: 'idle', grounded: true, F: FIGHTERS[id], vx: 0, vy: 0, lvx: 0, lvy: 0 };
        }
"""
cut("        // ---------- Fighters ----------\n        const cosCtx", "        // Swooshes for active hitboxes", ART)

# ---------- comic swooshes: white smear with ink edge, no debug dot ----------
sub("""                const ang = Math.atan2(w.y - f.y, w.x - f.x), dist = Math.hypot(w.x - f.x, w.y - f.y);
                g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = w.r * 0.9; g.lineCap = 'round';
                if (dist > 4) { g.beginPath(); g.arc(f.x, f.y, dist, ang - 0.9 * f.face, ang, f.face < 0); g.stroke(); }
                g.lineCap = 'butt';
                g.fillStyle = hexA(PCOL[f.i], 0.85);
                g.beginPath(); g.arc(w.x, w.y, w.r * 0.55, 0, Math.PI * 2); g.fill();
                g.strokeStyle = '#ffffff'; g.lineWidth = 2; g.stroke();""", """                const ang = Math.atan2(w.y - f.y, w.x - f.x), dist = Math.hypot(w.x - f.x, w.y - f.y);
                g.lineCap = 'round';
                if (dist > 4) {
                    for (const pass of [0, 1]) {
                        g.strokeStyle = pass ? 'rgba(255,255,255,0.85)' : 'rgba(21,21,28,0.55)'; g.lineWidth = w.r * (pass ? 0.55 : 0.75);
                        g.beginPath(); g.arc(f.x, f.y, dist, ang - 1.0 * f.face, ang, f.face < 0); g.stroke();
                    }
                } else {
                    g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 4;
                    g.beginPath(); g.arc(w.x, w.y, w.r * 0.9, 0, Math.PI * 2); g.stroke();
                }
                g.lineCap = 'butt';""")

# ---------- comic hit sparks + sound-effect words ----------
sub("        let fighters = [], projectiles = [], particles = [], rings = [], koBeams = [];", "        let fighters = [], projectiles = [], particles = [], rings = [], koBeams = [], sparks = [];")
sub("projectiles = []; particles = []; rings = []; koBeams = []; popTexts.length = 0;", "projectiles = []; particles = []; rings = []; koBeams = []; sparks = []; popTexts.length = 0;")
sub("""            rings.push({ x: at.x, y: at.y, r: 6, max: 18 + kb / 4, t: 0, color: '#ffffff' });""", """            sparks.push({ x: at.x, y: at.y, s: 12 + Math.min(40, kb / 3.2), t: 0, ang: Math.random() * 6, big: kb > 90 });
            if (kb > 95) popText(at.x + (Math.random() - 0.5) * 30, at.y - 40, COMIC[(Math.random() * COMIC.length) | 0], '#ffd23f', true);""")
sub("                emitBurst(at.x, at.y, 6, [PCOL[o.i], '#ffffff'], 2.5);\n                if (o.shieldHP <= 0) shieldBreak(o);", "                emitBurst(at.x, at.y, 6, [PCOL[o.i], '#ffffff'], 2.5);\n                sparks.push({ x: at.x, y: at.y, s: 10, t: 0, ang: Math.random() * 6, shield: true });\n                if (o.shieldHP <= 0) shieldBreak(o);")
sub("        const popTexts = [];\n        function popText(x, y, text, color) { popTexts.push({ x, y, text, color, t: 0 }); }",
    "        const popTexts = [];\n        const COMIC = ['POW!', 'BAM!', 'WHAM!', 'KRAK!', 'BONK!', 'SMASH!', 'THWACK!'];\n        function popText(x, y, text, color, comic = false) { popTexts.push({ x, y, text, color, t: 0, comic, rot: (Math.random() - 0.5) * 0.4 }); }")
sub("            for (const t of popTexts) { t.t++; t.y -= 0.8; if (t.t < 50) popTexts[w++] = t; }\n            popTexts.length = w;",
    "            for (const t of popTexts) { t.t++; t.y -= t.comic ? 0.3 : 0.8; if (t.t < 50) popTexts[w++] = t; }\n            popTexts.length = w;\n            w = 0;\n            for (const sp of sparks) { if (++sp.t < 11) sparks[w++] = sp; }\n            sparks.length = w;")
sub("""            for (const t of popTexts) {
                g.globalAlpha = t.t > 35 ? (50 - t.t) / 15 : 1;
                g.font = '900 20px Segoe UI, Roboto, sans-serif'; g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,0.6)';
                g.strokeText(t.text, t.x, t.y); g.fillStyle = t.color; g.fillText(t.text, t.x, t.y);
            }""", """            for (const t of popTexts) {
                g.globalAlpha = t.t > 35 ? (50 - t.t) / 15 : 1;
                g.save(); g.translate(t.x, t.y); g.rotate(t.rot);
                const pop = t.t < 8 ? 0.6 + 0.4 * easeOutBack(t.t / 8) : 1;
                g.scale(pop, pop);
                g.font = `italic 900 ${t.comic ? 34 : 22}px Impact, 'Arial Black', 'Segoe UI', sans-serif`; g.lineJoin = 'round';
                if (t.comic) { g.fillStyle = '#e63946'; g.fillText(t.text, 3, 3); }
                g.lineWidth = t.comic ? 7 : 5; g.strokeStyle = INK;
                g.strokeText(t.text, 0, 0); g.fillStyle = t.color; g.fillText(t.text, 0, 0);
                g.restore();
            }""")
sub("        function drawKOBeams(g) {", """        function drawSparks(g) {
            for (const sp of sparks) {
                const k = sp.t / 10, size = sp.s * (0.55 + k * 0.7);
                g.globalAlpha = 1 - k * k;
                g.fillStyle = sp.shield ? '#bde7ff' : sp.big ? '#ffd23f' : '#ffffff'; g.strokeStyle = INK; g.lineWidth = 3; g.lineJoin = 'miter';
                star(g, sp.x, sp.y, size, sp.big ? 12 : 8, 0.42, sp.ang);
                if (sp.big) { g.fillStyle = '#ffffff'; star(g, sp.x, sp.y, size * 0.5, 8, 0.45, sp.ang + 0.3); }
            }
            g.globalAlpha = 1; g.lineJoin = 'round';
        }
        function drawKOBeams(g) {""")
sub("                drawProjectiles(ctx);\n                drawParticles(ctx);", "                drawProjectiles(ctx);\n                drawParticles(ctx);\n                drawSparks(ctx);")
# projectiles get ink outlines too
sub("g.fillStyle = p.color; g.strokeStyle = '#1e1e1e'; g.lineWidth = 2;", "g.fillStyle = p.color; g.strokeStyle = INK; g.lineWidth = 3;")

# ---------- swap the old blob drawing calls ----------
sub("for (const f of fighters) if (!f.eliminated && f.state !== 'dead') { drawBlob(ctx, f, t); drawAttack(ctx, f); }",
    "for (const f of fighters) if (!f.eliminated && f.state !== 'dead') drawFighter(ctx, f, tick);\n                for (const f of fighters) if (!f.eliminated && f.state !== 'dead') drawAttack(ctx, f);")
sub("                ctx.translate(bx, by); ctx.scale(0.55, 0.55); ctx.translate(-f.x, -f.y);\n                drawBlob(ctx, f, tick);",
    "                ctx.translate(bx, by); ctx.scale(0.55, 0.55); ctx.translate(-f.x, -f.y);\n                drawFighter(ctx, f, tick, { portrait: true });")
sub("""                ctx.translate(x + 32, y + 36); ctx.scale(24 / (f.r * 2.4), 24 / (f.r * 2.4)); ctx.translate(-f.x, -f.y);
                const save = { angle: f.angle, state: f.state, shakeT: f.shakeT, charging: f.charging, intang: f.intang, spin: f.spin, squish: f.squish, puff: f.puff, move: f.move };
                Object.assign(f, { angle: 0, state: 'idle', shakeT: 0, charging: false, intang: 0, spin: 0, squish: 0, puff: 0, move: null });
                drawBlob(ctx, f, tick);
                Object.assign(f, save);""", """                if (!f.portrait) f.portrait = dummyFighter(f.id, f.alt, 20, f.i);
                const pr = f.portrait, pR = rigOf(pr);
                pr.state = f.state === 'hitstun' || f.eliminated ? 'hitstun' : 'idle';
                ctx.translate(x + 32, y + 33); ctx.scale(1.15, 1.15); ctx.translate(-pR.headR * 0.15, -pR.headY + pR.headR * 0.25);
                drawFighter(ctx, pr, tick, { portrait: true });""")
sub("const y = f.y - f.head - f.r * 0.9 - (f.slot.hat !== 'none' ? 14 : 0);", "const y = f.y - f.head - f.r * (f.id === 'drift' ? 1.5 : 0.75);")
# menu: colour picker instead of skin + hat
sub("""                    <div class="picker"><span class="pick-kind">Skin</span><button class="arrow" data-k="skin" data-d="-1">◀</button><span class="pick-label skin"></span><button class="arrow" data-k="skin" data-d="1">▶</button></div>
                    <div class="picker"><span class="pick-kind">Hat</span><button class="arrow" data-k="hat" data-d="-1">◀</button><span class="pick-label hat"></span><button class="arrow" data-k="hat" data-d="1">▶</button></div>`;""",
    """                    <div class="picker"><span class="pick-kind">Colour</span><button class="arrow" data-k="alt" data-d="-1">◀</button><span class="pick-label alt"></span><button class="arrow" data-k="alt" data-d="1">▶</button></div>`;""")
sub("if (k === 'skin' || k === 'hat') sl[k] = Cosmetics.step(k, sl[k], dir);", "if (k === 'alt') sl.alt = (sl.alt + dir + 4) % 4;")
sub("""                e.querySelector('.skin').textContent = Cosmetics.get('skin', sl.skin).name;
                e.querySelector('.hat').textContent = Cosmetics.get('hat', sl.hat).name;""", """                const al = LOOKS[sl.fighter].alts[sl.alt];
                e.querySelector('.alt').innerHTML = `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${al[1]};border:2px solid #000;vertical-align:-1px"></span> ${al[0]}`;""")
sub(".pick-kind { font-size: 0.64rem; color: #8a98a5; text-transform: uppercase; letter-spacing: 1px; width: 42px; }", ".pick-kind { font-size: 0.64rem; color: #8a98a5; text-transform: uppercase; letter-spacing: 1px; width: 48px; }")
sub(".slot .preview { width: 140px; height: 92px; }", ".slot .preview { width: 140px; height: 118px; }")
sub('<canvas class="preview" width="280" height="184"></canvas>', '<canvas class="preview" width="280" height="236"></canvas>')
cut("        const previewF = settings.slots.map(", "        $('start-btn').addEventListener('click', startMatch);", """        const previewF = settings.slots.map((sl, i) => dummyFighter(sl.fighter, sl.alt, 24, i));
        function drawPreviews(t) {
            settings.slots.forEach((sl, i) => {
                const g = slotEls[i].g;
                const r = FIGHTERS[sl.fighter].r * 1.0;
                let P = previewF[i];
                if (P.id !== sl.fighter || P.r !== r) P = previewF[i] = dummyFighter(sl.fighter, sl.alt, r, i);
                P.alt = sl.alt; P.x = 70; P.y = 112 - P.foot; P.face = i % 2 ? -1 : 1;
                g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, 140, 118);
                g.fillStyle = 'rgba(0,0,0,0.3)'; g.beginPath(); g.ellipse(70, 113, r * 1.1, 4, 0, 0, Math.PI * 2); g.fill();
                drawFighter(g, P, t / 16.7, { portrait: true });
            });
        }
""")
# Enter shouldn't start a match while the controls screen is open
sub("else if (e.code === 'Enter' && (state === 'MENU' || state === 'RESULTS')) startMatch();", "else if (e.code === 'Enter' && (state === 'MENU' || state === 'RESULTS') && $('controls-screen').classList.contains('hidden')) startMatch();")
sub("<!--COSMETICS-->\n", "")

# ---------- comic stage: ink outlines + halftone sky ----------
sub("            g.fillStyle = body; g.fill();\n            g.save(); g.clip();", "            g.fillStyle = body; g.fill();\n            g.strokeStyle = INK; g.lineWidth = 5; g.lineJoin = 'round'; g.stroke();\n            g.save(); g.clip();")
sub("            g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(x0, y, x1 - x0, 2);", "            g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(x0, y, x1 - x0, 2);\n            g.strokeStyle = INK; g.lineWidth = 4; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();")
sub("""                g.fillRect(s.x0, s.y, s.x1 - s.x0, 10);
                g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(s.x0, s.y, s.x1 - s.x0, 2);""", """                g.fillRect(s.x0, s.y, s.x1 - s.x0, 10);
                g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(s.x0, s.y, s.x1 - s.x0, 2);
                g.strokeStyle = INK; g.lineWidth = 3; g.strokeRect(s.x0, s.y, s.x1 - s.x0, 10);""")
sub("g.fillStyle = '#f1c40f'; g.fillRect(s.x0, s.y, s.x1 - s.x0, 12);", "g.fillStyle = '#f1c40f'; g.fillRect(s.x0, s.y, s.x1 - s.x0, 12); g.strokeStyle = INK; g.lineWidth = 3; g.strokeRect(s.x0, s.y, s.x1 - s.x0, 12);")
sub("g.fillStyle = colsU[i]; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, ur, Math.PI + i * Math.PI / 6, Math.PI + (i + 1) * Math.PI / 6); g.closePath(); g.fill(); } g.restore();",
    "g.fillStyle = colsU[i]; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, ur, Math.PI + i * Math.PI / 6, Math.PI + (i + 1) * Math.PI / 6); g.closePath(); g.fill(); } g.strokeStyle = INK; g.lineWidth = 3 * ur / 24; g.beginPath(); g.arc(0, 0, ur, Math.PI, 0); g.closePath(); g.stroke(); g.restore();")
sub("""                    g.fillStyle = col; g.fillRect(x, base - h, w, H);""", """                    g.fillStyle = col; g.fillRect(x, base - h, w, H);
                    g.strokeStyle = 'rgba(10,10,20,0.45)'; g.lineWidth = 2; g.strokeRect(x, base - h, w, H);""")
sub("""        // The main platform: a floating chunk""", """        // Comic-book halftone dots over the whole background
        function halftone(g, SW) {
            for (let y = 4, row = 0; y < H; y += 10, row++) {
                const rad = 0.5 + (y / H) * 2.3;
                g.fillStyle = 'rgba(0,0,0,0.09)';
                g.beginPath();
                for (let x = (row % 2) * 5; x < SW; x += 10) { g.moveTo(x + rad, y); g.arc(x, y, rad, 0, Math.PI * 2); }
                g.fill();
            }
        }
        // The main platform: a floating chunk""")
cut("        // Swooshes for active hitboxes", "        function drawAttack", "        // Swooshes for active hitboxes, so every attack reads clearly\n")
open(p,'w').write(s)
print('ok')
