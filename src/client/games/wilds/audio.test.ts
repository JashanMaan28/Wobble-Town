import { describe, expect, it, vi } from 'vitest';
import { measure, renderLayers } from '../../engine/audio-render';
import { contact, MovementAudio } from './audio';
import { B } from './blocks';
import { newBody } from './physics';
import { Grid } from './world';

describe('Wilds sounds', () => {
    it('gives different materials distinct impacts and keeps breaking louder than walking', () => {
        const materials = [B.PLANKS, B.STONE, B.GLASS, B.GOLD_BLOCK, B.WOOL_M, B.SAND, B.JELLY, B.WATER];
        const sample = (id: number, action: 'break' | 'walk') => measure(renderLayers(contact(id, action, () => 0.5), { rand: () => 0.5 }), 22050);
        const signatures = new Set<number>();
        for (const id of materials) {
            const broken = sample(id, 'break'), step = sample(id, 'walk');
            signatures.add(Math.round(step.centroid));
            expect(broken.peak).toBeLessThan(0.2);
            expect(broken.loudA).toBeGreaterThan(step.loudA);
        }
        expect(signatures.size).toBe(materials.length);
    });

    it('alternates each stride, skips quiet movement and only splashes on water entry', () => {
        const grid = new Grid(16), body = newBody(1.5, 1, 1.5);
        grid.set(1, 0, 1, B.GRASS);
        const movement = new MovementAudio(), sound = { layers: vi.fn(), jump: vi.fn() };
        const tick = (fly = false, sneak = false) => movement.update(sound, grid, body, 0.1, fly, sneak);
        body.grounded = true;
        body.vel.x = 4.4;
        for (let frame = 0; frame < 10; frame++) tick(true);
        for (let frame = 0; frame < 10; frame++) tick(false, true);
        expect(sound.layers).not.toHaveBeenCalled();
        for (let frame = 0; frame < 8; frame++) tick();
        expect(sound.layers.mock.calls.map(call => call[1].pan)).toEqual([-0.09, 0.09]);
        body.grounded = false;
        body.vel.x = 0;
        body.vel.y = 8;
        tick(); tick();
        expect(sound.jump).toHaveBeenCalledOnce();
        body.vel.y = -7;
        tick();
        body.grounded = true;
        body.vel.y = 0;
        tick(); tick();
        body.inWater = true;
        tick(); tick();
        expect(sound.layers.mock.calls.map(call => call[1].key)).toEqual(['stride', 'stride', 'landing', 'splash']);
    });
});
