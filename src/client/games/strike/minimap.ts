// The minimap (top right): the map from above, teammates in blue, enemies in red only while someone on your team
// can see them (or an ability revealed them), smokes, and the Core. The HUD calls drawMinimap on its canvas
// every frame.

import type { World } from '../../engine/world';
import type { MapId } from './info';
import { BOUNDS, TCS, TH, TMAP, TW } from './maps';
import type { Core, Ent, Fighter, Side, V3 } from './model';

const BG = new Map<string, HTMLCanvasElement>();
/** the site letters are lettering, so they're in the kit's heavy face; until it has loaded they use the fallback, then the backgrounds redraw */
let heavy = false;
if (typeof document !== 'undefined' && document.fonts) void document.fonts.load('32px "Lilita One"').then((f) => { if (f.length && !heavy) { heavy = true; BG.clear(); } }).catch(() => { /* keep the fallback */ });
/** the Wobble kit's colours (a canvas can't read CSS variables): plate, ink, team blue / red, sun */
const K = { plate: 'rgba(24,28,70,0.84)', ink: '#1d2350', blue: '#2f9bff', red: '#ff4d4d', sun: '#ffcf33', smoke: 'rgba(225,230,245,0.6)' };

function background(id: MapId, world: World): HTMLCanvasElement {
    const hit = BG.get(id); if (hit) return hit;
    const M = BOUNDS[id], W = 180, H = Math.round(180 * (M.z1 - M.z0) / (M.x1 - M.x0)), c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d')!, sx = W / (M.x1 - M.x0), sz = H / (M.z1 - M.z0);
    g.fillStyle = K.plate; g.fillRect(0, 0, W, H);
    if (id === 'ridge') {
        for (let cy = 0; cy < TH; cy++) for (let cx = 0; cx < TW; cx++) {
            const ch = TMAP[cy]![cx]; if (ch === '#') continue;
            g.fillStyle = ch === 'A' ? '#8a5a35' : ch === 'B' ? '#355a7a' : ch === 'a' ? '#6b3a3a' : ch === 'd' ? '#2f4a6b' : ch === 'c' || ch === 'k' ? '#5a5e66' : '#9a968e';
            g.fillRect(cx * TCS * sx, cy * TCS * sz, TCS * sx + 0.5, TCS * sz + 0.5);
        }
        g.font = heavy ? '400 19px "Lilita One", sans-serif' : "700 17px 'Fredoka Variable', 'Fredoka', 'Trebuchet MS', sans-serif"; g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = 5; g.strokeStyle = K.ink; g.fillStyle = '#fff';
        for (const [t, x] of [['A', 5], ['B', 26.5]] as const) { g.strokeText(t, x * TCS * sx, 5.6 * TCS * sz); g.fillText(t, x * TCS * sx, 5.6 * TCS * sz); }
    } else {
        g.fillStyle = '#b89a6a'; g.fillRect(6 * sx, 6 * sz, W - 12 * sx, H - 12 * sz);
        g.fillStyle = '#5c4630';
        for (const s of world.solids) if (s.y1 > 3 && s.y0 < 3 && s.x1 > M.x0 && s.x0 < M.x1 && s.z1 > M.z0 && s.z0 < M.z1 && (s.x1 - s.x0) < 170) g.fillRect((s.x0 - M.x0) * sx, (s.z0 - M.z0) * sz, (s.x1 - s.x0) * sx, (s.z1 - s.z0) * sz);
    }
    BG.set(id, c);
    return c;
}

export interface MiniView {
    map: MapId; world: World;
    fighters: readonly Fighter[]; ents: readonly Ent[]; core: Core | null;
    /** whose eyes: my team, my side, me (null watching) */
    team: number; side: Side; me: Fighter | null;
    /** enemies someone on my team sees right now */
    seen: ReadonlySet<Fighter>;
    /** the arrow: where I am and the camera yaw */
    pos: V3 | null; yaw: number;
    /** watchers see everyone in team colours */
    all: boolean;
}

export function drawMinimap(cv: HTMLCanvasElement, v: MiniView): void {
    const M = BOUNDS[v.map], bg = background(v.map, v.world);
    if (cv.height !== bg.height) cv.height = bg.height;
    if (cv.width !== bg.width) cv.width = bg.width;
    const g = cv.getContext('2d'); if (!g) return;
    const sx = cv.width / (M.x1 - M.x0), sz = cv.height / (M.z1 - M.z0);
    g.clearRect(0, 0, cv.width, cv.height);
    g.drawImage(bg, 0, 0);
    const P = (p: V3): [number, number] => [(p.x - M.x0) * sx, (p.z - M.z0) * sz];
    for (const e of v.ents) if (e.smoke && !e.dead) { const [x, y] = P(e.p); g.fillStyle = K.smoke; g.beginPath(); g.arc(x, y, e.smoke * sx * Math.min(1, e.grow ?? 1), 0, 7); g.fill(); }
    for (const f of v.fighters) {
        if (f.dead || f.gone || f === v.me) continue;
        if (v.all) { const [x, y] = P(f.pos); g.fillStyle = f.team === 0 ? K.red : K.blue; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); g.strokeStyle = K.ink; g.lineWidth = 1.5; g.stroke(); continue; }
        const ally = f.team === v.team;
        if (!ally && !v.seen.has(f) && !(f.revealT > 0 && f.revealTeam === v.team)) continue;
        const [x, y] = P(f.pos);
        g.fillStyle = ally ? K.blue : K.red; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); g.strokeStyle = K.ink; g.lineWidth = 1.5; g.stroke();
        if (!ally && f.revealT > 0) { g.strokeStyle = K.sun; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 6, 0, 7); g.stroke(); }
    }
    const C = v.core, atk = v.side === 'atk' || v.all;
    if (C && C.pos && (C.state === 'planted' || (C.state === 'dropped' && atk))) { const [x, y] = P(C.pos); g.fillStyle = '#ff3bd4'; g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillRect(-4.5, -4.5, 9, 9); g.strokeStyle = K.ink; g.lineWidth = 1.5; g.strokeRect(-4.5, -4.5, 9, 9); g.restore(); }
    if (C && C.state === 'carried' && C.carrier && !C.carrier.dead && atk && C.carrier !== v.me) { const [x, y] = P(C.carrier.pos); g.strokeStyle = '#ff3bd4'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 6, 0, 7); g.stroke(); }
    // you: an arrow
    if (v.pos) {
        const [mx, my] = P(v.pos);
        g.save(); g.translate(mx, my); g.rotate(-v.yaw + Math.PI);
        g.fillStyle = K.sun; g.strokeStyle = K.ink; g.lineWidth = 2; g.lineJoin = 'round'; g.beginPath(); g.moveTo(0, 7); g.lineTo(5, -4.5); g.lineTo(-5, -4.5); g.closePath(); g.stroke(); g.fill();
        g.restore();
    }
}

/** forget the drawn backgrounds (a map's solids changed) */
export function resetMinimap(): void { BG.clear(); }
