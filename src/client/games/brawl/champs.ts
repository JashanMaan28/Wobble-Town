// The six champions: a punch combo (in sim.ts), four powers and an ultimate each. Every number is the old game's.
// A move gets the simulation (B), the fighter and an aim; its hits go through B so they work online too.

import * as THREE from 'three';
import { clamp } from '../../engine/math';
import { CHAMP_INFO, type ChampId } from './info';
import type { Act, BrawlApi, Champ, Fighter, Move } from './model';
import { chest, faceAim, flat, fwdOf, rnd } from './geom';
// each move's icon (raw SVG from the icon set, drawn as a sticker by the HUD and the touch buttons)
import i_meteor from '@phosphor-icons/core/fill/meteor-fill.svg?raw';
import i_flame from '@phosphor-icons/core/fill/flame-fill.svg?raw';
import i_fire_simple from '@phosphor-icons/core/fill/fire-simple-fill.svg?raw';
import i_shooting_star from '@phosphor-icons/core/fill/shooting-star-fill.svg?raw';
import i_fire from '@phosphor-icons/core/fill/fire-fill.svg?raw';
import i_diamonds_four from '@phosphor-icons/core/fill/diamonds-four-fill.svg?raw';
import i_mountains from '@phosphor-icons/core/fill/mountains-fill.svg?raw';
import i_snowflake from '@phosphor-icons/core/fill/snowflake-fill.svg?raw';
import i_sneaker_move from '@phosphor-icons/core/fill/sneaker-move-fill.svg?raw';
import i_cloud_snow from '@phosphor-icons/core/fill/cloud-snow-fill.svg?raw';
import i_lightning from '@phosphor-icons/core/fill/lightning-fill.svg?raw';
import i_sparkle from '@phosphor-icons/core/fill/sparkle-fill.svg?raw';
import i_chain from '@phosphor-icons/core/fill/lightning-a-fill.svg?raw';
import i_hand_fist from '@phosphor-icons/core/fill/hand-fist-fill.svg?raw';
import i_cloud_lightning from '@phosphor-icons/core/fill/cloud-lightning-fill.svg?raw';
import i_wind from '@phosphor-icons/core/fill/wind-fill.svg?raw';
import i_tornado from '@phosphor-icons/core/fill/tornado-fill.svg?raw';
import i_arrow_fat_lines_up from '@phosphor-icons/core/fill/arrow-fat-lines-up-fill.svg?raw';
import i_moon from '@phosphor-icons/core/fill/moon-fill.svg?raw';
import i_hurricane from '@phosphor-icons/core/fill/hurricane-fill.svg?raw';
import i_sphere from '@phosphor-icons/core/fill/sphere-fill.svg?raw';
import i_footprints from '@phosphor-icons/core/fill/footprints-fill.svg?raw';
import i_hand_grabbing from '@phosphor-icons/core/fill/hand-grabbing-fill.svg?raw';
import i_ghost from '@phosphor-icons/core/fill/ghost-fill.svg?raw';
import i_circle_half from '@phosphor-icons/core/fill/circle-half-fill.svg?raw';
import i_cube from '@phosphor-icons/core/fill/cube-fill.svg?raw';
import i_cow from '@phosphor-icons/core/fill/cow-fill.svg?raw';
import i_hammer from '@phosphor-icons/core/fill/hammer-fill.svg?raw';
import i_shield from '@phosphor-icons/core/fill/shield-fill.svg?raw';
import i_quake from '@phosphor-icons/core/fill/seal-fill.svg?raw';

const V = THREE.Vector3;
const UP = new V(0, 1, 0);

/** a move that ends when it lands */
function land(f: Fighter, a: Act, fn: () => void): void { if (f.ground && a.t > 0.12) { fn(); f.act = null; } }

const info = (id: ChampId) => ({ id, ...CHAMP_INFO[id] });

const blaze: Champ = {
    ...info('blaze'), rec: 1,
    moves: [
        {
            name: 'Fireball', icon: i_meteor, cd: 2.2, ai: [8, 55], desc: 'Throw a fireball that explodes on contact.',
            run(B, f, A) { faceAim(f, A); B.act(f, 0.26, 'cast', 0.5); B.after(f, 0.1, () => { B.snd('fire', f.pos); B.shoot(f, A, { kind: 'orb', size: 1.15, color: '#ff6a2b', trail: '#ff8a3b', speed: 85, r: 1.4, life: 1.3, aoe: 4.5, dmg: 9, kb: 12, g: 0.34, ang: 0.45 }); }); },
        },
        {
            name: 'Flame Dash', mob: true, icon: i_flame, cd: 5, ai: [4, 22], desc: 'Rocket forward wrapped in fire, popping enemies up. Works in the air.',
            run(B, f, A) {
                faceAim(f, A); const dir = A.flat.clone(), set = new Set<Fighter>(); B.snd('fire', f.pos); if (!f.ground) f.vel.y = Math.max(f.vel.y, 14);
                B.act(f, 0.3, 'dash', 0, {
                    lockVel: true, lockYaw: true,
                    tick(f) { f.vel.x = dir.x * 75; f.vel.z = dir.z * 75; B.fx.particle(chest(f, 2.5), new V(rnd() * 6, 3, rnd() * 6), 0.5, 1, '#ff6a2b', 2.4, -4, 1); B.hitSphere(f, chest(f), 2.8, { dmg: 8, kb: 14, g: 0.32, ang: 0.8, dir }, set); },
                    onEnd() { f.vel.x *= 0.3; f.vel.z *= 0.3; },
                });
            },
        },
        {
            name: 'Eruption', icon: i_fire_simple, cd: 7, ai: [0, 9], desc: 'Slam the ground and blast everyone nearby straight up.',
            run(B, f) {
                B.act(f, 0.55, 'raise', 0.1);
                B.after(f, 0.28, () => { const c = f.pos.clone(); B.hitAround(f, c, 9, { dmg: 13, kb: 18, g: 0.5, ang: 1.15 }); B.fx.ring(c, '#ff6a2b', 11); B.fx.pillar(c, '#ff8a3b', 16, 5, 0.5); B.fx.burst(c.clone().add(new V(0, 2, 0)), '#ffb347', 30, 26, 0.8, 0.6, -10); B.snd('fire', c); B.shakeAt(f.me ? 0.5 : 0.2); });
            },
        },
        {
            name: 'Meteor Kick', mob: true, icon: i_shooting_star, cd: 8, ai: [10, 34], desc: 'Leap up and crash down on a spot, exploding on landing.',
            run(B, f, A) {
                faceAim(f, A);
                const tp = (A.tgt ? A.tgt.pos : A.point).clone(), h = flat(tp.clone().sub(f.pos)), dist = Math.min(34, Math.hypot(tp.x - f.pos.x, tp.z - f.pos.z));
                let dd = dist; tp.copy(f.pos).addScaledVector(h, dd);
                while (dd > 0 && B.platTop(tp.clone().setY(f.pos.y + 30)) === null) { dd -= 2; tp.copy(f.pos).addScaledVector(h, Math.max(0, dd)); }
                const pu = B.platTop(tp.clone().setY(f.pos.y + 30));
                tp.y = A.tgt ? A.tgt.pos.y : pu !== null ? pu : f.pos.y - 40;
                const dist2 = Math.max(0, dd);
                B.act(f, 1.3, 'kick', 0, {
                    lockVel: true, noGrav: true, lockYaw: true,
                    tick(f, _dt, a) {
                        if (a.t < 0.32) { f.vel.set(h.x * dist2 * 0.9, 34, h.z * dist2 * 0.9); return; }
                        const d = tp.clone().add(new V(0, -2, 0)).sub(f.pos); f.vel.copy(d.normalize().multiplyScalar(95)); B.fx.particle(chest(f, 1), new V(0, 6, 0), 0.4, 1.2, '#ff6a2b', 2.5, 0, 1);
                        land(f, a, () => { const c = f.pos.clone(); B.hitAround(f, c, 7.5, { dmg: 12, kb: 17, g: 0.47, ang: 0.75 }); B.fx.ring(c, '#ff6a2b', 9); B.fx.blast(c, '#ff8a3b', 6); B.fx.burst(c, '#ffb347', 24, 24, 0.7, 0.5); B.snd('earth', c); B.snd('fire', c); f.vel.set(0, 0, 0); });
                    },
                });
                B.snd('jump', f.pos);
            },
        },
    ],
    ult: {
        name: 'Inferno', icon: i_fire, ai: [0, 13], desc: 'Charge up, then detonate a huge firestorm around you.',
        run(B, f) {
            B.act(f, 1.0, 'raise', 0, { armor: true }); f.armorT = Math.max(f.armorT, 0.7); B.snd('ult', f.pos);
            for (let i = 0; i < 3; i++) B.after(f, i * 0.18, () => B.fx.ring(f.pos, '#ff6a2b', 6 - i, 0.35), true);
            B.after(f, 0.6, () => { const c = f.pos.clone(); B.hitAround(f, c, 18, { dmg: 28, kb: 30, g: 0.75, ang: 0.7, unblock: true }, null, 14, 8); B.fx.blast(c.clone().add(new V(0, 2, 0)), '#ff6a2b', 19, 0.7, 1.4); B.fx.ring(c, '#ffb347', 22, 0.6); B.fx.pillar(c, '#ff4b2b', 30, 8, 0.8); B.fx.burst(c.clone().add(new V(0, 3, 0)), '#ffb347', 70, 45, 1.1, 0.9, -8); B.snd('ko', c); B.shakeAt(1.2); }, true);
        },
    },
};

const frost: Champ = {
    ...info('frost'), rec: 3,
    moves: [
        {
            name: 'Ice Shards', icon: i_diamonds_four, cd: 2.8, ai: [6, 50], desc: 'Fire three shards that slow whoever they hit.',
            run(B, f, A) {
                faceAim(f, A); B.act(f, 0.25, 'cast', 0.5);
                B.after(f, 0.08, () => { B.snd('ice', f.pos); for (const s of [-0.13, 0, 0.13]) { const d = A.dir.clone().applyAxisAngle(UP, s); B.shoot(f, A, { kind: 'shard', dir: d, color: '#9fe8ff', trail: '#6fd8ff', size: 1, speed: 100, r: 1.2, life: 0.9, dmg: 5, kb: 7, g: 0.15, ang: 0.35, slow: 1.6, stun: 0.25 }); } });
            },
        },
        {
            name: 'Glacier Spike', icon: i_mountains, cd: 6, ai: [3, 24], desc: 'A line of ice spikes bursts out of the ground ahead, launching enemies.',
            run(B, f, A) {
                faceAim(f, A); const dir = A.flat.clone(), o = f.pos.clone(), set = new Set<Fighter>(); B.act(f, 0.4, 'slam', 0.1); B.snd('ice', f.pos);
                for (let i = 0; i < 6; i++) B.after(f, 0.12 + i * 0.06, () => { const c = o.clone().addScaledVector(dir, 4 + i * 4); B.fx.spike(c); B.hitAround(f, c, 3.4, { dmg: 11, kb: 18, g: 0.52, ang: 1.25 }, set, 6, 3); B.fx.burst(c, '#bff3ff', 6, 12, 0.5, 0.4); });
            },
        },
        {
            name: 'Frost Nova', icon: i_snowflake, cd: 8, ai: [0, 9], desc: 'Freeze everyone around you solid for a moment.',
            run(B, f) {
                B.act(f, 0.4, 'raise', 0);
                B.after(f, 0.18, () => { const c = f.pos.clone(); B.hitAround(f, c, 10, { dmg: 7, kb: 5, g: 0.05, ang: 0.4, freeze: 1.15 }); B.fx.ring(c, '#9fe8ff', 12, 0.5); B.fx.blast(c.clone().add(new V(0, 2, 0)), '#6fd8ff', 9, 0.4); B.fx.burst(c.clone().add(new V(0, 2, 0)), '#ffffff', 30, 28, 0.5, 0.6); B.snd('ice', c); });
            },
        },
        {
            name: 'Ice Slide', mob: true, icon: i_sneaker_move, cd: 4.5, ai: [5, 20], desc: 'Slide forward on a sheet of ice and bowl people over. Gives a lift in the air.',
            run(B, f, A) {
                faceAim(f, A); const dir = A.flat.clone(), set = new Set<Fighter>(); if (!f.ground) f.vel.y = Math.max(f.vel.y, 22); B.snd('ice', f.pos);
                B.act(f, 0.45, 'dash', 0, {
                    lockVel: true, lockYaw: true,
                    tick(f) { f.vel.x = dir.x * 60; f.vel.z = dir.z * 60; B.fx.particle(f.pos.clone().add(new V(0, 0.4, 0)), new V(rnd() * 4, 2, rnd() * 4), 0.5, 0.7, '#bff3ff', 1.8, 0, 1); B.hitSphere(f, chest(f, 2), 2.6, { dmg: 8, kb: 14, g: 0.38, ang: 0.55, dir, slow: 1.2 }, set); },
                    onEnd() { f.vel.x *= 0.35; f.vel.z *= 0.35; },
                });
            },
        },
    ],
    ult: {
        name: 'Blizzard', icon: i_cloud_snow, ai: [0, 15], desc: 'Summon a blizzard around you that freezes, drags and finally blows enemies away.',
        run(B, f) {
            B.act(f, 0.5, 'raise', 0); B.snd('ult', f.pos); B.fx.storm(f, 3.6);
            for (let i = 0; i < 11; i++) B.after(f, 0.3 + i * 0.3, () => {
                const c = f.pos.clone();
                for (let k = 0; k < 14; k++) { const a = Math.random() * 7, r = Math.random() * 16; B.fx.particle(c.clone().add(new V(Math.cos(a) * r, 2 + Math.random() * 9, Math.sin(a) * r)), new V(-Math.sin(a) * 18, -6, Math.cos(a) * 18), 0.6, 0.45, '#ffffff', 2, 0, 0); }
                for (const t of B.enemies(f)) { const d = Math.hypot(t.pos.x - c.x, t.pos.z - c.z); if (d < 16 && Math.abs(t.pos.y - c.y) < 12) { B.applyHit(f, t, { dmg: 3, kb: 0, stun: 0.35, slow: 0.6 }, c); B.push(f, t, new V((c.x - t.pos.x) / d * 10, 0, (c.z - t.pos.z) / d * 10), 0, true); } }
            }, true);
            B.after(f, 3.6, () => { const c = f.pos.clone(); B.hitAround(f, c, 17, { dmg: 12, kb: 28, g: 0.72, ang: 0.9, unblock: true }, null, 14, 8); B.fx.blast(c.clone().add(new V(0, 3, 0)), '#9fe8ff', 18, 0.6); B.fx.ring(c, '#ffffff', 20); B.snd('ice', c); B.shakeAt(0.8); }, true);
        },
    },
};

const volt: Champ = {
    ...info('volt'), rec: 3, m1Speed: 1.2,
    moves: [
        {
            name: 'Spark Bolt', icon: i_lightning, cd: 1.8, ai: [6, 60], desc: 'A super fast lightning bolt.',
            run(B, f, A) { faceAim(f, A); B.act(f, 0.18, 'cast', 0.6); B.snd('volt', f.pos); B.shoot(f, A, { kind: 'orb', size: 0.7, color: '#ffe24a', trail: '#fff59a', speed: 165, r: 1.2, life: 0.5, dmg: 6, kb: 9, g: 0.22, ang: 0.35 }); },
        },
        {
            name: 'Blink', mob: true, icon: i_sparkle, cd: 4, ai: [14, 40], desc: 'Teleport where you aim and zap everyone around where you land.',
            run(B, f, A) {
                const d = A.dir.clone(); d.y = clamp(d.y, -0.4, 0.55); d.normalize(); const from = f.pos.clone();
                let dist = 26; if (A.tgt) dist = Math.min(26, Math.max(4, f.pos.distanceTo(A.tgt.pos) - 3));
                f.pos.addScaledVector(d, dist); B.unstick(f); f.vel.set(0, Math.max(0, f.vel.y), 0);
                B.fx.bolt(chest({ pos: from }, 3), chest(f, 3), '#ffe24a', 0.3, 0.5); B.fx.burst(chest({ pos: from }, 3), '#ffe24a', 14, 18, 0.5, 0.4); B.snd('volt', f.pos);
                B.hitAround(f, f.pos, 5, { dmg: 7, kb: 12, g: 0.3, ang: 0.6 }, null, 6, 4); B.fx.burst(chest(f, 3), '#fff59a', 18, 20, 0.5, 0.4);
                f.inv = Math.max(f.inv, 0.12); if (A.tgt) f.yaw = Math.atan2(A.tgt.pos.x - f.pos.x, A.tgt.pos.z - f.pos.z);
            },
        },
        {
            name: 'Chain Shock', icon: i_chain, cd: 7, ai: [0, 26], desc: 'Lightning jumps to the nearest enemy, then chains to two more.',
            run(B, f, A) {
                let cur: Fighter | null = A.tgt && f.pos.distanceTo(A.tgt.pos) < 30 ? A.tgt : null;
                if (!cur) { let best = 22; for (const t of B.enemies(f)) { const d = f.pos.distanceTo(t.pos); if (d < best) { best = d; cur = t; } } }
                if (!cur) { f.cds[2] = 1; B.fx.burst(chest(f, 3.5), '#ffe24a', 6, 8, 0.4, 0.3); return; }
                B.act(f, 0.3, 'cast', 0.3); faceAim(f, { flat: flat(cur.pos.clone().sub(f.pos)) }); B.snd('volt', f.pos);
                const hit = new Set<Fighter>(); let from = chest(f, 3.4);
                for (let i = 0; i < 3 && cur; i++) {
                    const c: Fighter = cur, a = from.clone();
                    B.after(f, i * 0.12, () => { B.fx.bolt(a, chest(c, 3), '#ffe24a', 0.3); B.applyHit(f, c, { dmg: 8, kb: 11, g: 0.28, ang: 0.5, stun: 0.55 }, a); }, true);
                    hit.add(c); from = chest(c, 3);
                    let nx: Fighter | null = null, nd = 18;
                    for (const t of B.enemies(f)) { if (hit.has(t)) continue; const d = c.pos.distanceTo(t.pos); if (d < nd) { nd = d; nx = t; } }
                    cur = nx;
                }
            },
        },
        {
            name: 'Thunder Uppercut', icon: i_hand_fist, cd: 6, ai: [0, 6], desc: 'A rising uppercut that launches straight up. Great for getting back to the stage.',
            run(B, f, A) {
                faceAim(f, A); const set = new Set<Fighter>(); B.snd('volt', f.pos); f.vel.y = 40; f.vel.addScaledVector(fwdOf(f.yaw), 8); f.ground = false; f.jumps = 1;
                B.act(f, 0.45, 'uppercut', 0.3, { tick(f) { B.hitSphere(f, chest(f, 3.6).addScaledVector(fwdOf(f.yaw), 1.8), 3.2, { dmg: 11, kb: 19, g: 0.5, ang: 1.35 }, set); B.fx.particle(chest(f, 3), new V(rnd() * 8, -4, rnd() * 8), 0.3, 0.6, '#ffe24a', 2.6, 0, 1); } });
            },
        },
    ],
    ult: {
        name: 'Storm Call', icon: i_cloud_lightning, ai: [0, 60], desc: 'Call lightning down on every enemy on the stage at once.',
        run(B, f) {
            B.act(f, 0.9, 'raise', 0); B.snd('ult', f.pos); const ts = B.enemies(f);
            for (const t of ts) B.fx.mark(t, 0.8);
            B.after(f, 0.8, () => {
                for (const t of ts) {
                    if (t.dead) continue;
                    const top = t.pos.clone().add(new V(0, 60, 0));
                    B.fx.bolt(top, t.pos.clone(), '#fff59a', 0.45, 1.1); B.fx.bolt(top.clone().add(new V(2, 0, 1)), t.pos.clone(), '#ffe24a', 0.35, 0.6); B.fx.blast(chest(t, 2), '#ffe24a', 6, 0.35);
                    B.applyHit(f, t, { dmg: 18, kb: 22, g: 0.6, ang: 1.2, unblock: true }, t.pos.clone().add(new V(rnd(), 0, rnd())));
                }
                B.snd('ko', f.pos); B.shakeAt(0.9);
            }, true);
        },
    },
};

const gale: Champ = {
    ...info('gale'), rec: 2,
    moves: [
        {
            name: 'Gust', icon: i_wind, cd: 3, ai: [0, 15], desc: 'A blast of wind that shoves everyone in front of you far away.',
            run(B, f, A) {
                faceAim(f, A); B.act(f, 0.3, 'cast', 0.2); B.snd('wind', f.pos); const fw = A.flat.clone();
                for (let k = 0; k < 26; k++) { const d = fw.clone().applyAxisAngle(UP, rnd() * 0.9); B.fx.particle(chest(f, 2.5 + Math.random() * 2), d.multiplyScalar(50 + Math.random() * 30), 0.35, 0.5, '#c8ffe2', 1.6, 0, 2); }
                for (const t of B.enemies(f)) { const v = t.pos.clone().sub(f.pos); const d = Math.hypot(v.x, v.z); if (d < 16 && Math.abs(v.y) < 6 && flat(v).dot(fw) > 0.6) B.applyHit(f, t, { dmg: 4, kb: 18, g: 0.2, ang: 0.25, dir: fw }, f.pos); }
            },
        },
        {
            name: 'Tornado', icon: i_tornado, cd: 7, ai: [6, 30], desc: 'Send a tornado along the ground that sucks people in and flings them.',
            run(B, f, A) {
                faceAim(f, A); B.act(f, 0.3, 'cast', 0.3); B.snd('wind', f.pos);
                const g = B.fx.tornado(), carried = new Set<Fighter>(), dir = A.flat.clone();
                B.shoot(f, A, {
                    kind: 'orb', size: 0.01, color: '#7dffb5', speed: 26, dir, r: 0, life: 2.4, dmg: 0,
                    custom(p, dt) {
                        const top = B.platTop(new V(p.pos.x, p.pos.y + 1, p.pos.z)); if (top !== null) p.pos.y = top; else p.pos.y -= 30 * dt;
                        g.position.copy(p.pos); g.rotation.y += dt * 14; p.tick = (p.tick || 0) - dt;
                        for (const t of B.enemies(f)) {
                            const d = Math.hypot(t.pos.x - p.pos.x, t.pos.z - p.pos.z);
                            if (d < 5 && t.pos.y - p.pos.y < 12 && t.pos.y - p.pos.y > -3 && t.inv <= 0 && t.fadeT <= 0) {
                                carried.add(t); B.push(f, t, new V((p.pos.x - t.pos.x) * 8 + p.vel.x, 9, (p.pos.z - t.pos.z) * 8 + p.vel.z), 0.25);
                                if (p.tick <= 0) B.applyHit(f, t, { dmg: 2, kb: 0, stun: 0.3 }, p.pos);
                            }
                        }
                        if (p.tick <= 0) p.tick = 0.22;
                        if (p.t >= p.life) for (const t of carried) if (!t.dead) B.applyHit(f, t, { dmg: 4, kb: 18, g: 0.45, ang: 1.05, dir }, p.pos);
                        return false;
                    },
                    onEnd() { g.dispose(); },
                });
            },
        },
        {
            name: 'Updraft', icon: i_arrow_fat_lines_up, cd: 6, ai: [0, 7], desc: 'Launch yourself sky high with a whirlwind, knocking nearby enemies up. Best recovery in the game.',
            run(B, f) { const c = f.pos.clone(); f.vel.y = 46; f.ground = false; f.jumps = 0; B.snd('wind', c); B.act(f, 0.35, 'hover', 0.8); B.hitAround(f, c, 7, { dmg: 8, kb: 14, g: 0.38, ang: 1.4 }, null, 8, 3); B.fx.ring(c, '#7dffb5', 9); B.fx.pillar(c, '#b8ffd8', 14, 3, 0.45, 1.2); },
        },
        {
            name: 'Air Slice', icon: i_moon, cd: 2.6, ai: [6, 45], desc: 'Fling a crescent of wind that cuts through everyone in its path.',
            run(B, f, A) { faceAim(f, A); B.act(f, 0.24, 'punchR', 0.5); B.after(f, 0.07, () => { B.snd('wind', f.pos); B.shoot(f, A, { kind: 'crescent', color: '#7dffb5', trail: '#c8ffe2', size: 1, speed: 100, r: 2, life: 0.7, pierce: true, dmg: 7, kb: 11, g: 0.3, ang: 0.4 }); }); },
        },
    ],
    ult: {
        name: 'Hurricane', icon: i_hurricane, ai: [0, 26], desc: 'Suck in every enemy close by, then blow them all away at once.',
        run(B, f) {
            B.act(f, 1.3, 'hover', 0, { noGrav: true, lockVel: true, tick(f) { f.vel.set(0, 2, 0); } }); f.inv = Math.max(f.inv, 1.3); B.snd('ult', f.pos);
            B.fx.hurricane(f, 1.3);
            for (let i = 0; i < 9; i++) B.after(f, i * 0.12, () => { for (const t of B.enemies(f)) { const v = f.pos.clone().sub(t.pos), d = v.length(); if (d < 30 && d > 3 && t.inv <= 0) { const pv = v.normalize().multiplyScalar(28); pv.y += 4; B.push(f, t, pv, 0.3); } } }, true);
            B.after(f, 1.2, () => { const c = f.pos.clone(); B.hitAround(f, c, 13, { dmg: 20, kb: 30, g: 0.72, ang: 0.6, unblock: true }, null, 12, 10); B.fx.blast(c, '#7dffb5', 15, 0.5); B.fx.ring(c, '#ffffff', 22); B.fx.burst(c, '#c8ffe2', 60, 50, 0.7, 0.7); B.snd('wind', c); B.shakeAt(1); }, true);
        },
    },
};

const shade: Champ = {
    ...info('shade'), rec: 1,
    moves: [
        {
            name: 'Shadow Bolt', icon: i_sphere, cd: 2.2, ai: [8, 50], desc: 'A dark orb that curves toward its target.',
            run(B, f, A) { faceAim(f, A); B.act(f, 0.25, 'cast', 0.5); B.after(f, 0.08, () => { B.snd('shadow', f.pos); B.shoot(f, A, { kind: 'orb', size: 1, color: '#b56cff', trail: '#7a3cff', speed: 70, r: 1.4, life: 1.4, home: 3, tgt: A.tgt, dmg: 9, kb: 12, g: 0.34, ang: 0.45 }); }); },
        },
        {
            name: 'Shadow Step', mob: true, icon: i_footprints, cd: 6, ai: [6, 32], desc: 'Vanish and reappear behind your target with a strike. Without a target you blink forward.',
            run(B, f, A) {
                const from = chest(f, 3); B.fx.burst(from, '#b56cff', 20, 14, 0.7, 0.5); B.snd('shadow', f.pos);
                const t = A.tgt && f.pos.distanceTo(A.tgt.pos) < 34 ? A.tgt : null;
                if (t) {
                    const back = fwdOf(t.yaw).multiplyScalar(-3.2); f.pos.copy(t.pos).add(back); f.pos.y = t.pos.y + 0.3; B.unstick(f); f.vel.set(0, 0, 0);
                    f.yaw = Math.atan2(t.pos.x - f.pos.x, t.pos.z - f.pos.z); B.act(f, 0.3, 'punchR', 0.2);
                    B.after(f, 0.08, () => { B.hitSphere(f, chest(f, 3).addScaledVector(fwdOf(f.yaw), 2.4), 2.8, { dmg: 11, kb: 18, g: 0.5, ang: 0.6 }); });
                } else { const d = A.dir.clone(); d.y = clamp(d.y, -0.3, 0.6); f.pos.addScaledVector(d.normalize(), 16); B.unstick(f); f.vel.set(0, Math.max(0, f.vel.y), 0); }
                B.fx.burst(chest(f, 3), '#7a3cff', 20, 14, 0.7, 0.5); f.inv = Math.max(f.inv, 0.15);
            },
        },
        {
            name: 'Void Grab', icon: i_hand_grabbing, cd: 7, ai: [6, 30], desc: 'Shoot a shadow chain that yanks the first enemy it hits right to you.',
            run(B, f, A) {
                faceAim(f, A); B.act(f, 0.3, 'cast', 0.2); B.snd('shadow', f.pos);
                const p = B.shoot(f, A, { kind: 'orb', size: 0.6, color: '#b56cff', speed: 110, r: 1.3, life: 0.32, dmg: 5, kb: 0, stun: 0.7, pull: 2.6 });
                B.fx.chain(() => chest(f, 3.2), () => p.pos, 0.36);
            },
        },
        {
            name: 'Fade', icon: i_ghost, cd: 10, ai: [0, 12], desc: 'Turn into a shadow for 1.4s: nothing can hit you and you move faster.',
            run(B, f) { f.fadeT = 1.4; B.snd('shadow', f.pos); B.fx.burst(chest(f, 3), '#b56cff', 26, 12, 0.7, 0.6); },
        },
    ],
    ult: {
        name: 'Eclipse', icon: i_circle_half, ai: [0, 13], desc: 'A dome of darkness that drains everyone caught inside, then bursts.',
        run(B, f) {
            B.act(f, 0.6, 'raise', 0); B.snd('ult', f.pos); const c = f.pos.clone();
            B.fx.eclipse(c, 3);
            for (let i = 0; i < 10; i++) B.after(f, 0.3 + i * 0.25, () => { for (const t of B.enemies(f)) { if (t.pos.distanceTo(c) < 14) { B.applyHit(f, t, { dmg: 2.5, kb: 0, stun: 0.3, slow: 0.5 }, c); B.fx.particle(chest(t, 3), new V(0, 6, 0), 0.5, 0.6, '#b56cff', 2.4, 0, 1); } } }, true);
            B.after(f, 2.8, () => { B.hitAround(f, c, 15, { dmg: 10, kb: 27, g: 0.72, ang: 0.8, unblock: true }, null, 14, 8); B.fx.blast(c, '#b56cff', 16, 0.5); B.fx.ring(c, '#7a3cff', 20); B.snd('shadow', c); B.shakeAt(0.9); }, true);
        },
    },
};

const titan: Champ = {
    ...info('titan'), rec: 1, m1Dmg: 1.3, m1Speed: 0.85, jump: 0.94,
    moves: [
        {
            name: 'Boulder Toss', icon: i_cube, cd: 4, ai: [10, 45], desc: 'Lob a huge boulder that smashes on impact.',
            run(B, f, A) { faceAim(f, A); B.act(f, 0.45, 'raise', 0.2); B.after(f, 0.25, () => { B.snd('earth', f.pos); const d = A.dir.clone(); d.y += 0.22; B.shoot(f, A, { kind: 'boulder', dir: d, color: '#d9a066', size: 2, speed: 62, grav: 42, r: 2.2, life: 2.2, aoe: 5.5, dmg: 13, kb: 18, g: 0.5, ang: 0.6 }); }); },
        },
        {
            name: 'Shoulder Charge', mob: true, icon: i_cow, cd: 6, ai: [4, 24], desc: 'Charge forward like a bull. Nothing can stagger you while charging.',
            run(B, f, A) {
                faceAim(f, A); const dir = A.flat.clone(), set = new Set<Fighter>(); if (!f.ground) f.vel.y = Math.max(f.vel.y, 18); B.snd('earth', f.pos); f.armorT = Math.max(f.armorT, 0.55);
                B.act(f, 0.5, 'dash', 0, {
                    lockVel: true, lockYaw: true,
                    tick(f) { f.vel.x = dir.x * 54; f.vel.z = dir.z * 54; if (Math.random() < 0.6) B.fx.particle(f.pos.clone().add(new V(0, 0.5, 0)), new V(rnd() * 5, 3, rnd() * 5), 0.5, 0.9, '#d9a066', 1.2, 6, 1); B.hitSphere(f, chest(f, 3).addScaledVector(dir, 1.5), 2.8, { dmg: 11, kb: 20, g: 0.48, ang: 0.45, dir }, set); },
                    onEnd() { f.vel.x *= 0.25; f.vel.z *= 0.25; },
                });
            },
        },
        {
            name: 'Ground Slam', icon: i_hammer, cd: 7, ai: [0, 11], desc: 'Hop up and slam down, sending a shockwave across the ground.',
            run(B, f) {
                f.vel.y = 24; f.ground = false; B.snd('jump', f.pos);
                B.act(f, 1.2, 'slam', 0.2, {
                    tick(f, _dt, a) {
                        if (a.t > 0.25) f.vel.y = Math.min(f.vel.y, -70);
                        land(f, a, () => {
                            const c = f.pos.clone(); B.hitAround(f, c, 12, { dmg: 12, kb: 17, g: 0.45, ang: 1.0 }, null, 6, 3); B.fx.ring(c, '#d9a066', 14, 0.5, 1.6); B.fx.ring(c, '#ffffff', 9, 0.35, 1.2);
                            for (let k = 0; k < 16; k++) { const ang = k / 16 * 6.28; B.fx.particle(c.clone().add(new V(0, 0.6, 0)), new V(Math.cos(ang) * 26, 8, Math.sin(ang) * 26), 0.6, 1.1, '#c08a5a', 1, 30, 0.5); }
                            B.snd('earth', c); B.shakeAt(f.me ? 0.7 : 0.3);
                        });
                    },
                });
            },
        },
        {
            name: 'Stone Skin', icon: i_shield, cd: 12, ai: [0, 20], desc: 'Harden into stone for 4s: you take less damage and can\'t be flinched.',
            run(B, f) { f.armorT = 4; B.snd('earth', f.pos); B.fx.ring(f.pos, '#d9a066', 6); B.fx.burst(chest(f, 3), '#d9a066', 20, 10, 0.6, 0.5); },
        },
    ],
    ult: {
        name: 'Earthquake', icon: i_quake, ai: [0, 30], desc: 'Three massive shockwaves roll out across the whole stage.',
        run(B, f) {
            B.act(f, 1.4, 'slam', 0, { armor: true }); f.armorT = Math.max(f.armorT, 1.4); B.snd('ult', f.pos);
            ([[14, 14, 0.4], [22, 18, 0.5], [32, 26, 0.7]] as const).forEach(([r, kb, g], i) => B.after(f, 0.35 + i * 0.4, () => {
                const c = f.pos.clone(); B.hitAround(f, c, r, { dmg: 8, kb, g, ang: 1.15, unblock: true }, null, 5, 4); B.fx.ring(c, '#d9a066', r + 2, 0.6, 2); B.fx.ring(c, '#ffffff', r, 0.4, 1); B.snd('earth', c); B.shakeAt(1.1);
                for (let k = 0; k < 24; k++) { const a = k / 24 * 6.28; B.fx.particle(c.clone().add(new V(Math.cos(a) * r * 0.7, 0.5, Math.sin(a) * r * 0.7)), new V(0, 14 + Math.random() * 10, 0), 0.7, 1.4, '#a8754a', 1, 40, 0); }
            }, true));
        },
    },
};

export const CHAMPS: Record<ChampId, Champ> = { blaze, frost, volt, gale, shade, titan };

/** every move of a champion in order: the four powers, then the ultimate */
export const movesOf = (id: ChampId): Move[] => [...CHAMPS[id].moves, CHAMPS[id].ult];
export type { BrawlApi };
