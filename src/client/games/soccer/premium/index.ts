// Premium skins' live layers: what one picture per frame can't do. A skin's picture (body, head, fins) is in the
// cosmetics registry like every other skin; a rig adds limbs with their own physics, drawn in world space behind
// the blob, and effects on the match's events (a splash on a jump, a ripple on a landing).
//
// All of it is visual: the hitbox is still the blob's circle, and nothing here touches the sim, so a rig can't
// change how a match plays or put two clients out of step. Each client runs the rigs of the players it draws.
//
// To add a premium skin:
//   1. its picture: a skin in the registry's 'skin-premium' pack (cosmetics/registry.js), id `soccer_<name>`
//   2. its price: a 'soccerskin' item in src/shared/shop.ts with the same id
//   3. the lobby picker's art and list: names.ts, then `node scripts/soccer-skin-art.mjs soccer_<name>`
//   4. if it moves on its own: a rig here, in RIGS
// The whole recipe, with preview tools: .claude/skills/soccer-premium-skin/SKILL.md

import type { Actor } from '../physics';
import { kraken } from './kraken';
import { sigma } from './sigma';

/** how fx.ts makes particles (passed in, so this needn't import fx) */
export type Emit = (x: number, y: number, n: number, o: {
    color?: string | readonly string[]; speed?: number; life?: number; size?: number; gravity?: number; drag?: number; spread?: number; angle?: number;
}) => void;

export interface Rig {
    /**
     * Draw what goes behind the blob, in world space (the context is the field's). `sx`, `sy`: the blob's squash
     * this frame (as drawPlayer scales it). Called once per drawn frame; `t` (ms) says how far to step.
     */
    behind?(g: CanvasRenderingContext2D, p: Actor, t: number, sx: number, sy: number): void;
    /** the player jumped (`power`: the charge, 0 to 1) or landed (`power`: how hard) */
    splash?(kind: 'jump' | 'land', p: Actor, power: number, emit: Emit): void;
    /** how far above the head the charge ring and name tag go (× the radius), when no hat is worn */
    headroom?: number;
}

const RIGS: Record<string, Rig> = {
    soccer_kraken: kraken,
    soccer_sigma: sigma,
};

/** the rig of a player's skin, if it has one */
export const rigOf = (p: Actor): Rig | undefined => {
    const id = p.look?.skin;
    return id ? RIGS[id] : undefined;
};

/** extra room above the head for this player's skin (px), given the hat's own lift */
export function skinLift(p: Actor, hatLift: number): number {
    const h = rigOf(p)?.headroom;
    return h && hatLift === 0 ? h * p.radius : 0;
}
