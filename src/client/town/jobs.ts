// Jobs around town, in the world: the job board on the path east of the spawn pad (press E to open it), and while a
// shift is on, a tall beam of the job's colour over the next stop with a bobbing badge and something to pick up
// (litter for the sweeper, a parcel for the courier), and a glowing arrow at my feet pointing the way to it. The
// shift itself is the World's (state/jobs.ts).

import * as THREE from 'three';
import { canvasTex } from '../engine/textures';
import type { TownBuildContext } from './build';
import { JOBS, JOB_BOARD, JOB_IDS, jobChips, type JobId } from '../../shared/jobs';
import { jobStore, myJobPlace, openJobBoard } from '../state/jobs';
import { setTool, setToolMaker, useTool, type ToolKind } from '../engine/avatar/tool';
import { townMaterial, townSet, whenTownModels } from './models';
import type { Character } from '../engine/character';
import type { NetClient } from '../net/types';
import type { PlayerId } from '../../shared/protocol';

const ICON: Record<JobId, string> = { sweeper: '🧹', gardener: '💧', courier: '📦' };

function boardTexture(): THREE.CanvasTexture {
    return canvasTex(1024, 680, (g, w, h) => {
        const bg = g.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#22305f'); bg.addColorStop(1, '#141a3c');
        g.fillStyle = bg; g.fillRect(0, 0, w, h);
        g.strokeStyle = '#ffcf4a'; g.lineWidth = 16; g.strokeRect(8, 8, w - 16, h - 16);
        g.strokeStyle = 'rgba(255, 207, 74, 0.35)'; g.lineWidth = 4; g.strokeRect(30, 30, w - 60, h - 60);
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = '900 104px system-ui, sans-serif'; g.fillStyle = '#ffd24a';
        g.shadowColor = 'rgba(255, 190, 40, 0.8)'; g.shadowBlur = 24;
        g.fillText('JOB BOARD', w / 2, 112);
        g.shadowBlur = 0;
        g.font = '700 38px system-ui, sans-serif'; g.fillStyle = '#cfd6ff';
        g.fillText('Earn Gold Chips + Pass XP', w / 2, 192);
        JOB_IDS.forEach((j, i) => {
            const y = 278 + i * 108, d = JOBS[j];
            g.fillStyle = 'rgba(255, 255, 255, 0.07)';
            g.beginPath(); g.roundRect(70, y - 44, w - 140, 88, 22); g.fill();
            g.fillStyle = d.color; g.beginPath(); g.roundRect(70, y - 44, 14, 88, 7); g.fill();
            g.textAlign = 'left'; g.font = '56px system-ui, sans-serif'; g.fillText(ICON[j], 104, y + 4);
            g.font = '800 44px system-ui, sans-serif'; g.fillStyle = '#ffffff'; g.fillText(d.title, 184, y + 2);
            g.textAlign = 'right'; g.font = '900 44px system-ui, sans-serif'; g.fillStyle = '#ffd24a'; g.fillText(`GC ${jobChips(j)}`, w - 96, y + 2);
        });
        g.textAlign = 'center'; g.font = '800 40px system-ui, sans-serif'; g.fillStyle = '#7ef0c0';
        g.fillText('PRESS E TO WORK', w / 2, h - 66);
    }, false);
}

function badgeTexture(j: JobId): THREE.CanvasTexture {
    return canvasTex(256, 256, (g, w, h) => {
        const c = JOBS[j].color;
        g.fillStyle = c; g.shadowColor = c; g.shadowBlur = 30;
        g.beginPath(); g.arc(w / 2, h / 2, 96, 0, Math.PI * 2); g.fill();
        g.shadowBlur = 0; g.lineWidth = 12; g.strokeStyle = '#ffffff'; g.stroke();
        g.font = '120px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(ICON[j], w / 2, h / 2 + 8);
    }, false);
}

function beamTexture(): THREE.CanvasTexture {
    return canvasTex(8, 256, (g, w, h) => {
        const gr = g.createLinearGradient(0, h, 0, 0);
        gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }, false);
}

export function addJobs(c: TownBuildContext): () => void {
    const own = <T extends { dispose(): void }>(x: T): T => c.lib.own(x);
    const B = JOB_BOARD, Y = 0.5;
    makeJobTools(own, c.M.lamp);

    // ---------- the job board: two gold-capped posts, the board facing the path, a little roof ----------
    const postM = c.cmat('#3b2a1e', { rough: 0.7 }), goldM = c.cmat('#ffcf4a', { rough: 0.3, metal: 0.8, emissive: '#ffb020', ei: 0.25 });
    for (const s of [-1, 1]) {
        c.world.solid(B.x + s * 4 - 0.35, Y, B.z - 0.35, B.x + s * 4 + 0.35, Y + 7, B.z + 0.35, postM);
        c.world.deco(B.x + s * 4 - 0.5, Y + 7, B.z - 0.5, B.x + s * 4 + 0.5, Y + 7.4, B.z + 0.5, goldM);
    }
    c.world.solid(B.x - 4, Y + 1.6, B.z - 0.25, B.x + 4, Y + 6.6, B.z - 0.05, postM);
    c.world.deco(B.x - 4.6, Y + 7.4, B.z - 1.2, B.x + 4.6, Y + 7.8, B.z + 1, c.cmat('#2a5d8f', { rough: 0.5 }));
    c.world.deco(B.x - 4.7, Y + 7.25, B.z + 0.95, B.x + 4.7, Y + 7.45, B.z + 1.1, goldM);
    c.addSign(B.x, Y + 4.1, B.z, 7.6, 5.05, own(boardTexture()), 0);
    const offI = c.addInteractable({ x: B.x, y: Y, z: B.z + 2.5, r: 5, h: 5, text: 'Work', obj: 'Job Board', act: () => openJobBoard() });

    // ---------- the marker over the next stop ----------
    const marker = new THREE.Group();
    marker.visible = false;
    c.addMesh(marker);
    const beamM = own(new THREE.MeshBasicMaterial({ map: own(beamTexture()), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false }));
    const beam = new THREE.Mesh(own(new THREE.CylinderGeometry(1.1, 1.6, 70, 24, 1, true)), beamM);
    beam.position.y = 35;
    marker.add(beam);
    const ringM = own(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }));
    const ring = new THREE.Mesh(own(new THREE.RingGeometry(2.4, 3, 48)), ringM);
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.08;
    marker.add(ring);
    const badges = Object.fromEntries(JOB_IDS.map((j) => [j, own(new THREE.SpriteMaterial({ map: own(badgeTexture(j)), depthTest: false, transparent: true, toneMapped: false }))])) as Record<JobId, THREE.SpriteMaterial>;
    const badge = new THREE.Sprite(badges.sweeper);
    badge.scale.set(3.2, 3.2, 1); badge.renderOrder = 10;
    marker.add(badge);
    // something to pick up: litter (a crumpled can and a bag) or a parcel
    const litter = new THREE.Group();
    litter.add(Object.assign(new THREE.Mesh(own(new THREE.CylinderGeometry(0.22, 0.22, 0.5, 12)), c.cmat('#e2463c', { rough: 0.4, metal: 0.5 })), {}));
    litter.children[0]!.rotation.z = Math.PI / 2; litter.children[0]!.position.set(0.3, 0.22, 0);
    const bag = new THREE.Mesh(own(new THREE.IcosahedronGeometry(0.42, 0)), c.cmat('#d9d4c4', { rough: 0.9 }));
    bag.position.set(-0.35, 0.32, 0.2); litter.add(bag);
    marker.add(litter);
    // the courier carries the parcel: where it goes there's a welcome mat to set it down on
    const parcel = new THREE.Mesh(own(new THREE.BoxGeometry(2.4, 0.08, 1.5)), c.cmat('#9c2f45', { rough: 0.95 }));
    parcel.position.y = 0.05;
    const trim = new THREE.Mesh(own(new THREE.BoxGeometry(2.0, 0.1, 1.1)), c.cmat('#e9c46a', { rough: 0.9 }));
    parcel.add(trim);
    const inner = new THREE.Mesh(own(new THREE.BoxGeometry(1.8, 0.12, 0.9)), c.cmat('#9c2f45', { rough: 0.95 }));
    parcel.add(inner);
    marker.add(parcel);

    // ---------- the arrow at my feet, pointing to the next stop ----------
    // a chevron in the job's colour on a dark outline, out in front of me the way I need to go; it nudges forward and
    // back, and fades as I get to the stop (the beam takes over there)
    const arrowShape = new THREE.Shape([[0, 1.5], [1.15, 0.15], [0.48, 0.15], [0.48, -1.05], [-0.48, -1.05], [-0.48, 0.15], [-1.15, 0.15]].map(([x, y]) => new THREE.Vector2(x, y)));
    const arrowGeo = own(new THREE.ExtrudeGeometry(arrowShape, { depth: 0.22, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.05, bevelSegments: 1 }));
    const arrowM = own(new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, fog: false }));
    const edgeM = own(new THREE.MeshBasicMaterial({ color: '#1d2350', transparent: true, fog: false }));
    const arrow = new THREE.Group();
    const face = new THREE.Mesh(arrowGeo, arrowM), edge = new THREE.Mesh(arrowGeo, edgeM);
    // the shape's +y points along -z, its tip lifted a little so it faces the camera behind me rather than lying flat
    for (const m of [face, edge]) { m.rotation.x = -Math.PI / 2 + 0.45; m.frustumCulled = false; arrow.add(m); }
    edge.scale.set(1.16, 1.16, 1); edge.position.set(0, -0.04, 0.06); face.position.y = 0.04;
    face.renderOrder = 3; edge.renderOrder = 2;
    arrow.visible = false;
    c.addMesh(arrow);
    face.onBeforeRender = () => {
        const s = jobStore.getState().shift, me = myJobPlace();
        const stop = s && s.i < s.stops.length ? s.stops[s.i]! : null;
        if (!stop || !me) { arrowM.opacity = edgeM.opacity = 0; return; }
        const dx = stop.x - me.x, dz = stop.z - me.z, d = Math.hypot(dx, dz) || 1;
        const t = performance.now() / 1000, out = 4.2 + Math.sin(t * 4) * 0.4;
        arrow.position.set(me.x + (dx / d) * out, me.y + 0.9 + Math.sin(t * 2) * 0.1, me.z + (dz / d) * out);
        arrow.rotation.y = Math.atan2(-dx, -dz);
        // gone once I'm at the stop, faded in over the last few metres
        const a = Math.min(1, Math.max(0, (d - stop.r - 1) / 5));
        arrowM.opacity = 0.95 * a; edgeM.opacity = 0.7 * a;
        arrow.scale.setScalar(1.55 + Math.sin(t * 4) * 0.07);
    };

    let job: JobId | null = null;
    beam.onBeforeRender = () => {
        const t = performance.now() / 1000;
        badge.position.y = 5.2 + Math.sin(t * 2.4) * 0.35;
        ring.scale.setScalar(1 + (t % 1.2) * 0.25);
        ringM.opacity = 0.85 - (t % 1.2) * 0.55;
        litter.rotation.y = t * 0.6;
    };
    const show = () => {
        const s = jobStore.getState().shift;
        if (!s || s.i >= s.stops.length) { marker.visible = false; arrow.visible = false; return; }
        const stop = s.stops[s.i]!;
        if (job !== s.j) {
            job = s.j;
            const col = new THREE.Color(JOBS[s.j].color);
            beamM.color.copy(col); ringM.color.copy(col); arrowM.color.copy(col);
            badge.material = badges[s.j];
        }
        marker.position.set(stop.x, Y, stop.z);
        litter.visible = s.j === 'sweeper';
        parcel.visible = s.j === 'courier';
        marker.visible = true;
        arrow.visible = true;
    };
    show();
    const unsub = jobStore.subscribe(show);
    return () => { unsub(); offI(); };
}

/** each job's tool */
export const JOB_TOOL: Record<JobId, ToolKind> = { sweeper: 'broom', gardener: 'can', courier: 'parcel' };
const TOOL_PREFIX: Record<ToolKind, string> = { broom: 'broom_', can: 'can_', parcel: 'parcel_' };

/** hand the engine the tools' meshes (from jobtools.glb, once it has loaded): one merged mesh per material */
export function makeJobTools(own: <T extends { dispose(): void }>(x: T) => T, lamp: THREE.Material): void {
    whenTownModels(() => {
        const sets = new Map<ToolKind, { geo: THREE.BufferGeometry; mat: THREE.Material }[]>();
        const mats = new Map<string, THREE.Material>();
        for (const k of Object.keys(TOOL_PREFIX) as ToolKind[]) {
            const list = townSet('jobtools', (n) => n.startsWith(TOOL_PREFIX[k])).map(({ mat, geo }) => {
                let m = mats.get(mat);
                if (!m) { m = townMaterial(mat, own, lamp); mats.set(mat, m); }
                return { geo: own(geo), mat: m };
            });
            if (list.length) sets.set(k, list);
        }
        setToolMaker((k) => {
            const l = sets.get(k);
            if (!l) return null;
            const g = new THREE.Group();
            for (const p of l) { const m = new THREE.Mesh(p.geo, p.mat); m.castShadow = true; g.add(m); }
            return g;
        });
    });
}

/** follow who's holding which tool (the World says: jtool) and when they use it at a stop (jact) */
export function bindJobTools(net: NetClient, charOf: (id: PlayerId) => Character | null): () => void {
    const want = new Map<PlayerId, JobId>();
    const off = net.on('jtool', (m) => {
        const ch = charOf(m.id);
        if (m.t === 'jact') { if (ch) useTool(ch); return; }
        if (m.j) want.set(m.id, m.j); else want.delete(m.id);
        if (ch) setTool(ch, m.j ? JOB_TOOL[m.j] : null);
    });
    // someone who wasn't drawn yet when they picked theirs up (far off, just joined) gets it when they appear
    const timer = setInterval(() => {
        for (const [id, j] of want) { const ch = charOf(id); if (ch && ch.tool?.kind !== JOB_TOOL[j]) setTool(ch, JOB_TOOL[j]); }
    }, 500);
    const offS = net.on('status', (st) => { if (st !== 'on') want.clear(); });
    return () => { off(); offS(); clearInterval(timer); };
}
