import { describe, expect, it } from 'vitest';
import { World } from '../engine/world';
import { clearArrival } from './arrival';

describe('safe map and friend arrivals', () => {
    it('stands on raised floors instead of starting inside them', () => {
        const world = new World();
        world.solid(-10, 0, -40, 10, 1.7, -20, null);
        expect(clearArrival(world, 0, 0.7, -24)).toEqual({ x: 0, y: 1.7, z: -24 });
    });

    it('moves clear of a parked car instead of trapping the player', () => {
        const world = new World();
        world.solid(-3.1, 0, -6, 3.1, 3.2, 6, null);
        const point = clearArrival(world, 0, 0.5, 0)!;
        expect(Math.abs(point.x)).toBeGreaterThanOrEqual(4.1);
        expect(point.y).toBe(0.5);
    });

    it('rejects open water, lava and a ledge without headroom', () => {
        const world = new World();
        expect(clearArrival(world, 350, 0.5, 150)).toBeNull();
        world.solid(-15, 0, -15, 15, 0.35, 15, null, { kill: true });
        expect(clearArrival(world, 0, 0.5, 0)).toBeNull();
        expect(clearArrival(world, 0, 12, 0)).toBeNull();
        world.solid(-2, 1, -2, 2, 2, 2, null);
        expect(clearArrival(world, 0, 2, 0)).toEqual({ x: 0, y: 2, z: 0 });
        world.solid(25, 0, 25, 55, 1.5, 55, null);
        world.solid(25, 6, 25, 55, 7, 55, null);
        expect(clearArrival(world, 40, 0.5, 40)).toBeNull();
    });
});
