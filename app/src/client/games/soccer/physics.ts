// The old game's ACTOR: one body for blobs and balls, its step, the jump release, the elastic collision and the
// dig. Every number is the original's (see WOBBLY_STYLE.md: gravity 0.45, air 0.99, players mass 10 and
// restitution 0.2, balls mass 2 and restitution 0.75, a 60-frame charge, jump force 8.5 to 18, lean ±0.6).
// Pure: plain objects in, plain objects out.

import { AIR, GROUND, type Look, type Team } from './rules';

export interface Actor {
    x: number; y: number; vx: number; vy: number;
    radius: number;
    mass: number;
    restitution: number;
    angle: number;
    angularVelocity: number;
    targetAngle: number;
    chargeAmount: number;
    maxCharge: number;
    isCharging: boolean;
    input: { left: boolean; right: boolean };
    isPlayer: boolean;
    /** the team: 1 = blue (left), 2 = red (right) */
    playerNum: Team;
    startX: number; startY: number;
    /** the ball's turn, for drawing */
    spin: number;
    wasFull: boolean;
    digCD: number;
    digAnim: number;
    digCharging: boolean;
    digCharge: number;
    isBot: boolean;
    /** cosmetics (players) */
    look: Look | null;
}

/** what the step needs to know about the world */
export interface Phys { gravity: number; fieldW: number }

export const MAX_CHARGE = 60;
export const DIG_COOLDOWN = 40;
/** frames to fully charge a dig (2/3 s) */
export const DIG_MAX = 40;

export function makeActor(x: number, y: number, radius: number, isPlayer: boolean, team: Team = 1): Actor {
    return {
        x, y, vx: 0, vy: 0, radius,
        mass: isPlayer ? 10 : 2, restitution: isPlayer ? 0.2 : 0.75,
        angle: 0, angularVelocity: 0, targetAngle: 0,
        chargeAmount: 0, maxCharge: MAX_CHARGE, isCharging: false,
        input: { left: false, right: false },
        isPlayer, playerNum: team, startX: x, startY: y,
        spin: 0, wasFull: false, digCD: 0, digAnim: 0, digCharging: false, digCharge: 0, isBot: false, look: null,
    };
}

export function resetActor(a: Actor): void {
    a.x = a.startX; a.y = a.startY; a.vx = 0; a.vy = 0;
    a.angle = 0; a.angularVelocity = 0; a.targetAngle = 0;
    a.chargeAmount = 0; a.isCharging = false; a.spin = 0; a.wasFull = false;
    a.digCD = 0; a.digAnim = 0; a.digCharging = false; a.digCharge = 0;
}

export const grounded = (a: Actor, slack = 2): boolean => a.y + a.radius >= GROUND - slack;

/**
 * One 60 Hz step of a body. `tms` is the match time in ms (the idle sway; the old game read the wall clock).
 * `impact` hears every landing (the old onGroundImpact: dust and bounce sounds).
 */
export function updateActor(a: Actor, w: Phys, tms: number, impact?: (a: Actor, v: number) => void): void {
    a.vy += w.gravity;
    a.vx *= AIR;
    a.vy *= AIR;
    a.x += a.vx;
    a.y += a.vy;

    const onGround = a.y + a.radius >= GROUND - 2;
    // ground and side walls
    if (a.y + a.radius > GROUND) {
        const v = a.vy;
        a.y = GROUND - a.radius;
        a.vy = -a.vy * a.restitution;
        if (Math.abs(a.vy) < 0.2) a.vy = 0;
        a.vx *= 0.85;
        impact?.(a, v);
    }
    if (a.x - a.radius < 0) {
        a.x = a.radius;
        a.vx = -a.vx * a.restitution;
    } else if (a.x + a.radius > w.fieldW) {
        a.x = w.fieldW - a.radius;
        a.vx = -a.vx * a.restitution;
    }

    if (!a.isPlayer) return;
    if (a.isCharging && onGround) {
        if (a.chargeAmount < a.maxCharge) a.chargeAmount++;
    } else a.chargeAmount = 0;

    let lean = 0;
    if (a.input.left) lean -= 0.6;
    if (a.input.right) lean += 0.6;
    if (lean !== 0) {
        a.targetAngle = lean;
        if (onGround && !a.isCharging) a.vx += lean * 0.15;
    } else if (!onGround) a.targetAngle = a.vx * 0.05;
    else a.targetAngle = Math.sin(tms * 0.007) * 0.08;

    const diff = a.targetAngle - a.angle;
    a.angularVelocity += diff * 0.12;
    a.angularVelocity *= 0.82;
    a.angle += a.angularVelocity;
}

/** let go of a charged jump: force 8.5 to 18 up, the lean sends it sideways, a little push towards their goal */
export function releaseJump(a: Actor): void {
    const onGround = a.y + a.radius >= GROUND - 5;
    if (onGround && a.isCharging) {
        const c = a.chargeAmount / a.maxCharge;
        a.vy = -(8.5 + c * 9.5);
        a.vx += Math.sin(a.angle) * (4.0 + c * 6.0);
        a.vx += a.playerNum === 1 ? 1.5 : -1.5;
        a.angularVelocity += a.playerNum === 1 ? 0.2 + c * 0.5 : -(0.2 + c * 0.5);
    }
    a.isCharging = false;
    a.chargeAmount = 0;
}

/** circle against circle, mass-weighted push apart and an elastic bounce. Returns the impact speed (0 = none). */
export function resolveCollision(c1: Actor, c2: Actor): number {
    const dx = c2.x - c1.x, dy = c2.y - c1.y, distance = Math.hypot(dx, dy), minDistance = c1.radius + c2.radius;
    if (distance < minDistance && distance > 0) {
        const overlap = minDistance - distance, nx = dx / distance, ny = dy / distance, total = c1.mass + c2.mass;
        c1.x -= nx * overlap * (c2.mass / total);
        c1.y -= ny * overlap * (c2.mass / total);
        c2.x += nx * overlap * (c1.mass / total);
        c2.y += ny * overlap * (c1.mass / total);
        const vn = (c1.vx - c2.vx) * nx + (c1.vy - c2.vy) * ny;
        if (vn > 0) {
            const impulse = (2 * vn) / total;
            c1.vx -= nx * impulse * c2.mass;
            c1.vy -= ny * impulse * c2.mass;
            c2.vx += nx * impulse * c1.mass;
            c2.vy += ny * impulse * c1.mass;
            if (c1.isPlayer) c1.angularVelocity -= vn * 0.015;
            if (c2.isPlayer) c2.angularVelocity += vn * 0.015;
            return vn;
        }
    }
    return 0;
}

/** can this player dig that ball: both low, the ball at their feet */
export function canDig(p: Actor, b: Actor): boolean {
    return p.y + p.radius >= GROUND - 2
        && b.y + b.radius >= GROUND - 34
        && Math.abs(b.x - p.x) < p.radius + b.radius + 22
        && b.y > p.y - 10;
}

/** which way a dig sends the ball: the lean, else towards their goal */
export const digAim = (p: Actor): number => (p.input.left ? -1 : p.input.right ? 1 : p.playerNum === 1 ? 1 : -1);

/** scoop the ball up: ratio 0 = a quick tap, 1 = fully charged */
export function applyDig(b: Actor, aim: number, ratio = 0): void {
    b.y = Math.min(b.y, GROUND - b.radius - 2);
    b.vy = -(10 + ratio * 7);
    b.vx = aim * (3.2 + ratio * 3.3);
}

/** copy the moving parts (the bots' look-ahead) */
export function copyActor(dst: Actor, src: Actor): void {
    dst.x = src.x; dst.y = src.y; dst.vx = src.vx; dst.vy = src.vy;
    dst.angle = src.angle; dst.angularVelocity = src.angularVelocity; dst.targetAngle = src.targetAngle;
    dst.playerNum = src.playerNum;
    dst.chargeAmount = 0; dst.isCharging = false;
    dst.input.left = false; dst.input.right = false;
}
