// An event's banner on a game's spot in town: hung between two posts, in the event's colours (shared/events.ts), with
// its name, its tagline and the time left, and little glowing cubes drifting round it. It shows only while an event
// for that game is on (state/events.ts), and redraws its countdown every minute.
//
// A game adds one from its addToTown builder: addEventBanner(c, 'gum', { x, y, z, w, h }).

import * as THREE from 'three';
import type { GameId } from '../../shared/games';
import { leftText, type GameEvent } from '../../shared/events';
import { canvasTex } from '../engine/textures';
import { eventStore, liveEvent, serverNow } from '../state/events';
import type { TownBuildContext } from './build';

export interface BannerSpot {
    /** the middle of the banner's bottom edge, on the ground */
    x: number; z: number;
    /** how high its bottom edge hangs, its size, and which way it faces (0 = +z) */
    y: number; w: number; h: number; rotY?: number;
}

const TW = 1024, TH = 288;

function draw(g: CanvasRenderingContext2D, ev: GameEvent, left: string): void {
    const T = ev.theme, w = TW, h = TH;
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, T.bg); bg.addColorStop(1, T.bg2);
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    // a circuit grid, and a few lit traces
    g.strokeStyle = T.glow; g.globalAlpha = 0.12; g.lineWidth = 2;
    for (let x = 0; x <= w; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y <= h; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.globalAlpha = 0.55; g.lineWidth = 4;
    for (const [x0, y0, x1, y1] of [[24, 40, 160, 40], [160, 40, 200, 80], [w - 24, h - 40, w - 170, h - 40], [w - 170, h - 40, w - 210, h - 80], [24, h - 56, 120, h - 56]]) {
        g.beginPath(); g.moveTo(x0!, y0!); g.lineTo(x1!, y1!); g.stroke();
        g.fillStyle = T.glow; g.fillRect(x1! - 5, y1! - 5, 10, 10);
    }
    g.globalAlpha = 1;
    // a glowing frame
    g.shadowColor = T.glow; g.shadowBlur = 24; g.strokeStyle = T.glow; g.lineWidth = 10; g.strokeRect(10, 10, w - 20, h - 20);
    // the name, the tagline and the time left
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = T.ink;
    g.font = '900 104px "Lilita One", "Segoe UI", Arial, sans-serif'; g.shadowBlur = 30;
    g.fillText(ev.name.toUpperCase(), w / 2, 108);
    g.shadowBlur = 8;
    g.font = '700 38px "Fredoka Variable", "Segoe UI", Arial, sans-serif'; g.globalAlpha = 0.9;
    g.fillText(ev.tagline, w / 2, 186);
    g.globalAlpha = 1; g.font = '800 34px "Segoe UI", Arial, sans-serif';
    g.fillText(`ENDS IN ${left.toUpperCase()}`, w / 2, 240);
    g.shadowBlur = 0;
}

/** hang a banner for `game`'s events at `at`; returns a function that takes it down */
export function addEventBanner(c: TownBuildContext, game: GameId, at: BannerSpot): () => void {
    const own = <T extends { dispose(): void }>(x: T): T => c.lib.own(x);
    const root = c.addMesh(new THREE.Group());
    root.position.set(at.x, 0, at.z); root.rotation.y = at.rotY ?? 0;
    root.visible = false;

    const tex = canvasTex(TW, TH, () => {}, false);
    const canvas = tex.image as HTMLCanvasElement;
    const face = new THREE.Mesh(own(new THREE.PlaneGeometry(at.w, at.h)), own(new THREE.MeshBasicMaterial({ map: own(tex), toneMapped: false })));
    face.position.y = at.y + at.h / 2;
    root.add(face);
    // its back, plain, so it isn't see-through from behind
    const back = new THREE.Mesh(face.geometry, own(new THREE.MeshStandardMaterial({ color: '#10151f', roughness: 0.8 })));
    back.position.copy(face.position); back.rotation.y = Math.PI; back.position.z -= 0.05;
    root.add(back);
    // two posts, and a bar it hangs from
    const post = own(new THREE.MeshStandardMaterial({ color: '#2b3440', metalness: 0.6, roughness: 0.35 }));
    const postGeo = own(new THREE.BoxGeometry(0.5, at.y + at.h + 0.8, 0.5));
    for (const s of [-1, 1]) {
        const p = new THREE.Mesh(postGeo, post);
        p.position.set(s * (at.w / 2 + 0.35), (at.y + at.h + 0.8) / 2, -0.1); p.castShadow = true;
        root.add(p);
    }
    const lit = own(new THREE.MeshStandardMaterial({ color: '#40c057', emissive: '#40c057', emissiveIntensity: 1.4 }));
    const bar = new THREE.Mesh(own(new THREE.BoxGeometry(at.w + 1.4, 0.35, 0.35)), lit);
    bar.position.set(0, at.y + at.h + 0.25, -0.05);
    root.add(bar);
    // cubes drifting round it
    const cubeGeo = own(new THREE.BoxGeometry(0.45, 0.45, 0.45)), cubes: THREE.Mesh[] = [];
    for (let i = 0; i < 14; i++) {
        const m = new THREE.Mesh(cubeGeo, lit);
        m.userData.a = i * 2.39; m.userData.r = at.w * 0.55 + (i % 3) * 0.6; m.userData.y = at.y + (i % 5) / 4 * at.h;
        root.add(m); cubes.push(m);
    }
    // they move only while it's drawn
    let t0 = 0;
    face.onBeforeRender = () => {
        const t = performance.now() / 1000;
        if (t - t0 < 1 / 40) return;
        t0 = t;
        for (const m of cubes) {
            const a = (m.userData.a as number) + t * 0.35, r = m.userData.r as number;
            m.position.set(Math.cos(a) * r, (m.userData.y as number) + Math.sin(t * 1.3 + (m.userData.a as number)) * 0.5, Math.sin(a) * 1.6 + 0.8);
            m.rotation.set(t * 0.9 + a, t * 1.2, 0);
        }
        lit.emissiveIntensity = 1.1 + Math.sin(t * 3) * 0.35;
    };

    let shown = '';
    const refresh = (): void => {
        const live = liveEvent(game);
        root.visible = !!live;
        if (!live) { shown = ''; return; }
        const left = leftText(live.v.end - serverNow()), key = live.ev.id + left;
        if (key === shown) return;
        shown = key;
        const T = live.ev.theme;
        lit.color.set(T.glow); lit.emissive.set(T.glow);
        draw(canvas.getContext('2d')!, live.ev, left);
        tex.needsUpdate = true;
    };
    refresh();
    const off = eventStore.subscribe(refresh);
    const timer = setInterval(refresh, 30_000);
    return () => { off(); clearInterval(timer); root.removeFromParent(); };
}
