import { HGT, RAD, STEP } from '../engine/constants';
import { orientedAt } from '../engine/oriented';
import type { Solid, World } from '../engine/world';
import { islandGround } from './coast';

export function clearArrival(world: World, x: number, y: number, z: number) {
    const nearby: Solid[] = [];
    function check(px: number, pz: number) {
        if (islandGround(px, pz) === null) return null;
        world.query(px - RAD, pz - RAD, px + RAD, pz + RAD, nearby);
        let feet = Math.max(0, y);
        let support = 0, hazard = -Infinity;
        for (const block of nearby) {
            if (px + RAD <= block.x0 || px - RAD >= block.x1 || pz + RAD <= block.z0 || pz - RAD >= block.z1) continue;
            if (block.y1 > y + STEP) continue;
            if (block.kill) hazard = Math.max(hazard, block.y1);
            else support = Math.max(support, block.y1);
        }
        if (hazard >= support) return null;
        feet = Math.max(feet, support);
        for (const block of nearby) {
            if (px + RAD <= block.x0 || px - RAD >= block.x1 || pz + RAD <= block.z0 || pz - RAD >= block.z1) continue;
            if (block.y1 > feet && block.y0 < feet + HGT) return null;
        }
        return orientedAt(world, px, feet, pz) ? null : { x: px, y: feet, z: pz };
    }
    const direct = check(x, z);
    if (direct) return direct;
    for (let radius = 1; radius <= 8; radius++) {
        for (let index = 0; index < 16; index++) {
            const angle = index * Math.PI / 8;
            const candidate = check(x + radius * Math.cos(angle), z + radius * Math.sin(angle));
            if (candidate) return candidate;
        }
    }
    return null;
}
