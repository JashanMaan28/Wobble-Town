// The preview sheet's page (bundled by preview.mjs): one blob wearing the skin through a charge, a jump and a landing,
// with its rig and splashes, then standing still with a hat on. Reads window.SKIN and window.HAT.
import Cosmetics from '../../../src/client/games/soccer/cosmetics/registry.js';
import { makeActor, updateActor, type Actor } from '../../../src/client/games/soccer/physics';
import { GROUND } from '../../../src/client/games/soccer/rules';
import { rigOf, type Emit } from '../../../src/client/games/soccer/premium/index';

const SKIN = (window as unknown as { SKIN: string }).SKIN, HAT = (window as unknown as { HAT: string }).HAT || 'crown';
const W = 1100, H = 520, CW = 360, CH = 440;
const cv = document.createElement('canvas'); cv.width = W * 2; cv.height = H * 2;
const g = cv.getContext('2d', { willReadFrequently: true })!; g.scale(2, 2);
interface P { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; g: number; drag: number }
const parts: P[] = [];
const emit: Emit = (x, y, n, o) => {
    for (let i = 0; i < n; i++) {
        const a = (o.angle ?? -Math.PI / 2) + (Math.random() - 0.5) * (o.spread ?? Math.PI * 2), sp = (o.speed ?? 3) * (0.4 + Math.random() * 0.8);
        const l = (o.life ?? 30) * (0.6 + Math.random() * 0.6), col = Array.isArray(o.color) ? o.color[(Math.random() * o.color.length) | 0]! : (o.color as string) ?? '#fff';
        parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: l, max: l, size: (o.size ?? 3) * (0.6 + Math.random() * 0.8), color: col, g: o.gravity ?? 0.15, drag: o.drag ?? 0.97 });
    }
};
function field() { g.fillStyle = '#16213e'; g.fillRect(0, 0, W, H); g.fillStyle = '#2e8b57'; g.fillRect(0, GROUND, W, H); }
function draw(p: Actor, t: number, hat: string) {
    const rig = rigOf(p), sx = 1 + p.chargeAmount / 60 * 0.15, sy = 1 - p.chargeAmount / 60 * 0.35;
    rig?.behind?.(g, p, t, sx, sy);
    g.save(); g.translate(p.x, p.y); g.rotate(p.angle); g.scale(sx, sy);
    const look = p.playerNum === 1 ? 1 : -1, r = p.radius;
    const c = { r, t, look, team: p.playerNum === 1 ? '#00d2ff' : '#ff3838', teamNum: p.playerNum, hat: Cosmetics.get('hat', hat), zoom: 2 };
    const skin = Cosmetics.get('skin', SKIN);
    Cosmetics.draw('skin', 'body', g, skin, c); Cosmetics.draw('skin', 'extras', g, skin, c); Cosmetics.draw('hat', 'main', g, c.hat, c);
    if (skin.eyes !== false) {
        g.fillStyle = '#fff'; g.beginPath(); g.arc(r * 0.4 * look, -r * 0.4, 8, 0, 7); g.fill();
        g.fillStyle = '#000'; g.beginPath(); g.arc(r * 0.45 * look, -r * 0.4, 4, 0, 7); g.fill();
    }
    g.restore();
    for (const q of parts) if (q.life > 0) { g.globalAlpha = q.life / q.max; g.fillStyle = q.color; g.beginPath(); g.arc(q.x, q.y, q.size, 0, 7); g.fill(); }
    g.globalAlpha = 1;
}
// start loading any picture the skin draws, and wait for it
Cosmetics.draw('skin', 'extras', g, Cosmetics.get('skin', SKIN), { r: 32, t: 0, look: 1, team: '#00d2ff', teamNum: 1, hat: null, zoom: 1 });
await Cosmetics.imagesReady();
const shots: [string, number][] = [['idle', 60], ['charging', 100], ['rising', 112], ['apex', 128], ['falling', 150], ['landed', 166], ['after', 200]];
const want = new Map(shots.map(([n, f]) => [f, n]));
const frames: Record<string, ImageData> = {};
const p = makeActor(150, GROUND - 40, 32, true, 1); p.look = { skin: SKIN, hat: 'none', boots: 'none', acc: 'none' };
for (let f = 0; f <= 200; f++) {
    const t = f * 1000 / 60;
    p.isCharging = f >= 70 && f < 110; if (p.isCharging) p.chargeAmount = Math.min(60, p.chargeAmount + 1.5);
    if (f === 110) { p.vy = -15; p.vx = 3; p.chargeAmount = 0; rigOf(p)?.splash?.('jump', p, 1, emit); }
    const air = p.y + p.radius < GROUND - 2, vy = p.vy;
    updateActor(p, { gravity: 0.45, fieldW: 2000 }, t);
    if (air && p.y + p.radius >= GROUND - 2) rigOf(p)?.splash?.('land', p, Math.abs(vy), emit);
    for (const q of parts) { q.vy += q.g; q.vx *= q.drag; q.vy *= q.drag; q.x += q.vx; q.y += q.vy; q.life--; }
    field(); draw(p, t, 'none');
    if (want.has(f)) frames[want.get(f)!] = g.getImageData((p.x - 90) * 2, Math.min(GROUND - 200, p.y - 120) * 2, CW, CH);
}
const sheet = document.createElement('canvas'); sheet.width = CW * 4; sheet.height = CH * 2; sheet.id = 'sheet';
const sg = sheet.getContext('2d')!; sg.font = '22px sans-serif';
const put = (img: ImageData, i: number, label: string) => { sg.putImageData(img, (i % 4) * CW, Math.floor(i / 4) * CH); sg.fillStyle = '#fff'; sg.fillText(label, (i % 4) * CW + 10, Math.floor(i / 4) * CH + 28); };
shots.forEach(([n], i) => put(frames[n]!, i, n));
// standing with a hat, facing left (team 2)
parts.length = 0;
const q = makeActor(400, GROUND - 32, 32, true, 2); q.look = { skin: SKIN, hat: HAT, boots: 'none', acc: 'none' };
for (let f = 0; f < 90; f++) { q.y = GROUND - 32; field(); draw(q, f * 1000 / 60, HAT); }
put(g.getImageData((400 - 90) * 2, (GROUND - 200) * 2, CW, CH), 7, `${HAT}, facing left`);
document.body.appendChild(sheet);
(window as unknown as { done: boolean }).done = true;
