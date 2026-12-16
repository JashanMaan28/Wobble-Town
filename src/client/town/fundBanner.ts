// The New Server Fund's banner on the plaza, beside the spawn pad: a festival banner between two lantern posts with
// how much has been raised, a big progress bar with its milestones, and the number of backers. Press E at it to open
// the Supporters screen. It redraws whenever the fund moves (state/support.ts) and turns gold when the goal is met.

import * as THREE from 'three';
import { canvasTex } from '../engine/textures';
import { supportStore } from '../state/support';
import { FUND_MILESTONES, FUND_TITLE, fmtCents, type FundView } from '../../shared/support';
import type { TownBuildContext } from './build';
import { PLAZA, SPAWN_AT } from './layout';

const TW = 1024, TH = 512;
const DISPLAY = '"Lilita One", "Fredoka Variable", "Segoe UI", Arial, sans-serif';
const BODY = '"Fredoka Variable", "Segoe UI", Arial, sans-serif';

function rr(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

function draw(g: CanvasRenderingContext2D, f: FundView | null): void {
    const w = TW, h = TH, done = !!f && f.goal > 0 && f.raised >= f.goal;
    // a night-festival sky
    const bg = g.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, done ? '#4a3200' : '#2b1f5c'); bg.addColorStop(0.55, done ? '#2c2010' : '#1c2156'); bg.addColorStop(1, '#14183d');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    const glow = g.createRadialGradient(w * 0.15, 0, 10, w * 0.15, 0, w * 0.7);
    glow.addColorStop(0, 'rgba(255,120,170,0.35)'); glow.addColorStop(1, 'rgba(255,120,170,0)');
    g.fillStyle = glow; g.fillRect(0, 0, w, h);
    // stars
    for (let i = 0; i < 40; i++) {
        const x = (i * 241) % w, y = (i * 137) % (h * 0.5) + 10, r = 1.5 + (i % 3);
        g.fillStyle = `rgba(255, 240, 200, ${0.25 + (i % 4) * 0.15})`; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    // a gold frame
    g.lineWidth = 12; g.strokeStyle = '#ffcd6b'; g.shadowColor = '#ffcd6b'; g.shadowBlur = 24;
    rr(g, 12, 12, w - 24, h - 24, 34); g.stroke(); g.shadowBlur = 0;
    // the title
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `800 34px ${BODY}`; g.fillStyle = '#ffe596';
    g.fillText(done ? 'THANK YOU, WOBBLE TOWN!' : 'HELP US BUILD A NEW SERVER', w / 2, 70);
    g.font = `400 92px ${DISPLAY}`; g.fillStyle = '#ffffff'; g.lineWidth = 10; g.strokeStyle = '#151935';
    g.strokeText(FUND_TITLE.toUpperCase(), w / 2, 150); g.fillText(FUND_TITLE.toUpperCase(), w / 2, 150);
    if (!f) return;
    // raised of goal
    const pct = f.goal > 0 ? Math.min(1, f.raised / f.goal) : 0;
    g.font = `400 70px ${DISPLAY}`; g.fillStyle = '#ffd666'; g.shadowColor = 'rgba(255, 200, 80, 0.6)'; g.shadowBlur = 20;
    g.fillText(`${fmtCents(f.raised)} of ${fmtCents(f.goal)}`, w / 2, 245); g.shadowBlur = 0;
    // the bar, with its milestones
    const bx = 90, by = 300, bw = w - 180, bh = 54;
    rr(g, bx, by, bw, bh, bh / 2); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fill();
    if (pct > 0) {
        const fill = g.createLinearGradient(bx, 0, bx + bw, 0);
        fill.addColorStop(0, '#ff7ab0'); fill.addColorStop(0.55, '#ffb347'); fill.addColorStop(1, '#ffe066');
        g.save(); rr(g, bx, by, bw, bh, bh / 2); g.clip();
        g.fillStyle = fill; g.shadowColor = '#ffb347'; g.shadowBlur = 20; g.fillRect(bx, by, Math.max(bh, bw * pct), bh);
        g.fillStyle = 'rgba(255,255,255,0.28)'; g.fillRect(bx, by, Math.max(bh, bw * pct), bh * 0.4);
        g.restore();
    }
    g.lineWidth = 5; g.strokeStyle = '#151935'; rr(g, bx, by, bw, bh, bh / 2); g.stroke();
    g.font = `800 26px ${BODY}`;
    for (const m of FUND_MILESTONES) {
        const x = bx + bw * m, hit = pct >= m;
        if (m < 1) { g.fillStyle = hit ? '#ffffff' : 'rgba(255,255,255,0.35)'; g.fillRect(x - 3, by - 8, 6, bh + 16); }
        g.fillStyle = hit ? '#ffe596' : 'rgba(255,255,255,0.55)';
        g.fillText(m >= 1 ? 'GOAL' : `${m * 100}%`, Math.min(x, bx + bw - 30), by + bh + 34);
    }
    // backers, and what to do
    g.font = `700 32px ${BODY}`; g.fillStyle = '#e3e1ff';
    g.fillText(`${Math.floor(pct * 100)}% raised · ${f.backers} ${f.backers === 1 ? 'backer' : 'backers'}`, w / 2, 430);
    g.font = `600 26px ${BODY}`; g.fillStyle = '#b9b6ec';
    g.fillText(done ? 'You did it. Every one of you.' : 'Press E to see how you can help, and the perks you get', w / 2, 472);
}

/** put the banner up on the plaza; `open` shows the Supporters screen */
export function addFundBanner(c: TownBuildContext, open: () => void): () => void {
    const own = <T extends { dispose(): void }>(x: T): T => c.lib.own(x);
    // between the spawn pad and the fountain, on the right as you arrive, turned to face the pad
    const x = PLAZA.x + 24, z = PLAZA.z - 20, W = 12, H = 6, Y = 2.6;
    const root = c.addMesh(new THREE.Group());
    root.position.set(x, 0, z);
    root.rotation.y = Math.atan2(SPAWN_AT.x - x, SPAWN_AT.z - z);   // a plane faces +z: turn it toward the pad
    const tex = own(canvasTex(TW, TH, () => {}, false));
    const canvas = tex.image as HTMLCanvasElement;
    const face = new THREE.Mesh(own(new THREE.PlaneGeometry(W, H)), own(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })));
    face.position.y = Y + H / 2;
    root.add(face);
    const back = new THREE.Mesh(face.geometry, own(new THREE.MeshStandardMaterial({ color: '#1b1f45', roughness: 0.8 })));
    back.position.copy(face.position); back.rotation.y = Math.PI; back.position.z -= 0.05;
    root.add(back);
    // two posts with glowing lanterns on top, and a bar across
    const post = own(new THREE.MeshStandardMaterial({ color: '#3a2a55', metalness: 0.4, roughness: 0.4 }));
    const gold = own(new THREE.MeshStandardMaterial({ color: '#ffcd6b', emissive: '#ffb627', emissiveIntensity: 1.6 }));
    const postGeo = own(new THREE.BoxGeometry(0.6, Y + H + 1, 0.6)), lampGeo = own(new THREE.BoxGeometry(1.2, 1.4, 1.2));
    for (const s of [-1, 1]) {
        const p = new THREE.Mesh(postGeo, post);
        p.position.set(s * (W / 2 + 0.4), (Y + H + 1) / 2, -0.1); p.castShadow = true;
        root.add(p);
        const lamp = new THREE.Mesh(lampGeo, gold);
        lamp.position.set(s * (W / 2 + 0.4), Y + H + 1.6, -0.1);
        root.add(lamp);
    }
    const bar = new THREE.Mesh(own(new THREE.BoxGeometry(W + 1.6, 0.4, 0.4)), gold);
    bar.position.set(0, Y + H + 0.3, -0.05);
    root.add(bar);
    // the lanterns breathe, only while the banner is drawn
    let t0 = 0;
    face.onBeforeRender = () => {
        const t = performance.now() / 1000;
        if (t - t0 < 1 / 30) return;
        t0 = t;
        gold.emissiveIntensity = 1.4 + Math.sin(t * 2.4) * 0.35;
    };
    let shown: string | null = null;   // null: never drawn
    const refresh = (): void => {
        const f = supportStore.getState().fund, key = f ? `${f.raised}/${f.goal}/${f.backers}` : '';
        if (key === shown) return;
        shown = key;
        draw(canvas.getContext('2d')!, f);
        tex.needsUpdate = true;
    };
    refresh();
    const off = supportStore.subscribe(refresh);
    // fonts arrive after the town is built: draw it again once they have
    if (typeof document !== 'undefined' && document.fonts) void document.fonts.ready.then(() => { shown = null; refresh(); });
    const offI = c.addInteractable({ x, y: 0, z, r: 10, h: Y + H + 2.5, text: 'Support', obj: FUND_TITLE, act: open });
    return () => { off(); offI(); root.removeFromParent(); };
}
