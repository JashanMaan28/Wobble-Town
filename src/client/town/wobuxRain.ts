// Wobux rain in town: the coins the World drops (state/townLive.ts) fall from the sky, spinning, with a glow and a trail
// of sparkles, land on whatever is under them, and lie there bobbing in a column of light until someone walks into one
// (I ask the server for it; the server checks I'm near it) or it fades. Each coin is a gold disc with a W on both faces.

import * as THREE from 'three';
import { canvasTex } from '../engine/textures';
import { liveStore } from '../state/townLive';
import { COIN_FALL_MS, COIN_LIE_MS, COIN_REACH, type RainCoin } from '../../shared/townEvents';
import type { TownBuildContext } from './build';

export interface RainHooks {
    /** where I'm standing in town (null: not on my feet in town) */
    myPos(): { x: number; y: number; z: number } | null;
    /** the server's clock (the coins' times are the server's) */
    serverNow(): number;
    /** ask for a coin I walked into */
    pick(id: number): void;
    /** I'm a guest: coins can't be kept (said once a rain) */
    guest(): boolean;
    say(text: string): void;
    /** a little sound and sparkle when I pick one up */
    got?(x: number, y: number, z: number): void;
}

/** how high above where it lands a coin starts */
const DROP_H = 34;
const R = 0.75;

interface Live { c: RainCoin; g: THREE.Group; coin: THREE.Mesh; glow: THREE.Sprite; beam: THREE.Mesh; ground: number; asked: number; gone: number; mine: boolean }

export function addWobuxRain(c: TownBuildContext, hooks: RainHooks): () => void {
    const own = <T extends { dispose(): void }>(x: T): T => c.lib.own(x);
    const root = c.addMesh(new THREE.Group());
    // the coin: gold sides, a W stamped on each face
    const face = own(canvasTex(128, 128, (g, w, h) => {
        const gr = g.createRadialGradient(w / 2, h / 2, 6, w / 2, h / 2, w / 2);
        gr.addColorStop(0, '#fff3b0'); gr.addColorStop(0.7, '#ffc935'); gr.addColorStop(1, '#d98a00');
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
        g.lineWidth = 8; g.strokeStyle = '#fff6c9'; g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 12, 0, Math.PI * 2); g.stroke();
        g.font = '900 74px "Lilita One", "Fredoka Variable", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillStyle = '#b86b00'; g.fillText('W', w / 2 + 2, h / 2 + 5); g.fillStyle = '#fffbe6'; g.fillText('W', w / 2, h / 2 + 2);
    }));
    const side = own(new THREE.MeshStandardMaterial({ color: '#ffbf1f', metalness: 0.9, roughness: 0.25, emissive: '#ff9d00', emissiveIntensity: 0.35 }));
    const faceM = own(new THREE.MeshStandardMaterial({ map: face, metalness: 0.6, roughness: 0.3, emissive: '#ffb300', emissiveIntensity: 0.3, emissiveMap: face }));
    const geo = own(new THREE.CylinderGeometry(R, R, 0.16, 28));
    const mats = [side, faceM, faceM];
    // a soft glow round it, and a column of light while it lies on the ground, so you can spot it across the plaza
    const glowTex = own(canvasTex(64, 64, (g, w, h) => {
        const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        gr.addColorStop(0, 'rgba(255,240,170,1)'); gr.addColorStop(0.35, 'rgba(255,200,60,0.55)'); gr.addColorStop(1, 'rgba(255,170,0,0)');
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }, false));
    const glowM = own(new THREE.SpriteMaterial({ map: glowTex, color: '#ffd45c', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    const beamTex = own(canvasTex(4, 64, (g, w, h) => {
        const gr = g.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.85)');
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }, false));
    const beamGeo = own(new THREE.CylinderGeometry(0.5, 0.9, 9, 16, 1, true));
    // sparkles: a small pool of points that trail the falling coins and burst where one's picked up
    const SP = 240;
    const spPos = new Float32Array(SP * 3), spVel = new Float32Array(SP * 3), spLife = new Float32Array(SP);
    const spGeo = own(new THREE.BufferGeometry());
    spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
    const spM = own(new THREE.PointsMaterial({ map: glowTex, color: '#fff0a0', size: 0.6, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    const sparks = new THREE.Points(spGeo, spM);
    sparks.frustumCulled = false;
    root.add(sparks);
    let spNext = 0;
    const spark = (x: number, y: number, z: number, speed: number): void => {
        const i = spNext++ % SP;
        spPos[i * 3] = x; spPos[i * 3 + 1] = y; spPos[i * 3 + 2] = z;
        spVel[i * 3] = (Math.random() - 0.5) * speed; spVel[i * 3 + 1] = Math.random() * speed; spVel[i * 3 + 2] = (Math.random() - 0.5) * speed;
        spLife[i] = 0.6 + Math.random() * 0.5;
    };
    for (let i = 0; i < SP; i++) spPos[i * 3 + 1] = -9999;

    const live = new Map<number, Live>();
    /** the ground under a coin: what's below a little over the height it was dropped near (so not a roof above) */
    const groundUnder = (x: number, y: number, z: number): number => {
        const from = y + 3, t = c.world.rayCast(x, from, z, 0, -1, 0, 80);
        return t < 80 ? from - t : y;
    };
    const add = (co: RainCoin): void => {
        const g = new THREE.Group();
        const coin = new THREE.Mesh(geo, mats);
        coin.rotation.x = Math.PI / 2;   // stand it on its edge
        const glow = new THREE.Sprite(glowM);
        glow.scale.setScalar(3.2);
        const beamM = own(new THREE.MeshBasicMaterial({ map: beamTex, color: '#ffd45c', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
        const beam = new THREE.Mesh(beamGeo, beamM);
        beam.position.y = 4.5;
        g.add(coin, glow, beam);
        root.add(g);
        live.set(co.id, { c: co, g, coin, glow, beam, ground: groundUnder(co.x, co.y, co.z), asked: 0, gone: 0, mine: false });
    };
    const drop = (l: Live): void => { l.g.removeFromParent(); (l.beam.material as THREE.Material).dispose(); live.delete(l.c.id); };

    let saidGuest = '';
    let raf = 0, last = performance.now();
    const frame = (): void => {
        raf = 0;
        const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
        const sNow = hooks.serverNow(), me = hooks.myPos(), t = now / 1000;
        for (const l of live.values()) {
            const age = sNow - l.c.at;
            if (l.gone) {
                // picked up: it jumps, swells and fades
                const k = (now - l.gone) / 350;
                if (k >= 1) { drop(l); continue; }
                l.g.position.y += dt * (l.mine ? 9 : 4);
                l.g.scale.setScalar(1 + k * 0.8);
                l.coin.visible = k < 0.7;
                l.glow.material.opacity = 1 - k;
                continue;
            }
            const fall = Math.min(1, Math.max(0, age / COIN_FALL_MS));
            const y = l.ground + 1.1 + (1 - fall * fall) * DROP_H + (fall >= 1 ? Math.sin(t * 2.6 + l.c.id) * 0.18 : 0);
            l.g.position.set(l.c.x, y, l.c.z);
            l.coin.rotation.z = t * (fall < 1 ? 9 : 2.4) + l.c.id;
            const bm = l.beam.material as THREE.MeshBasicMaterial;
            // fades over its last few seconds
            const left = COIN_FALL_MS + COIN_LIE_MS - age, fade = Math.max(0, Math.min(1, left / 3000));
            bm.opacity = fall >= 1 ? 0.45 * fade * (0.8 + Math.sin(t * 3 + l.c.id) * 0.2) : 0;
            l.g.scale.setScalar(fade < 1 ? 0.5 + fade * 0.5 : 1);
            if (fall < 1 && Math.random() < 0.7) spark(l.c.x + (Math.random() - 0.5), y + 0.6, l.c.z + (Math.random() - 0.5), 1.2);
            else if (Math.random() < 0.05) spark(l.c.x + (Math.random() - 0.5) * 1.4, y, l.c.z + (Math.random() - 0.5) * 1.4, 1.5);
            // walked into it (once it's low enough to reach): ask for it
            if (me && fall > 0.85 && Math.hypot(me.x - l.c.x, me.z - l.c.z) <= COIN_REACH && Math.abs(me.y + 1 - y) < 3.2) {
                if (hooks.guest()) {
                    const rain = liveStore.getState().rain?.id ?? 'x';
                    if (saidGuest !== rain) { saidGuest = rain; hooks.say('Make a free account to keep the Wobux you pick up!'); }
                } else if (now - l.asked > 1500) { l.asked = now; hooks.pick(l.c.id); }
            }
        }
        // the sparkles drift up and die out
        for (let i = 0; i < SP; i++) {
            if (spLife[i]! <= 0) continue;
            spLife[i]! -= dt;
            if (spLife[i]! <= 0) { spPos[i * 3 + 1] = -9999; continue; }
            spPos[i * 3] += spVel[i * 3]! * dt; spPos[i * 3 + 1] += spVel[i * 3 + 1]! * dt; spPos[i * 3 + 2] += spVel[i * 3 + 2]! * dt;
        }
        (spGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        if (live.size || spLife.some((v) => v > 0)) raf = requestAnimationFrame(frame);
    };
    const wake = (): void => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };

    const sync = (): void => {
        const s = liveStore.getState();
        for (const co of s.coins.values()) if (!live.has(co.id)) add(co);
        // picked up or faded: the pop (a burst of sparkles if it was mine)
        for (const l of live.values()) {
            if (l.gone || s.coins.has(l.c.id)) continue;
            l.gone = performance.now(); l.mine = s.gone.some((g) => g.id === l.c.id && g.mine);
            if (l.mine) {
                for (let i = 0; i < 26; i++) spark(l.g.position.x, l.g.position.y, l.g.position.z, 6);
                hooks.got?.(l.g.position.x, l.g.position.y, l.g.position.z);
            }
        }
        if (live.size) wake();
    };
    sync();
    const off = liveStore.subscribe(sync);
    return () => { off(); if (raf) cancelAnimationFrame(raf); for (const l of [...live.values()]) drop(l); root.removeFromParent(); };
}
