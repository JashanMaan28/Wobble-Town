// The New Server Fund as a hologram over the Community Center's dome, so the whole town sees how close the new server
// is. A see-through panel of light (raised of goal, a bar with its milestones, the backers), projected up from the
// dome's finial by a beam and a slowly turning ring. It always turns to face you, flickers now and then, has scan lines
// drifting up it, and isn't dimmed by fog, so it reads from across town. It redraws whenever the fund moves and turns
// gold when the goal is met. While the admins have town events on or coming up (state/townLive.ts), it takes turns:
// the fund, then each event in violet (its title, a few lines about it, and a countdown to its start or end), with a
// flicker between them. With no events it stays on the fund.

import * as THREE from 'three';
import { canvasTex } from '../engine/textures';
import { supportStore } from '../state/support';
import { liveStore } from '../state/townLive';
import { eventClock, eventsShown, type TownEvent } from '../../shared/townEvents';
import { FUND_MILESTONES, FUND_TITLE, fmtCents, type FundView } from '../../shared/support';
import type { TownBuildContext } from './build';
import { COMMUNITY_HALL } from './community';

const TW = 1024, TH = 520;
const DISPLAY = '"Lilita One", "Fredoka Variable", "Segoe UI", Arial, sans-serif';
const BODY = '"Fredoka Variable", "Segoe UI", Arial, sans-serif';
/** where the panel floats: over the dome (its finial tops out near 63) */
const AT = { x: COMMUNITY_HALL.x, y: 96, z: COMMUNITY_HALL.z - 2 } as const;
const W = 60, H = W * (TH / TW);
/** the top of the dome's gold finial, where the beam starts */
const FINIAL = 63;

function rr(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/** the panel: bright light on tinted glass, so it reads against a noon sky as well as at night */
function draw(g: CanvasRenderingContext2D, f: FundView | null): void {
    const w = TW, h = TH, done = !!f && f.goal > 0 && f.raised >= f.goal;
    const ink = done ? '#ffe28a' : '#8ff4ff', soft = done ? 'rgba(255, 220, 120, ' : 'rgba(120, 230, 255, ';
    g.clearRect(0, 0, w, h);
    // a faint pane with a bright edge and corner brackets
    rr(g, 10, 10, w - 20, h - 20, 26);
    const pane = g.createLinearGradient(0, 0, 0, h);
    pane.addColorStop(0, done ? 'rgba(60, 40, 6, 0.7)' : 'rgba(6, 30, 62, 0.7)'); pane.addColorStop(1, done ? 'rgba(40, 26, 4, 0.5)' : 'rgba(4, 18, 44, 0.5)');
    g.fillStyle = pane; g.fill();
    g.lineWidth = 4; g.strokeStyle = soft + '0.8)'; g.shadowColor = ink; g.shadowBlur = 18; g.stroke();
    g.lineWidth = 9; g.strokeStyle = ink;
    for (const [x, y, dx, dy] of [[10, 10, 1, 1], [w - 10, 10, -1, 1], [10, h - 10, 1, -1], [w - 10, h - 10, -1, -1]] as const) {
        g.beginPath(); g.moveTo(x, y + dy * 70); g.lineTo(x, y); g.lineTo(x + dx * 70, y); g.stroke();
    }
    g.shadowBlur = 0;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `800 34px ${BODY}`; g.fillStyle = soft + '0.85)';
    g.fillText(done ? 'WE DID IT · THANK YOU, WOBBLE TOWN' : 'HELP US BUILD A NEW SERVER', w / 2, 62);
    g.font = `400 86px ${DISPLAY}`; g.fillStyle = '#ffffff'; g.shadowColor = ink; g.shadowBlur = 26;
    g.fillText(FUND_TITLE.toUpperCase(), w / 2, 136);
    if (!f) { g.shadowBlur = 0; return; }
    const pct = f.goal > 0 ? Math.min(1, f.raised / f.goal) : 0;
    g.font = `400 72px ${DISPLAY}`; g.fillStyle = ink;
    g.fillText(`${fmtCents(f.raised)} / ${fmtCents(f.goal)}`, w / 2, 228);
    g.shadowBlur = 0;
    // the bar: segments that light up, like a readout
    const bx = 80, by = 290, bw = w - 160, bh = 50, n = 40, gap = 5, sw = (bw - gap * (n - 1)) / n;
    for (let i = 0; i < n; i++) {
        const on = (i + 1) / n <= pct + 1e-9 || (i === 0 && pct > 0);
        g.fillStyle = on ? ink : soft + '0.2)';
        if (on) { g.shadowColor = ink; g.shadowBlur = 14; }
        g.fillRect(bx + i * (sw + gap), by, sw, bh);
        g.shadowBlur = 0;
    }
    g.lineWidth = 3; g.strokeStyle = soft + '0.6)'; g.strokeRect(bx - 8, by - 8, bw + 16, bh + 16);
    g.font = `800 24px ${BODY}`;
    for (const m of FUND_MILESTONES) {
        const x = bx + bw * m, hit = pct >= m;
        g.fillStyle = hit ? '#ffffff' : soft + '0.6)';
        g.fillText(m >= 1 ? 'GOAL' : `${m * 100}%`, Math.min(x, bx + bw - 28), by + bh + 34);
    }
    g.font = `700 34px ${BODY}`; g.fillStyle = '#e8fbff';
    g.fillText(`${Math.floor(pct * 100)}% RAISED · ${f.backers} ${f.backers === 1 ? 'BACKER' : 'BACKERS'}`, w / 2, 430);
    g.font = `600 26px ${BODY}`; g.fillStyle = soft + '0.8)';
    g.fillText(done ? 'Every one of you made this happen.' : 'Open the menu → Supporters to chip in, and get supporter perks', w / 2, 474);
}

/** how long each panel shows while the hologram takes turns */
const SLIDE_MS = 9000;
const EV_INK = '#ffb8f6', EV_SOFT = 'rgba(255, 160, 245, ';

/** the lines `text` breaks into at this font, at most `max` of them (the last one cut with …) */
function wrap(g: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
    const out: string[] = [];
    for (const para of text.split('\n')) {
        let line = '';
        for (const word of para.split(/\s+/).filter(Boolean)) {
            const next = line ? line + ' ' + word : word;
            if (g.measureText(next).width <= width || !line) line = next;
            else { out.push(line); line = word; }
        }
        if (line) out.push(line);
    }
    if (out.length > max) {
        const cut = out.slice(0, max);
        let last = cut[max - 1]!;
        while (last && g.measureText(last + '…').width > width) last = last.slice(0, -1);
        cut[max - 1] = last.trimEnd() + '…';
        return cut;
    }
    return out;
}

/** an event's panel: the same glass and brackets as the fund's, in violet */
function drawEvent(g: CanvasRenderingContext2D, e: TownEvent, now: number, dots: { i: number; n: number }): void {
    const w = TW, h = TH, ink = EV_INK, soft = EV_SOFT, on = now >= e.start;
    g.clearRect(0, 0, w, h);
    rr(g, 10, 10, w - 20, h - 20, 26);
    const pane = g.createLinearGradient(0, 0, 0, h);
    pane.addColorStop(0, 'rgba(46, 10, 70, 0.74)'); pane.addColorStop(1, 'rgba(26, 6, 48, 0.55)');
    g.fillStyle = pane; g.fill();
    g.lineWidth = 4; g.strokeStyle = soft + '0.8)'; g.shadowColor = ink; g.shadowBlur = 18; g.stroke();
    g.lineWidth = 9; g.strokeStyle = ink;
    for (const [x, y, dx, dy] of [[10, 10, 1, 1], [w - 10, 10, -1, 1], [10, h - 10, 1, -1], [w - 10, h - 10, -1, -1]] as const) {
        g.beginPath(); g.moveTo(x, y + dy * 70); g.lineTo(x, y); g.lineTo(x + dx * 70, y); g.stroke();
    }
    g.shadowBlur = 0;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    // the kicker: a live dot while it's on
    g.font = `800 32px ${BODY}`; g.fillStyle = soft + '0.9)';
    const kick = on ? 'LIVE EVENT' : 'COMING UP';
    g.fillText(kick, w / 2 + (on ? 16 : 0), 62);
    if (on) { g.fillStyle = '#ff5ad1'; g.shadowColor = '#ff5ad1'; g.shadowBlur = 16; g.beginPath(); g.arc(w / 2 - g.measureText(kick).width / 2 - 8, 62, 10, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0; }
    // the title, as big as fits
    let size = 84;
    g.font = `400 ${size}px ${DISPLAY}`;
    while (size > 44 && g.measureText(e.title.toUpperCase()).width > w - 120) { size -= 4; g.font = `400 ${size}px ${DISPLAY}`; }
    g.fillStyle = '#ffffff'; g.shadowColor = ink; g.shadowBlur = 26;
    g.fillText(e.title.toUpperCase(), w / 2, 140);
    g.shadowBlur = 0;
    // what it's about
    g.font = `600 32px ${BODY}`; g.fillStyle = '#f6e6ff';
    const lines = e.desc ? wrap(g, e.desc, w - 160, 3) : [];
    lines.forEach((l, i) => g.fillText(l, w / 2, 214 + i * 42 + (3 - lines.length) * 21));
    // the countdown, in a glowing pill
    const clock = eventClock(e, now).toUpperCase();
    g.font = `400 46px ${DISPLAY}`;
    const cw = Math.min(w - 100, g.measureText(clock).width + 80);
    rr(g, (w - cw) / 2, 362, cw, 74, 37);
    g.fillStyle = soft + '0.18)'; g.fill();
    g.lineWidth = 3; g.strokeStyle = soft + '0.85)'; g.shadowColor = ink; g.shadowBlur = 16; g.stroke();
    g.fillStyle = ink; g.fillText(clock, w / 2, 401);
    g.shadowBlur = 0;
    // which panel this is
    const gap = 26, x0 = w / 2 - ((dots.n - 1) * gap) / 2;
    for (let i = 0; i < dots.n; i++) {
        g.fillStyle = i === dots.i ? '#ffffff' : soft + '0.35)';
        g.beginPath(); g.arc(x0 + i * gap, 474, i === dots.i ? 7 : 5, 0, Math.PI * 2); g.fill();
    }
}

/** scan lines: thin bright rows that drift up the panel */
function scanTex(): THREE.CanvasTexture {
    const t = canvasTex(8, 128, (g, w, h) => {
        g.clearRect(0, 0, w, h);
        for (let y = 0; y < h; y += 4) { g.fillStyle = `rgba(255,255,255,${y % 32 === 0 ? 0.22 : 0.06})`; g.fillRect(0, y, w, 1); }
    });
    t.repeat.set(1, 6);
    return t;
}

/** hang the hologram over the Community Center */
export function addFundHolo(c: TownBuildContext): () => void {
    const own = <T extends { dispose(): void }>(x: T): T => c.lib.own(x);
    const light = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false, side: THREE.DoubleSide } as const;
    const root = c.addMesh(new THREE.Group());
    root.position.set(AT.x, AT.y, AT.z);
    // the panel turns to face you about its upright axis; the beam and ring stay put
    const turn = new THREE.Group();
    root.add(turn);
    const tex = own(canvasTex(TW, TH, () => {}, false));
    const canvas = tex.image as HTMLCanvasElement;
    // the panel is glass with light on it (blended normally, so it shows in daylight); the rest is pure light
    const faceM = own(new THREE.MeshBasicMaterial({ map: tex, ...light, blending: THREE.NormalBlending }));
    const plane = own(new THREE.PlaneGeometry(W, H));
    const face = new THREE.Mesh(plane, faceM);
    face.renderOrder = 10;
    turn.add(face);
    const scan = own(scanTex());
    const scanM = own(new THREE.MeshBasicMaterial({ map: scan, color: '#8ff4ff', opacity: 0.5, ...light }));
    const lines = new THREE.Mesh(plane, scanM);
    lines.position.z = 0.02; lines.renderOrder = 11;
    turn.add(lines);
    // the beam from the finial up to the panel's foot: a soft cone of light, brightest at the bottom
    const beamH = AT.y - H / 2 - FINIAL;
    const beamTex = own(canvasTex(4, 64, (g, w, h) => {
        const gr = g.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, 'rgba(255,255,255,0.05)'); gr.addColorStop(1, 'rgba(255,255,255,0.9)');
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }, false));
    const beamM = own(new THREE.MeshBasicMaterial({ map: beamTex, color: '#6fe8ff', opacity: 0.35, ...light }));
    const beam = new THREE.Mesh(own(new THREE.CylinderGeometry(W * 0.24, 0.5, beamH, 32, 1, true)), beamM);
    beam.position.y = -H / 2 - beamH / 2;
    root.add(beam);
    // a ring of light under the panel, turning slowly, and a smaller one at the finial
    const ringM = own(new THREE.MeshBasicMaterial({ color: '#8ff4ff', opacity: 0.8, ...light }));
    const ring = new THREE.Mesh(own(new THREE.TorusGeometry(W * 0.22, 0.18, 6, 64)), ringM);
    ring.rotation.x = Math.PI / 2; ring.position.y = -H / 2 - 4;
    root.add(ring);
    const dash = new THREE.Mesh(own(new THREE.TorusGeometry(W * 0.26, 0.12, 4, 48, Math.PI * 0.4)), ringM);
    dash.rotation.x = Math.PI / 2; dash.position.y = -H / 2 - 4;
    root.add(dash);
    const base = new THREE.Mesh(own(new THREE.TorusGeometry(1.4, 0.14, 6, 24)), ringM);
    base.rotation.x = Math.PI / 2; base.position.y = FINIAL - AT.y + 0.3;
    root.add(base);

    const cam = new THREE.Vector3();
    let t0 = 0, gold = false, tint = '';
    /** taking turns: which panel is up (0 the fund, then the events), since when, and a flicker as it changes */
    let slide = 0, slideAt = performance.now(), swapAt = 0;
    face.onBeforeRender = (_r, _s, camera) => {
        camera.getWorldPosition(cam);
        turn.rotation.y = Math.atan2(cam.x - AT.x, cam.z - AT.z);   // a plane faces +z: turn it toward me
        const t = performance.now() / 1000;
        if (t - t0 < 1 / 30) return;
        t0 = t;
        scan.offset.y = -t * 0.08;
        dash.rotation.z = t * 0.5; ring.rotation.z = -t * 0.15;
        root.position.y = AT.y + Math.sin(t * 0.8) * 0.4;
        // a gentle shimmer, and every few seconds a quick flicker
        const swap = (performance.now() - swapAt) / 260, swapK = swap < 1 ? 0.35 + 0.65 * Math.abs(Math.cos(swap * Math.PI * 2.5)) * swap : 1;
        const flick = (Math.sin(t * 0.9) > 0.985 ? 0.55 + Math.random() * 0.3 : 1) * swapK;
        faceM.opacity = (0.9 + Math.sin(t * 3.1) * 0.06) * flick;
        beamM.opacity = (0.3 + Math.sin(t * 1.7) * 0.06) * flick;
    };
    let shown: string | null = null;
    const refresh = (): void => {
        const now = Date.now(), events = eventsShown(liveStore.getState().events, now), n = events.length + 1;
        // with events, the panels take turns
        if (n === 1) slide = 0;
        else if (performance.now() - slideAt >= SLIDE_MS) { slide = (slide + 1) % n; slideAt = performance.now(); swapAt = slideAt; }
        if (slide >= n) slide = 0;
        const ev = slide > 0 ? events[slide - 1]! : null;
        const f = supportStore.getState().fund;
        const key = ev ? `e${ev.id}/${ev.title}/${ev.desc}/${eventClock(ev, now)}/${slide}/${n}` : f ? `${f.raised}/${f.goal}/${f.backers}` : '';
        if (key === shown) return;
        shown = key;
        if (ev) drawEvent(canvas.getContext('2d')!, ev, now, { i: slide, n });
        else draw(canvas.getContext('2d')!, f);
        tex.needsUpdate = true;
        gold = !ev && !!f && f.goal > 0 && f.raised >= f.goal;
        const col = ev ? EV_INK : gold ? '#ffe28a' : '#8ff4ff';
        if (col !== tint) {
            tint = col;
            scanM.color.set(col); ringM.color.set(col); beamM.color.set(ev ? '#e98cff' : gold ? '#ffd166' : '#6fe8ff');
        }
    };
    refresh();
    // the turns and the countdowns move with the clock (checked each second; it only redraws when something shows different)
    const clockT = setInterval(refresh, 1000);
    const offLive = liveStore.subscribe((st, was) => { if (st.events !== was.events) { shown = null; refresh(); } });
    const off0 = supportStore.subscribe(refresh);
    const off = (): void => { off0(); offLive(); clearInterval(clockT); };
    if (typeof document !== 'undefined' && document.fonts) void document.fonts.ready.then(() => { shown = null; refresh(); });
    return () => { off(); root.removeFromParent(); };
}
