// Wobble Premium: the supporters' lounge, a floating platform high over the airfield's apron. A gold portal beside the
// Community Center's steps (across from the fund's banner) takes a supporter up, and one at the lounge's south edge
// brings them back down. Up there: velvet sofas to sit on, a big WOBBLE PREMIUM sign, glass railings, a crystal
// underside, and in the middle, on its own stage, the huge daily present (press E to open it once a day: the server
// picks an avatar item, server/support.ts openPresent). The models come from art/sculta/premium.sculta
// (public/town/premium.glb); until it loads the lounge stands with plain boxes where the present and the sofas go.

import * as THREE from 'three';
import { canvasTex } from '../engine/textures';
import { supportStore } from '../state/support';
import type { TownBuildContext } from './build';
import { COMMUNITY_HALL } from './community';
import { townMaterial, townSet, whenTownModels } from './models';
/** the portal in town: on the open lawn just left of the Community Center's steps, clear of the promenade benches and planters, facing the street (+z) */
export const PREMIUM_PORTAL = { x: COMMUNITY_HALL.x - 27, y: 0.5, z: COMMUNITY_HALL.front + 16 } as const;
/** the lounge: the middle of its floor (y is the floor's top), and half its width */
export const LOUNGE = { x: 185, y: 140, z: 150, half: 30 } as const;
/** where you land in the lounge: just inside its portal, facing the present */
export const LOUNGE_ARRIVAL = { x: LOUNGE.x, y: LOUNGE.y, z: LOUNGE.z + 15, yaw: Math.PI } as const;
/** where you land back in town: in front of the portal, facing the street */
export const PORTAL_ARRIVAL = { x: PREMIUM_PORTAL.x, y: PREMIUM_PORTAL.y, z: PREMIUM_PORTAL.z + 6, yaw: 0 } as const;
/** the present: its middle, and how much bigger than the model (10 wide) it is */
const PRESENT = { x: LOUNGE.x, z: LOUNGE.z - 4, scale: 1.6 } as const;

/** how far a portal's pad sinks into the ground, so you walk onto it rather than into it */
const SINK = 0.45;

const DISPLAY = '"Lilita One", "Fredoka Variable", "Segoe UI", Arial, sans-serif';
const BODY = '"Fredoka Variable", "Segoe UI", Arial, sans-serif';

export interface PremiumHooks {
    /** the town portal: go up (or hear why not) */
    enter: () => void;
    /** the lounge portal: go back down */
    leave: () => void;
    /** the present: open it (or hear when the next one is) */
    open: () => void;
}

/** the sign over the lounge's north edge */
function signTexture(): THREE.CanvasTexture {
    return canvasTex(1024, 300, (g, w, h) => {
        const bg = g.createLinearGradient(0, 0, w, h);
        bg.addColorStop(0, '#2b1560'); bg.addColorStop(0.5, '#4a1d8c'); bg.addColorStop(1, '#22114d');
        g.fillStyle = bg; g.fillRect(0, 0, w, h);
        g.strokeStyle = '#ffc94d'; g.lineWidth = 14; g.strokeRect(10, 10, w - 20, h - 20);
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = `400 120px ${DISPLAY}`; g.fillStyle = '#ffd66b'; g.shadowColor = '#ffb627'; g.shadowBlur = 30;
        g.fillText('WOBBLE PREMIUM', w / 2, 128);
        g.shadowBlur = 0; g.font = `700 40px ${BODY}`; g.fillStyle = '#e9dcff';
        g.fillText('THE SUPPORTERS’ LOUNGE · THANK YOU!', w / 2, 230);
    }, false);
}

/** a small "WOBBLE PREMIUM" plate for the town portal (supporters only) */
function plateTexture(): THREE.CanvasTexture {
    return canvasTex(512, 160, (g, w, h) => {
        g.fillStyle = '#2b1560'; g.fillRect(0, 0, w, h);
        g.strokeStyle = '#ffc94d'; g.lineWidth = 10; g.strokeRect(6, 6, w - 12, h - 12);
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = `400 64px ${DISPLAY}`; g.fillStyle = '#ffd66b'; g.fillText('WOBBLE PREMIUM', w / 2, 66);
        g.font = `700 26px ${BODY}`; g.fillStyle = '#e9dcff'; g.fillText('SUPPORTERS ONLY · PRESS E', w / 2, 122);
    }, false);
}

/** the portal's shimmering film: a soft violet swirl, brightest in the middle */
function filmTexture(): THREE.CanvasTexture {
    return canvasTex(256, 256, (g, w, h) => {
        const r = g.createRadialGradient(w / 2, h * 0.55, 6, w / 2, h * 0.55, w * 0.62);
        r.addColorStop(0, 'rgba(255,240,255,0.95)'); r.addColorStop(0.35, 'rgba(196,120,255,0.75)'); r.addColorStop(1, 'rgba(90,40,200,0.15)');
        g.fillStyle = r; g.fillRect(0, 0, w, h);
        g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 3;
        for (let i = 0; i < 7; i++) { g.beginPath(); g.arc(w / 2, h * 0.55, 18 + i * 16, i, i + Math.PI * 1.2); g.stroke(); }
    }, false);
}

/** the label over the present: ready, or how long until the next one */
function drawLabel(g: CanvasRenderingContext2D, w: number, h: number, text: string, sub: string, ready: boolean): void {
    g.clearRect(0, 0, w, h);
    g.fillStyle = ready ? 'rgba(60, 20, 110, 0.78)' : 'rgba(30, 24, 60, 0.7)';
    g.beginPath(); g.roundRect(8, 8, w - 16, h - 16, 40); g.fill();
    g.strokeStyle = ready ? '#ffd66b' : 'rgba(255,255,255,0.35)'; g.lineWidth = 6; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `400 64px ${DISPLAY}`; g.fillStyle = ready ? '#ffd66b' : '#ffffff'; g.fillText(text, w / 2, h * 0.4);
    g.font = `700 30px ${BODY}`; g.fillStyle = '#e9dcff'; g.fillText(sub, w / 2, h * 0.75);
}

/** the arch's opening (8 wide, square up to 8.6 then round), for the portal's film */
function filmGeometry(): THREE.BufferGeometry {
    const s = new THREE.Shape();
    s.moveTo(-4, 0.6); s.lineTo(4, 0.6); s.lineTo(4, 8.6); s.absarc(0, 8.6, 4, 0, Math.PI, false); s.lineTo(-4, 0.6);
    const geo = new THREE.ShapeGeometry(s, 24);
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute, pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + 4) / 8, (pos.getY(i) - 0.6) / 12);
    return geo;
}

export function addPremium(c: TownBuildContext, hooks: PremiumHooks): () => void {
    const own = <T extends { dispose(): void }>(x: T): T => c.lib.own(x);
    const W = c.world, L = LOUNGE, Y = L.y, H = L.half;
    const offs: (() => void)[] = [];
    const mat = (name: string) => townMaterial(name, own, c.M.lamp);
    // place a model group (nodes starting with `prefix`) at a spot, turned `yaw`, scaled `k`; returns its meshes' group
    const place = (prefix: string, x: number, y: number, z: number, yaw = 0, k = 1, into?: THREE.Object3D): THREE.Group => {
        const grp = new THREE.Group();
        grp.position.set(x, y, z); grp.rotation.y = yaw; grp.scale.setScalar(k);
        for (const { mat: m, geo } of townSet('premium', (n) => n.startsWith(prefix))) {
            const mesh = new THREE.Mesh(own(geo), mat(m));
            mesh.castShadow = true; mesh.receiveShadow = true;
            grp.add(mesh);
        }
        if (into) into.add(grp); else c.addMesh(grp);
        return grp;
    };

    // ---------- the portal in town ----------
    const P = PREMIUM_PORTAL;
    const film = own(filmTexture());
    const filmM = own(new THREE.MeshBasicMaterial({ map: film, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }));
    const filmGeo = own(filmGeometry());
    const townFilm = c.addMesh(new THREE.Mesh(filmGeo, filmM));
    townFilm.position.set(P.x, P.y - SINK, P.z);
    // the pillars are solid, so nobody walks through the frame
    for (const s of [-1, 1]) W.solid(P.x + s * 4.7 - 0.7, P.y, P.z - 0.7, P.x + s * 4.7 + 0.7, P.y + 8.6, P.z + 0.7, null);
    c.addSign(P.x, P.y + 18.4, P.z, 7.5, 2.35, own(plateTexture()), 0);
    offs.push(c.addInteractable({ x: P.x, y: P.y, z: P.z + 1.5, r: 6, h: 9, text: 'Enter', obj: 'Wobble Premium', act: hooks.enter }));

    // ---------- the lounge: a floating slab with a crystal underneath ----------
    const floorM = c.cmat('#2a1f55', { rough: 0.35, metal: 0.2 });
    const trimM = c.cmat('#f0c25a', { rough: 0.26, metal: 1 });
    W.solid(L.x - H, Y - 2.5, L.z - H, L.x + H, Y, L.z + H, floorM);
    // a gold band round the slab's edge (under the floor's top, so only its sides show)
    W.deco(L.x - H - 0.4, Y - 1, L.z - H - 0.4, L.x + H + 0.4, Y - 0.05, L.z + H + 0.4, trimM);
    W.deco(L.x - H + 0.6, Y, L.z - H + 0.6, L.x + H - 0.6, Y + 0.04, L.z + H - 0.6, c.cmat('#4b3596', { rough: 0.2, metal: 0.3 }));
    // a gold inlay ring round the stage, and a walkway from the portal
    const ring = c.addMesh(new THREE.Mesh(own(new THREE.RingGeometry(16, 16.8, 64)), trimM));
    ring.rotation.x = -Math.PI / 2; ring.position.set(PRESENT.x, Y + 0.06, PRESENT.z);
    W.deco(L.x - 2.5, Y, PRESENT.z + 16.8, L.x + 2.5, Y + 0.06, L.z + H - 3, c.cmat('#6a3fd0', { rough: 0.3, emissive: '#3a1a90', ei: 0.4 }));
    const crystalM = own(new THREE.MeshStandardMaterial({ color: '#3b2580', roughness: 0.25, metalness: 0.3, emissive: '#5a2fd0', emissiveIntensity: 0.35, flatShading: true }));
    const under = c.addMesh(new THREE.Mesh(own(new THREE.CylinderGeometry(H * 1.41, 0.5, 46, 4, 1)), crystalM));
    under.rotation.y = Math.PI / 4; under.position.set(L.x, Y - 2.5 - 23, L.z);
    for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.3, r = H * (0.55 + (i % 3) * 0.12), len = 8 + (i % 4) * 4;
        const shard = c.addMesh(new THREE.Mesh(own(new THREE.ConeGeometry(1.6 + (i % 2), len, 5)), crystalM));
        shard.rotation.x = Math.PI; shard.position.set(L.x + Math.cos(a) * r, Y - 2.5 - len / 2, L.z + Math.sin(a) * r);
    }
    // glass railings all round (solid, so nobody falls off), with a gold rail on top
    const glassM = own(new THREE.MeshStandardMaterial({ color: '#cfe6ff', transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.2, depthWrite: false }));
    const rail = (x0: number, z0: number, x1: number, z1: number) => {
        W.solid(x0, Y, z0, x1, Y + 3.2, z1, null, { cam: false });
        const g = c.addMesh(new THREE.Mesh(own(new THREE.BoxGeometry(x1 - x0, 3, z1 - z0)), glassM));
        g.position.set((x0 + x1) / 2, Y + 1.5, (z0 + z1) / 2);
        W.deco(x0 - 0.1, Y + 3, z0 - 0.1, x1 + 0.1, Y + 3.3, z1 + 0.1, trimM);
    };
    rail(L.x - H, L.z - H, L.x + H, L.z - H + 0.4);
    rail(L.x - H, L.z + H - 0.4, L.x + H, L.z + H);
    rail(L.x - H, L.z - H, L.x - H + 0.4, L.z + H);
    rail(L.x + H - 0.4, L.z - H, L.x + H, L.z + H);
    // glowing lamp pillars at the corners
    const glowM = own(new THREE.MeshStandardMaterial({ color: '#c99bff', emissive: '#9b5cff', emissiveIntensity: 1.4, roughness: 0.3 }));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const px = L.x + sx * (H - 2), pz = L.z + sz * (H - 2);
        W.solid(px - 0.9, Y, pz - 0.9, px + 0.9, Y + 9, pz + 0.9, trimM);
        const orb = c.addMesh(new THREE.Mesh(own(new THREE.SphereGeometry(1.5, 20, 14)), glowM));
        orb.position.set(px, Y + 10.4, pz);
    }
    // the sign over the north edge
    c.addSign(L.x, Y + 12, L.z - H + 0.6, 34, 10, own(signTexture()), 0);
    for (const sx of [-1, 1]) W.solid(L.x + sx * 17.6 - 0.5, Y, L.z - H + 0.2, L.x + sx * 17.6 + 0.5, Y + 17.4, L.z - H + 1, trimM);

    // ---------- sofas: two each side facing the stage, and two at the back facing the way in ----------
    const sofas: [number, number, number][] = [
        [L.x - 22, L.z - 10, Math.PI / 2], [L.x - 22, L.z + 4, Math.PI / 2],
        [L.x + 22, L.z - 10, -Math.PI / 2], [L.x + 22, L.z + 4, -Math.PI / 2],
        [L.x - 10, L.z - 24, 0], [L.x + 10, L.z - 24, 0],
    ];
    for (const [x, z, yaw] of sofas) {
        // a sofa faces +z at yaw 0: two places on it, side by side
        const ax = Math.cos(yaw), az = -Math.sin(yaw);
        for (const s of [-1.8, 1.8]) c.addSeat(x + ax * s, Y + 2.2, z + az * s, yaw, 'Sofa');
    }

    // ---------- the stage and the present ----------
    const K = PRESENT.scale;
    W.solid(PRESENT.x - 8.6 * K * 0.72, Y, PRESENT.z - 8.6 * K * 0.72, PRESENT.x + 8.6 * K * 0.72, Y + 1.2 * K, PRESENT.z + 8.6 * K * 0.72, null);
    W.solid(PRESENT.x - 5.2 * K, Y + 1.2 * K, PRESENT.z - 5.2 * K, PRESENT.x + 5.2 * K, Y + 1.2 * K + 10.2 * K, PRESENT.z + 5.2 * K, null);
    const present = new THREE.Group();
    present.position.set(PRESENT.x, Y + 1.2 * K, PRESENT.z);
    c.addMesh(present);
    const lid = new THREE.Group();   // the lid and bow, which pop up when it opens
    present.add(lid);
    // until the models load: a plain purple box with a gold band
    const stand = c.addMesh(new THREE.Mesh(own(new THREE.CylinderGeometry(8.6 * K, 8.6 * K, 1.2 * K, 48)), c.cmat('#30245f')));
    stand.position.set(PRESENT.x, Y + 0.6 * K, PRESENT.z);
    const box = new THREE.Mesh(own(new THREE.BoxGeometry(10 * K, 10.2 * K, 10 * K)), c.cmat('#7a40e6'));
    box.position.y = 5.1 * K;
    present.add(box);
    // sparkles rising round it while it's ready
    const sparkN = 40;
    const sparkGeo = own(new THREE.BufferGeometry());
    const sparkPos = new Float32Array(sparkN * 3), sparkSeed = Array.from({ length: sparkN }, (_, i) => ({ a: (i / sparkN) * Math.PI * 2 + (i % 5), r: 6 * K + (i % 7), v: 1.5 + (i % 4) * 0.6, o: i * 0.37 }));
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    const sparkM = own(new THREE.PointsMaterial({ color: '#ffe28a', size: 0.7, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    const sparks = c.addMesh(new THREE.Points(sparkGeo, sparkM));
    sparks.position.set(PRESENT.x, Y, PRESENT.z);
    sparks.frustumCulled = false;
    // the label over it
    const labelTex = own(canvasTex(640, 200, () => {}, false));
    const labelCanvas = labelTex.image as HTMLCanvasElement;
    const label = c.addMesh(new THREE.Mesh(own(new THREE.PlaneGeometry(12, 3.75)), own(new THREE.MeshBasicMaterial({ map: labelTex, transparent: true, depthWrite: false, toneMapped: false }))));
    label.position.set(PRESENT.x, Y + 1.2 * K + 17 * K, PRESENT.z);
    offs.push(c.addInteractable({ x: PRESENT.x, y: Y, z: PRESENT.z + 5.2 * K + 1, r: 8, h: 6, text: 'Open', obj: 'Daily Present', act: hooks.open }));

    // ---------- the way back down ----------
    const back = { x: L.x, z: L.z + H - 4 };
    const loungeFilm = c.addMesh(new THREE.Mesh(filmGeo, filmM));
    loungeFilm.position.set(back.x, Y - SINK, back.z); loungeFilm.rotation.y = Math.PI;
    for (const s of [-1, 1]) W.solid(back.x + s * 4.7 - 0.7, Y, back.z - 0.7, back.x + s * 4.7 + 0.7, Y + 8.6, back.z + 0.7, null);
    offs.push(c.addInteractable({ x: back.x, y: Y, z: back.z - 1.5, r: 6, h: 9, text: 'Go back', obj: 'Town', act: hooks.leave }));

    // ---------- the models, once they're in ----------
    whenTownModels(() => {
        if (!townSet('premium', (n) => n.startsWith('present_')).length) return;   // the file didn't load: keep the boxes
        place('portal_', P.x, P.y - SINK, P.z);
        place('portal_', back.x, Y - SINK, back.z, Math.PI);
        stand.visible = false; box.visible = false;
        place('plinth_', PRESENT.x, Y, PRESENT.z, 0, K);
        place('present_body', 0, 0, 0, 0, 1, present);
        place('present_ribbon', 0, 0, 0, 0, 1, present);
        present.scale.setScalar(K);
        present.position.y = Y + 1.2 * K;
        // the lid and bow lift off together: the ribbon over the lid is part of the band, so it stays
        place('present_lid', 0, 0, 0, 0, 1, lid);
        place('present_bow', 0, 0, 0, 0, 1, lid);
        for (const [x, z, yaw] of sofas) place('sofa_', x, Y, z, yaw);
    });

    // ---------- moving it: a gentle sway and sparkles while it's ready, the lid popping when it opens ----------
    let shown = '', pop = 0, t0 = 0;
    const cam = new THREE.Vector3();
    const refreshLabel = (now: number): void => {
        const p = supportStore.getState().present;
        const ready = !p || p.ready;
        let text = 'DAILY PRESENT', sub = ready ? 'Ready to open · press E' : '';
        if (p && !p.ready) {
            const m = Math.max(1, Math.ceil((p.next - (now - loadedAt)) / 60000));
            text = 'SEE YOU TOMORROW'; sub = `Next present in ${m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`}${p.streak > 1 ? ` · ${p.streak} days in a row` : ''}`;
        }
        const key = text + sub;
        if (key === shown) return;
        shown = key;
        drawLabel(labelCanvas.getContext('2d')!, labelCanvas.width, labelCanvas.height, text, sub, ready);
        labelTex.needsUpdate = true;
        sparks.visible = ready;
    };
    let loadedAt = performance.now();
    let wasPresent = supportStore.getState().present;
    offs.push(supportStore.subscribe((s) => {
        if (s.present === wasPresent) return;
        // it just opened: pop the lid
        if (wasPresent?.ready && s.present && !s.present.ready) pop = performance.now();
        wasPresent = s.present; loadedAt = performance.now(); shown = '';
    }));
    refreshLabel(performance.now());
    label.onBeforeRender = (_r, _s, camera) => {
        const now = performance.now();
        camera.getWorldPosition(cam);
        label.rotation.y = Math.atan2(cam.x - label.position.x, cam.z - label.position.z);
        if (now - t0 < 1000 / 30) return;
        t0 = now;
        const t = now / 1000;
        refreshLabel(now);
        const ready = !supportStore.getState().present || supportStore.getState().present!.ready;
        present.rotation.y = Math.sin(t * 0.6) * 0.12;
        present.position.y = Y + 1.2 * K + (ready ? Math.abs(Math.sin(t * 2.2)) * 0.35 : 0);
        // the lid flies up and spins, then settles back
        const since = (now - pop) / 1000;
        if (pop && since < 2.4) {
            const k = since < 0.6 ? since / 0.6 : since > 1.6 ? Math.max(0, (2.4 - since) / 0.8) : 1;
            lid.position.y = k * 6; lid.rotation.y = since * 6;
        } else { lid.position.y = 0; lid.rotation.y = 0; }
        filmM.opacity = 0.75 + Math.sin(t * 2.4) * 0.2;
        film.rotation = t * 0.3; film.center.set(0.5, 0.55);
        if (ready) {
            for (let i = 0; i < sparkN; i++) {
                const s = sparkSeed[i]!, h = ((t * s.v + s.o) % 14);
                sparkPos[i * 3] = Math.cos(s.a + t * 0.3) * s.r; sparkPos[i * 3 + 1] = 1 + h * K; sparkPos[i * 3 + 2] = Math.sin(s.a + t * 0.3) * s.r;
            }
            sparkGeo.getAttribute('position').needsUpdate = true;
        }
    };
    // the town portal's film shimmers even when the lounge's label is out of view
    townFilm.onBeforeRender = () => { const t = performance.now() / 1000; filmM.opacity = 0.75 + Math.sin(t * 2.4) * 0.2; film.rotation = t * 0.3; film.center.set(0.5, 0.55); };
    return () => { for (const f of offs) f(); };
}
