// The old game's RENDERING: draws a match onto any 2D canvas context, at any size. The fixed 1024×576 stage is
// fitted into the area it's given (letterboxed, centred) and drawn crisp at the device pixel ratio; the long field
// scrolls with fx.camX. Everything here is the old art: the arena backdrops, the blobs with their cosmetics, the
// ball, shadows, trails, particles, team markers and name tags, the dig meter, off-screen arrows, the minimap,
// the deadlock timer, the duel and the big banners.
//
//   drawSoccer(ctx, state, { w, h, dpr })   → the stage's place inside the area

import Cosmetics, { type CosCtx } from './cosmetics/registry';
import { rigOf, skinLift } from './premium';
import { DIG_MAX, type Actor } from './physics';
import { GOAL_H, GOAL_W, GOLD, GROUND, H, TEAM, W, mulberry32 } from './rules';
import type { SoccerState } from './sim';

export interface SoccerView {
    /** the area to draw in (in the context's units before `dpr`, usually CSS pixels) */
    w: number; h: number;
    /** where the area starts (default 0, 0) */
    x?: number; y?: number;
    /** context pixels per unit (default 1): the canvas is w×dpr by h×dpr */
    dpr?: number;
    /** time in ms for animated cosmetics (default: from the match's own clock) */
    t?: number;
    /** the tag above each player (P1, YOU, BOT, a name); null = none */
    labels?: (string | null)[];
    /** show the tags (default: during the countdown and in 2v2, as the old game did) */
    showLabels?: boolean;
    /** the duel's two captions under the bar (blue, red), e.g. "P1 · W / ↑" */
    duel?: [string, string];
    duelHint?: string;
    /** fewer flashes, no shake (prefers-reduced-motion) */
    reduced?: boolean;
    /** fill the area outside the stage with this (null = leave it) */
    bg?: string | null;
    /** the long field's minimap (default true) */
    minimap?: boolean;
}

export interface StageRect { x: number; y: number; scale: number }

const FONT = 'Segoe UI, Roboto, sans-serif';
/** the kit's ink: the dark edge round lettering */
const INK = '#1d2350';
/** the heavy lettering (the kit's Lilita One) once the browser has it; until then (or without it) the old face, bold */
let heavy = false;
if (typeof document !== 'undefined' && document.fonts) {
    document.fonts.load('32px "Lilita One"').then((f) => { heavy = f.length > 0; }).catch(() => { /* the old face is fine */ });
}
/** a canvas font for lettering at `size` px */
const fd = (size: number, weight = 900): string => heavy ? `${size}px "Lilita One", ${FONT}` : `${weight} ${size}px ${FONT}`;

/** where the stage goes inside an area of w × h */
export function stageRect(w: number, h: number): StageRect {
    const scale = Math.min(w / W, h / H);
    return { x: (w - W * scale) / 2, y: (h - H * scale) / 2, scale };
}

// ---------- the backdrop: drawn once per arena, field and resolution ----------
type Canvas2D = HTMLCanvasElement | OffscreenCanvas;
type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
function makeCanvas(w: number, h: number): Canvas2D {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
const bgCache = new Map<string, { cv: Canvas2D; scale: number }>();

export function buildBackground(arenaId: string, FW: number, bgScale: number): { cv: Canvas2D; scale: number } {
    const key = `${arenaId}|${FW}|${bgScale}`;
    const hit = bgCache.get(key);
    if (hit) { bgCache.delete(key); bgCache.set(key, hit); return hit; }
    const A = Cosmetics.get('arena', arenaId);
    const cv = makeCanvas(Math.round(FW * bgScale), Math.round(H * bgScale));
    const g = cv.getContext('2d') as Ctx2D;
    g.setTransform(bgScale, 0, 0, bgScale, 0, 0);
    const MID = FW / 2, GY = GROUND, rnd = mulberry32(1234 + A.index * 77);
    const skyCols = A.sky ?? ['#1e272e', '#0f1418'];
    const sky = g.createLinearGradient(0, 0, 0, GY);
    skyCols.forEach((c, i, a) => sky.addColorStop(a.length === 1 ? 0 : i / (a.length - 1), c));
    g.fillStyle = sky;
    g.fillRect(0, 0, FW, GY);

    if (A.id === 'night') {
        for (let i = 0; i < 70 * FW / 1024; i++) { g.fillStyle = `rgba(255,255,255,${0.1 + rnd() * 0.35})`; g.fillRect(rnd() * FW, rnd() * 260, 1.5, 1.5); }
        for (let lx = 150; lx < FW; lx += 724) {
            const gl = g.createRadialGradient(lx, 68, 5, lx, 68, 280);
            gl.addColorStop(0, 'rgba(255,255,230,0.32)'); gl.addColorStop(1, 'rgba(255,255,230,0)');
            g.fillStyle = gl; g.fillRect(lx - 280, 0, 560, 380);
            g.fillStyle = '#2f3640'; g.fillRect(lx - 3, 78, 6, 260);
            g.fillStyle = '#fffbe6'; g.fillRect(lx - 28, 56, 56, 20);
        }
        g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, 330, FW, GY - 330);
        for (let y = 342; y < GY - 6; y += 13) for (let x = 6; x < FW; x += 11) {
            if (rnd() < 0.75) {
                g.fillStyle = `rgba(${rnd() < 0.5 ? '0,210,255' : '255,56,56'},${0.08 + rnd() * 0.12})`;
                g.beginPath(); g.arc(x + rnd() * 4, y + rnd() * 3, 3.2, 0, Math.PI * 2); g.fill();
            }
        }
    } else if (A.id === 'sunset') {
        const sun = g.createRadialGradient(MID, 360, 10, MID, 360, 140);
        sun.addColorStop(0, 'rgba(255,240,200,1)'); sun.addColorStop(0.5, 'rgba(255,190,110,0.9)'); sun.addColorStop(1, 'rgba(255,150,90,0)');
        g.fillStyle = sun; g.fillRect(MID - 140, 220, 280, 280);
        const hill = (color: string, base: number, amp: number, seed: number) => {
            g.fillStyle = color; g.beginPath(); g.moveTo(0, GY);
            for (let x = 0; x <= FW; x += 16) g.lineTo(x, base - Math.sin(x * 0.006 + seed) * amp - Math.sin(x * 0.017 + seed * 2) * amp * 0.4);
            g.lineTo(FW, GY); g.closePath(); g.fill();
        };
        hill('#7a3460', 400, 30, 1);
        hill('#4b2148', 435, 22, 4);
        g.fillStyle = 'rgba(40,10,40,0.6)';
        for (let i = 0; i < 5; i++) {
            const bx = 120 + rnd() * 780, by = 90 + rnd() * 120;
            g.beginPath(); g.moveTo(bx - 8, by); g.quadraticCurveTo(bx - 4, by - 5, bx, by); g.quadraticCurveTo(bx + 4, by - 5, bx + 8, by);
            g.lineWidth = 2; g.strokeStyle = 'rgba(40,10,40,0.6)'; g.stroke();
        }
    } else if (A.id === 'neon') {
        for (let i = 0; i < 90 * FW / 1024; i++) { g.fillStyle = `rgba(255,255,255,${0.1 + rnd() * 0.5})`; g.fillRect(rnd() * FW, rnd() * 300, 1.5, 1.5); }
        const sg = g.createLinearGradient(0, 200, 0, 440);
        sg.addColorStop(0, '#ffd319'); sg.addColorStop(0.5, '#ff2975'); sg.addColorStop(1, '#8c1eff');
        g.save(); g.beginPath(); g.arc(MID, 330, 120, 0, Math.PI * 2); g.clip();
        g.fillStyle = sg; g.fillRect(MID - 120, 200, 240, 260);
        g.fillStyle = skyCols[2] ?? skyCols[skyCols.length - 1];
        for (let i = 0; i < 7; i++) g.fillRect(MID - 120, 340 + i * 14, 240, 3 + i * 1.2);
        g.restore();
        g.strokeStyle = 'rgba(0,240,255,0.55)'; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(0, GY);
        for (let x = 0; x <= FW; x += 64) g.lineTo(x, GY - 30 - rnd() * 90 * (Math.abs(x - MID) > 160 ? 1 : 0.15));
        g.lineTo(FW, GY); g.stroke();
    } else if (A.id === 'beach') {
        g.fillStyle = '#fff6c9'; g.beginPath(); g.arc(FW - 164, 90, 46, 0, Math.PI * 2); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.85)';
        for (let i = 0; i < 6 * FW / 1024; i++) {
            const cx = rnd() * FW, cy = 60 + rnd() * 150;
            for (let k = 0; k < 4; k++) { g.beginPath(); g.ellipse(cx + k * 22, cy + (k % 2) * 6, 30, 16, 0, 0, Math.PI * 2); g.fill(); }
        }
        const sea = g.createLinearGradient(0, 390, 0, GY);
        sea.addColorStop(0, '#1e88e5'); sea.addColorStop(1, '#26c6da');
        g.fillStyle = sea; g.fillRect(0, 390, FW, GY - 390);
        g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 2;
        for (let y = 402; y < GY; y += 16) { g.beginPath(); for (let x = 0; x <= FW; x += 8) g.lineTo(x, y + Math.sin(x * 0.04 + y) * 2); g.stroke(); }
    }

    // the ground
    if (A.ground === 'grass') {
        const grass = A.grass ?? ['#27ae60', '#229954'];
        for (let x = 0, i = 0; x < FW; x += 64, i++) { g.fillStyle = grass[i % 2]; g.fillRect(x, GY, 64, H - GY); }
    } else if (A.ground === 'neon') {
        g.fillStyle = '#12001f'; g.fillRect(0, GY, FW, H - GY);
        g.strokeStyle = 'rgba(255,43,214,0.55)'; g.lineWidth = 1.5;
        for (let k = 1; k < 9; k++) { const y = GY + k * k * 1.4; g.beginPath(); g.moveTo(0, y); g.lineTo(FW, y); g.stroke(); }
        for (let x = -1200; x <= FW + 1200; x += 80) { g.beginPath(); g.moveTo(MID + (x - MID) * 0.25, GY); g.lineTo(x, H); g.stroke(); }
    } else {
        g.fillStyle = '#f2d49b'; g.fillRect(0, GY, FW, H - GY);
        for (let i = 0; i < 400 * FW / 1024; i++) { g.fillStyle = rnd() < 0.5 ? 'rgba(160,120,60,0.25)' : 'rgba(255,255,255,0.35)'; g.fillRect(rnd() * FW, GY + rnd() * (H - GY), 2, 2); }
    }
    const shade = g.createLinearGradient(0, GY, 0, H);
    shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,0.3)');
    g.fillStyle = shade; g.fillRect(0, GY, FW, H - GY);

    const line = A.line ?? 'rgba(255,255,255,0.3)', post = A.post ?? '#ecf0f1';
    g.strokeStyle = line; g.lineWidth = 4;
    if (A.ground === 'neon') { g.shadowBlur = 12; g.shadowColor = line; }
    g.beginPath(); g.moveTo(0, GY); g.lineTo(FW, GY); g.stroke();
    g.shadowBlur = 0;
    g.fillStyle = line; g.fillRect(MID - 2, GY, 4, 14);

    // the goals
    const top = GY - GOAL_H, gw = GOAL_W;
    for (const side of ['left', 'right'] as const) {
        const gx = side === 'left' ? 0 : FW - gw;
        g.fillStyle = 'rgba(0,0,0,0.22)';
        g.fillRect(gx, top, gw, GOAL_H);
        g.strokeStyle = A.net ?? 'rgba(255,255,255,0.16)'; g.lineWidth = 1;
        for (let x = gx; x <= gx + gw; x += 12) { g.beginPath(); g.moveTo(x, top); g.lineTo(x, GY); g.stroke(); }
        for (let y = top; y <= GY; y += 12) { g.beginPath(); g.moveTo(gx, y); g.lineTo(gx + gw, y); g.stroke(); }
        g.strokeStyle = post; g.lineWidth = 6; g.lineCap = 'round';
        if (A.ground === 'neon') { g.shadowBlur = 14; g.shadowColor = post; }
        const fx = side === 'left' ? gw : FW - gw;
        g.beginPath(); g.moveTo(gx, top); g.lineTo(gx + gw, top); g.stroke();
        g.beginPath(); g.moveTo(fx, top); g.lineTo(fx, GY); g.stroke();
        g.shadowBlur = 0; g.lineCap = 'butt';
    }
    const out = { cv, scale: bgScale };
    bgCache.set(key, out);
    if (bgCache.size > 6) bgCache.delete(bgCache.keys().next().value!);
    return out;
}

// ---------- a blob and a ball ----------
const cosCtx: CosCtx = { r: 32, t: 0, look: 1, team: '', teamNum: 1, hat: null, zoom: 1 };

/** one player, every cosmetic layer, the eyes on `lookAt`, the charge arc above the hat */
export function drawPlayer(g: CanvasRenderingContext2D, p: Actor, lookAt: { x: number; y: number } | null, t: number): void {
    const r = p.radius, L = p.look ?? { skin: 'classic', hat: 'none', boots: 'none', acc: 'none' };
    const skin = Cosmetics.get('skin', L.skin), hat = Cosmetics.get('hat', L.hat), c = cosCtx;
    // squash and stretch with the charge (and the dig)
    const chargeRatio = p.chargeAmount / p.maxCharge;
    const digK = Math.max((p.digAnim || 0) / 12, (p.digCharge || 0) / DIG_MAX * 0.7);
    const sx = 1.0 + chargeRatio * 0.15 + digK * 0.12, sy = 1.0 - chargeRatio * 0.35 - digK * 0.22;
    // a premium skin's live layer (tentacles and the like) goes behind the blob, in the field's space
    rigOf(p)?.behind?.(g, p, t, sx, sy);
    g.save();
    g.translate(p.x, p.y);
    c.r = r; c.t = t; c.look = p.playerNum === 1 ? 1 : -1; c.team = TEAM[p.playerNum]; c.teamNum = p.playerNum; c.hat = hat;
    c.zoom = Cosmetics.zoomOf(g);
    g.rotate(p.angle);
    g.scale(sx, sy);
    if (p.chargeAmount === p.maxCharge && Math.floor(t / 50) % 2 === 0) { g.shadowBlur = 20; g.shadowColor = GOLD; }
    Cosmetics.draw('skin', 'body', g, skin, c);
    g.shadowBlur = 0;
    Cosmetics.draw('skin', 'extras', g, skin, c);
    Cosmetics.draw('boots', 'main', g, Cosmetics.get('boots', L.boots), c);
    Cosmetics.draw('hat', 'main', g, hat, c);
    // the eyes: pupils follow the ball (not on a skin with a face of its own)
    if (skin.eyes !== false) {
        const look = c.look, ex = r * 0.4 * look, ey = -r * 0.4;
        g.fillStyle = '#ffffff';
        g.beginPath(); g.arc(ex, ey, 8, 0, Math.PI * 2); g.fill();
        let px = r * 0.45 * look, py = ey;
        if (lookAt) { const a = Math.atan2(lookAt.y - p.y, lookAt.x - p.x) - p.angle; px = ex + Math.cos(a) * 3.5; py = ey + Math.sin(a) * 3.5; }
        g.fillStyle = '#000000';
        g.beginPath(); g.arc(px, py, 4, 0, Math.PI * 2); g.fill();
    }
    Cosmetics.draw('acc', 'main', g, Cosmetics.get('acc', L.acc), c);
    // the charge arc above the head, lifted over the hat
    if (p.chargeAmount > 5) {
        const hl = Cosmetics.hatLift(hat, r), lift = hl + skinLift(p, hl);
        g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 6;
        g.beginPath(); g.arc(0, -r * 1.5 - lift, 15, 0, Math.PI * 2); g.stroke();
        g.strokeStyle = GOLD; g.lineWidth = 4;
        g.beginPath(); g.arc(0, -r * 1.5 - lift, 15, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * chargeRatio); g.stroke();
    }
    g.restore();
}

const ballCtx: CosCtx = { r: 18, t: 0, look: 1, team: '', teamNum: 0, hat: null, zoom: 1 };
export function drawBall(g: CanvasRenderingContext2D, b: { x: number; y: number; radius: number; spin: number }, ballId: string, t = 0): void {
    g.save();
    g.translate(b.x, b.y);
    ballCtx.r = b.radius; ballCtx.t = t; ballCtx.zoom = Cosmetics.zoomOf(g);
    g.rotate(b.spin);
    Cosmetics.draw('ball', 'main', g, Cosmetics.get('ball', ballId), ballCtx);
    g.restore();
}

function easeOutBack(x: number): number { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); }

function nearestBall(s: SoccerState, p: Actor): Actor | null {
    let best: Actor | null = s.balls[0] ?? null, d = Infinity;
    for (const b of s.balls) { const dd = Math.hypot(b.x - p.x, b.y - p.y); if (dd < d) { d = dd; best = b; } }
    return best;
}

// ---------- the whole match ----------
export function drawSoccer(ctx: CanvasRenderingContext2D, s: SoccerState, view: SoccerView): StageRect {
    const dpr = view.dpr ?? 1, ox = view.x ?? 0, oy = view.y ?? 0;
    const R = stageRect(view.w, view.h), fx = s.fx, t = view.t ?? fx.tick * (1000 / 60);
    const k = dpr * R.scale, sx = ox + R.x, sy = oy + R.y;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (view.bg !== null) { ctx.fillStyle = view.bg ?? '#121214'; ctx.fillRect(ox, oy, view.w, view.h); }
    // the stage, clipped to itself
    ctx.setTransform(k, 0, 0, k, sx * dpr, sy * dpr);
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
    ctx.save();
    if (fx.shake > 0.3 && !view.reduced) ctx.translate((Math.random() - 0.5) * fx.shake * 2, (Math.random() - 0.5) * fx.shake * 2);
    const camX = fx.camX;
    const res = Math.min(3, Math.max(1, k)), bgScale = Math.round(Math.min(res, s.fieldW > W ? 2 : 3) * 4) / 4;
    const bg = buildBackground(s.cfg.arena, s.fieldW, bgScale);
    ctx.drawImage(bg.cv as CanvasImageSource, camX * bg.scale, 0, W * bg.scale, H * bg.scale, 0, 0, W, H);
    ctx.save();
    ctx.translate(-camX, 0);
    drawShadows(ctx, s);
    drawTrails(ctx, s);
    for (const p of s.players) drawPlayer(ctx, p, nearestBall(s, p), t);
    for (const b of s.balls) drawBall(ctx, b, s.cfg.ball, t);
    drawMarkers(ctx, s, view);
    drawDigMeters(ctx, s, t);
    drawParticles(ctx, s);
    drawOffscreen(ctx, s);
    drawDeadlockTimer(ctx, s);
    ctx.restore();
    drawSideArrows(ctx, s);
    ctx.restore();
    if (view.minimap !== false) drawMinimap(ctx, s);
    if (fx.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${view.reduced ? fx.flash * 0.35 : fx.flash})`; ctx.fillRect(0, 0, W, H); }
    drawDuel(ctx, s, view);
    drawBanner(ctx, s);
    ctx.restore();
    return { x: sx, y: sy, scale: R.scale };
}

function drawShadows(ctx: CanvasRenderingContext2D, s: SoccerState): void {
    ctx.fillStyle = 'rgba(0,0,0,1)';
    for (const a of [...s.players, ...s.balls]) {
        const h = GROUND - (a.y + a.radius), alpha = Math.max(0, 0.32 - h / 900);
        if (alpha <= 0) continue;
        const w = a.radius * Math.max(0.35, 1 - h / 500);
        ctx.globalAlpha = alpha;
        ctx.beginPath(); ctx.ellipse(a.x, GROUND + 3, w, 5, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
}

function drawTrails(ctx: CanvasRenderingContext2D, s: SoccerState): void {
    const col = Cosmetics.get('ball', s.cfg.ball).trail || '255,255,255';
    s.balls.forEach((b, i) => {
        const tr = s.fx.trails[i];
        if (!tr || Math.hypot(b.vx, b.vy) < 5 || tr.length < 2) return;
        for (let j = 0; j < tr.length - 1; j++) {
            const k = j / tr.length;
            ctx.fillStyle = `rgba(${col},${k * 0.35})`;
            ctx.beginPath(); ctx.arc(tr[j].x, tr[j].y, b.radius * (0.4 + k * 0.5), 0, Math.PI * 2); ctx.fill();
        }
    });
}

function drawParticles(ctx: CanvasRenderingContext2D, s: SoccerState): void {
    for (const p of s.fx.particles) {
        ctx.globalAlpha = Math.max(0, p.life / p.max);
        ctx.fillStyle = p.color;
        if (p.confetti) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillRect(-p.size, -p.size * 0.4, p.size * 2, p.size * 0.8); ctx.restore(); }
        else { ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
}

function drawMarkers(ctx: CanvasRenderingContext2D, s: SoccerState, view: SoccerView): void {
    const show = view.showLabels ?? (s.phase === 'countdown' || s.players.length > 2);
    s.players.forEach((p, i) => {
        const hl = Cosmetics.hatLift(Cosmetics.get('hat', p.look?.hat ?? 'none'), p.radius), lift = hl + skinLift(p, hl);
        const y = Math.max(14, p.y - p.radius * 2.25 - lift);
        ctx.fillStyle = TEAM[p.playerNum];
        ctx.beginPath(); ctx.moveTo(p.x - 7, y - 8); ctx.lineTo(p.x + 7, y - 8); ctx.lineTo(p.x, y); ctx.closePath(); ctx.fill();
        const label = view.labels?.[i];
        if (show && label) {
            ctx.font = fd(14, 800);
            ctx.textAlign = 'center';
            ctx.fillText(label, p.x, y - 13);
        }
    });
}

function drawOffscreen(ctx: CanvasRenderingContext2D, s: SoccerState): void {
    const camX = s.fx.camX;
    for (const a of [...s.balls, ...s.players]) {
        if (a.y + a.radius >= 0) continue;
        const x = Math.max(camX + 16, Math.min(camX + W - 16, a.x));
        ctx.fillStyle = a.isPlayer ? TEAM[a.playerNum] : '#ffffff';
        ctx.globalAlpha = 0.9;
        ctx.beginPath(); ctx.moveTo(x, 6); ctx.lineTo(x - 9, 20); ctx.lineTo(x + 9, 20); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1;
    }
}

function drawDigMeters(ctx: CanvasRenderingContext2D, s: SoccerState, t: number): void {
    for (const p of s.players) {
        if (!p.digCharging || p.digCharge < 4) continue;
        const r = p.digCharge / DIG_MAX, w = 44, x = p.x - w / 2, y = GROUND + 12, full = p.digCharge === DIG_MAX;
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(x - 2, y - 2, w + 4, 10);
        ctx.fillStyle = full && Math.floor(t / 80) % 2 ? '#ffffff' : '#e67e22';
        ctx.fillRect(x, y, w * r, 6);
        ctx.font = fd(11, 800);
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('DIG', p.x, y + 10);
        ctx.textBaseline = 'alphabetic';
    }
}

function drawSideArrows(ctx: CanvasRenderingContext2D, s: SoccerState): void {
    if (s.fieldW <= W) return;
    const camX = s.fx.camX;
    for (const a of [...s.players, ...s.balls]) {
        const sx = a.x - camX;
        if (sx > -a.radius && sx < W + a.radius) continue;
        const left = sx < 0, x = left ? 10 : W - 10, y = Math.max(40, Math.min(GROUND - 10, a.y));
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = a.isPlayer ? TEAM[a.playerNum] : '#ffffff';
        ctx.beginPath();
        if (left) { ctx.moveTo(x, y); ctx.lineTo(x + 14, y - 9); ctx.lineTo(x + 14, y + 9); }
        else { ctx.moveTo(x, y); ctx.lineTo(x - 14, y - 9); ctx.lineTo(x - 14, y + 9); }
        ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1;
    }
}

function drawMinimap(ctx: CanvasRenderingContext2D, s: SoccerState): void {
    const FW = s.fieldW;
    if (FW <= W) return;
    const mx = 18, my = 18, mw = 240, mh = 40, k = mw / FW, camX = s.fx.camX;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(mx, my, mw, mh);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1;
    ctx.strokeRect(mx + camX * k, my + 1, W * k, mh - 2);
    const gy = my + mh - 6;
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(mx, gy, mw, 1);
    ctx.fillStyle = TEAM[1]; ctx.fillRect(mx, gy - 12, 3, 12);
    ctx.fillStyle = TEAM[2]; ctx.fillRect(mx + mw - 3, gy - 12, 3, 12);
    const yOf = (a: Actor) => my + 4 + Math.max(0, Math.min(1, a.y / GROUND)) * (mh - 12);
    for (const p of s.players) { ctx.fillStyle = TEAM[p.playerNum]; ctx.beginPath(); ctx.arc(mx + p.x * k, yOf(p), p.isBot ? 2.5 : 3.5, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#ffffff';
    for (const b of s.balls) { ctx.beginPath(); ctx.arc(mx + b.x * k, yOf(b), 2.5, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
}

function drawDeadlockTimer(ctx: CanvasRenderingContext2D, s: SoccerState): void {
    const b = s.balls[s.lockBall];
    if (s.phase !== 'playing' || s.lockFrames < 60 || !b) return;
    const frac = Math.max(0, (240 - s.lockFrames) / (240 - 60)), sec = Math.max(1, Math.ceil((240 - s.lockFrames) / 60));
    const x = b.x, y = GROUND - 150;
    ctx.save();
    ctx.globalAlpha = 0.6 + 0.4 * Math.abs(Math.sin(s.fx.tick * 0.15));
    ctx.font = fd(15);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.strokeStyle = INK;
    ctx.strokeText('DEADLOCK', x, y - 42);
    ctx.fillStyle = GOLD; ctx.fillText('DEADLOCK', x, y - 42);
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath(); ctx.arc(x, y, 26, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = GOLD; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(x, y, 26, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.font = fd(24);
    ctx.fillText(String(sec), x, y + 1);
    ctx.restore();
}

function drawDuel(ctx: CanvasRenderingContext2D, s: SoccerState, view: SoccerView): void {
    const d = s.duel;
    if (s.phase !== 'duel' || !d) return;
    const cx = W / 2, barW = 520, barH = 30, by = 300;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const pop = d.intro > 30 ? 0.6 + 0.4 * easeOutBack((45 - d.intro) / 15) : 1;
    ctx.save();
    ctx.translate(cx, 175); ctx.scale(pop, pop);
    ctx.font = fd(92);
    ctx.lineWidth = 14; ctx.lineJoin = 'round'; ctx.strokeStyle = INK;
    ctx.strokeText('DUEL!', 0, 0);
    ctx.fillStyle = GOLD; ctx.fillText('DUEL!', 0, 0);
    ctx.restore();
    ctx.font = fd(22, 800);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(d.intro > 0 ? 'Get ready...' : view.duelHint ?? 'MASH YOUR JUMP BUTTON!', cx, 240);
    // the tug of war
    ctx.fillStyle = 'rgba(0,210,255,0.35)'; ctx.fillRect(cx - barW / 2, by - barH / 2, barW / 2, barH);
    ctx.fillStyle = 'rgba(255,56,56,0.35)'; ctx.fillRect(cx, by - barH / 2, barW / 2, barH);
    const mx = cx + d.v * (barW / 2);
    ctx.fillStyle = d.v >= 0 ? TEAM[1] : TEAM[2];
    if (d.v >= 0) ctx.fillRect(cx, by - barH / 2, mx - cx, barH);
    else ctx.fillRect(mx, by - barH / 2, cx - mx, barH);
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2;
    ctx.strokeRect(cx - barW / 2, by - barH / 2, barW, barH);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - 1, by - barH / 2 - 6, 2, barH + 12);
    ctx.beginPath(); ctx.arc(mx, by, 13, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.stroke();
    // who is who
    const [l, r] = view.duel ?? ['BLUE', 'RED'];
    ctx.font = fd(18, 800);
    ctx.fillStyle = TEAM[1]; ctx.fillText(`${l} · ${d.taps[0]}`, cx - barW / 2 + 90, by + 38);
    ctx.fillStyle = TEAM[2]; ctx.fillText(`${r} · ${d.taps[1]}`, cx + barW / 2 - 90, by + 38);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 16px ${FONT}`;
    ctx.fillText(`${(Math.max(0, d.frames) / 60).toFixed(1)}s · winner gets the ball`, cx, by + 70);
    ctx.restore();
}

function drawBanner(ctx: CanvasRenderingContext2D, s: SoccerState): void {
    const b = s.fx.banner;
    if (!b) return;
    const p = b.t / b.dur, pop = b.t < 12 ? 0.5 + 0.5 * easeOutBack(b.t / 12) : 1, alpha = p > 0.75 ? Math.max(0, (1 - p) / 0.25) : 1;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(W / 2, H / 2 - 50);
    ctx.scale(pop, pop);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = fd(b.small ? 64 : 104);
    ctx.lineWidth = b.small ? 12 : 16; ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    ctx.strokeText(b.text, 0, 0);
    ctx.fillStyle = b.color;
    ctx.fillText(b.text, 0, 0);
    if (b.sub) {
        ctx.font = fd(28, 800);
        ctx.lineWidth = 8;
        ctx.strokeText(b.sub, 0, 72);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(b.sub, 0, 72);
    }
    ctx.restore();
}
