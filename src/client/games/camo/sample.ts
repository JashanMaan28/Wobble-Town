// The eyedropper for what you're standing next to: the colour of the wall at your back, else the nearest thing
// beside or in front of you, else the floor under your feet (or the ceiling over you). No three.js.

import type { ColorBoxes, RayHit } from './boxes';

/**
 * x, y, z = where someone stands (their feet), yaw = which way they face (forward is (sin yaw, cos yaw)),
 * h = their height, r = their radius. Looks about r + reach studs out at the middle of the body.
 */
export function sampleAround(boxes: ColorBoxes, x: number, y: number, z: number, yaw: number, h: number, r: number, reach = 2.5): string | null {
    const o = { x, y: y + h * 0.5, z }, fx = Math.sin(yaw), fz = Math.cos(yaw), far = r + reach;
    const back = boxes.ray(o, { x: -fx, y: 0, z: -fz }, far);
    if (back) return back.hex;
    let best: RayHit | null = null;
    for (const [dx, dz] of [[fz, -fx], [-fz, fx], [fx, fz]] as const) {
        const hit = boxes.ray(o, { x: dx, y: 0, z: dz }, far);
        if (hit && (!best || hit.t < best.t)) best = hit;
    }
    if (best) return best.hex;
    const down = boxes.ray({ x, y: y + 0.5, z }, { x: 0, y: -1, z: 0 }, 3);
    if (down) return down.hex;
    return boxes.ray(o, { x: 0, y: 1, z: 0 }, h + 3)?.hex ?? null;
}
