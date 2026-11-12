// R6-style animation: swing arms and legs while walking, arms up in the air, sitting, and the emotes.

import { WALK } from '../constants';
import { clamp, ease, lerp } from '../math';
import type { AvatarMesh } from './build';

/** the emotes anyone can play (chat "/e wave", the number keys) */
export const EMOTES = ['wave', 'dance', 'cheer', 'point', 'laugh'] as const;
export type Emote = (typeof EMOTES)[number];
export const isEmote = (s: string): s is Emote => (EMOTES as readonly string[]).includes(s);

/** what a character is doing, for the animation (the same names go over the network, see shared/townMove.ts) */
export type AnimState = 'idle' | 'walk' | 'jump' | 'fall' | 'sit' | 'drive' | 'ride' | 'dead' | 'fly' | 'swim' | 'climb' | Emote;

/**
 * Ease every joint toward the pose for `st`. `ph` is the walk cycle phase, `speed` the ground speed,
 * `t` a running clock (seconds) for the emotes, `dt` this frame's time.
 */
export function animateAvatar(av: AvatarMesh, st: AnimState | string, dt: number, ph: number, speed: number, t: number): void {
    let aLx = 0, aRx = 0, lLx = 0, lRx = 0, aLz = 0, aRz = 0, bodyY = 0, bodyRotY = 0, headX = 0, k = 0.3;
    const sw = Math.sin(ph);
    switch (st) {
        case 'walk': case 'swim': { const amp = clamp(speed / WALK, 0.35, 1) * 0.95; lLx = sw * amp; lRx = -sw * amp; aLx = -sw * amp; aRx = sw * amp; k = 0.45; break; }
        case 'climb': { lLx = sw * 0.6; lRx = -sw * 0.6; aLx = -2.6 + sw * 0.4; aRx = -2.6 - sw * 0.4; k = 0.45; break; }
        case 'jump': aLx = aRx = -2.9; lLx = 0.3; lRx = -0.3; k = 0.35; break;
        case 'fall': aLx = aRx = -2.9; lLx = 0.4; lRx = 0.4; k = 0.2; break;
        case 'fly': aLz = 1.4; aRz = -1.4; lLx = 0.2; lRx = 0.2; k = 0.2; break;
        case 'sit': case 'ride': lLx = lRx = -1.57; aLx = aRx = -0.6; bodyY = -2; k = 0.4; break;
        case 'drive': lLx = lRx = -1.57; aLx = aRx = -1.25; bodyY = -2; k = 0.4; break;
        case 'wave': aRz = -2.7 + Math.sin(t * 9) * 0.35; aLx = 0.05; break;
        case 'dance': bodyY = Math.abs(Math.sin(t * 7)) * 0.35; aLz = 2.2 + Math.sin(t * 7) * 0.8; aRz = -2.2 + Math.sin(t * 7) * 0.8; lLx = Math.sin(t * 7) * 0.4; lRx = -Math.sin(t * 7) * 0.4; bodyRotY = Math.sin(t * 3.5) * 0.6; k = 0.5; break;
        case 'cheer': aLz = 2.8 + Math.sin(t * 10) * 0.2; aRz = -2.8 - Math.sin(t * 10) * 0.2; bodyY = Math.abs(Math.sin(t * 10)) * 0.25; k = 0.5; break;
        case 'point': aRx = -1.57; break;
        case 'laugh': headX = -0.35 + Math.sin(t * 22) * 0.1; bodyY = Math.abs(Math.sin(t * 22)) * 0.08; aLz = 0.3; aRz = -0.3; break;
        case 'dead': return;
        default: aLz = 0.04 + Math.sin(t * 1.6) * 0.02; aRz = -aLz; k = 0.15;
    }
    const f = ease(k, dt), f4 = ease(0.4, dt), f3 = ease(0.3, dt);
    av.armL.rotation.x = lerp(av.armL.rotation.x, aLx, f); av.armR.rotation.x = lerp(av.armR.rotation.x, aRx, f);
    av.legL.rotation.x = lerp(av.legL.rotation.x, lLx, f); av.legR.rotation.x = lerp(av.legR.rotation.x, lRx, f);
    av.armL.rotation.z = lerp(av.armL.rotation.z, aLz, f); av.armR.rotation.z = lerp(av.armR.rotation.z, aRz, f);
    av.body.position.y = lerp(av.body.position.y, bodyY, f4);
    av.body.rotation.y = lerp(av.body.rotation.y, bodyRotY, f3);
    av.headPivot.rotation.x = lerp(av.headPivot.rotation.x, headX, f3);
    av.headPivot.rotation.z = lerp(av.headPivot.rotation.z, 0, f3);
}
