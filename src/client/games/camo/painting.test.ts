import { describe, expect, it } from 'vitest';
import { ColorBoxes } from './boxes';
import { boomThrough, boomWant, easeBoom } from './cam';
import { ACC, FC, GROUPS, NC, PC } from './constants';
import { fillCells, groupCells, paintCells, PaintUndo, partCells, partOf, sideCells, white } from './paint';
import { sampleAround } from './sample';

describe('painting a lot at once', () => {
    it('a part, a side and the hair', () => {
        expect(partCells(1)).toHaveLength(PC);
        expect(partCells(1)[0]).toBe(PC);
        expect(partCells(1).every((i) => partOf(i) === 1)).toBe(true);
        expect(partCells(6)).toEqual([ACC]);
        const side = sideCells(PC + 4 * FC + 27);
        expect(side).toHaveLength(FC);
        expect(side[0]).toBe(PC + 4 * FC);
        expect(sideCells(ACC)).toEqual([ACC]);
        expect(fillCells('part', 3 * PC + 5)).toEqual(partCells(3));
        expect(fillCells('side', 3 * PC + 5)).toEqual(sideCells(3 * PC));
        expect(fillCells('part', ACC)).toEqual([ACC]);
    });
    it('the quick groups cover the body once, with the hair on the head and on all', () => {
        const all = GROUPS.find((g) => g[0] === 'All')!, head = GROUPS[0]!, arms = GROUPS.find((g) => g[0] === 'Arms')!;
        expect(new Set(groupCells(all[1], all[2])).size).toBe(NC);
        expect(groupCells(head[1], head[2])).toContain(ACC);
        expect(groupCells(arms[1], arms[2])).toHaveLength(2 * PC);
        expect(groupCells(arms[1], arms[2])).not.toContain(ACC);
        // head, torso, arms and legs together are everything
        const four = GROUPS.slice(0, 4).flatMap((g) => groupCells(g[1], g[2]));
        expect(new Set(four).size).toBe(NC);
    });
    it('paints in place and says whether anything changed', () => {
        const P = white();
        expect(paintCells(P, partCells(0), '#ff0000')).toBe(true);
        expect(P.filter((c) => c === '#ff0000')).toHaveLength(PC);
        expect(paintCells(P, partCells(0), '#ff0000')).toBe(false);
        expect(paintCells(P, [-1, NC], '#00ff00')).toBe(false);
    });
    it('undoes strokes and fills, newest first, and keeps only so many', () => {
        const P = white(), U = new PaintUndo(3);
        expect(U.undo(P)).toBe(false);
        U.push(P); paintCells(P, partCells(1), '#111111');
        U.push(P); paintCells(P, partCells(2), '#222222');
        expect(U.size).toBe(2);
        expect(U.undo(P)).toBe(true);
        expect(P[2 * PC]).toBe('#ffffff'); expect(P[PC]).toBe('#111111');
        expect(U.undo(P)).toBe(true);
        expect(P).toEqual(white());
        for (let k = 0; k < 5; k++) { U.push(P); P[k] = '#333333'; }
        expect(U.size).toBe(3);
        U.clear(); expect(U.size).toBe(0);
    });
});

describe('copying the colour next to you', () => {
    // a floor, a wall behind (towards -z) and one further off to the right side
    const B = new ColorBoxes();
    B.add(-20, -1, -20, 20, 0, 20, '#aaaaaa');
    B.add(-10, 0, -3, 10, 10, -2, '#ff0000');
    B.add(6, 0, -10, 7, 10, 10, '#00ff00');
    it('takes the wall at your back first', () => {
        expect(sampleAround(B, 0, 0, 0, 0, 4, 0.5)).toBe('#ff0000');
    });
    it('then whatever is nearest beside or in front', () => {
        // facing the wall: it's in front now
        expect(sampleAround(B, 0, 0, 0, Math.PI, 4, 0.5)).toBe('#ff0000');
        // facing away from the green wall, which is out of reach of your back: the green one beside you
        expect(sampleAround(B, 4.5, 0, 6, 0, 4, 0.5)).toBe('#00ff00');
    });
    it('then the floor, and nothing at all in the open air', () => {
        expect(sampleAround(B, -15, 0, 15, 0, 4, 0.5)).toBe('#aaaaaa');
        expect(sampleAround(B, -15, 50, 15, 0, 4, 0.5)).toBeNull();
    });
});

describe('the camera near walls', () => {
    it('stays where you put it with nothing behind', () => {
        const w = boomWant(14, 6, null, false);
        expect(w.want).toBe(14); expect(boomThrough(14, w, null)).toBe(false);
    });
    it('comes in for a wall further back than the least distance', () => {
        const hit = { t: 10, ax: 0 }, w = boomWant(14, 6, hit, false);
        expect(w.want).toBeCloseTo(9.5);
        expect(boomThrough(w.want, w, hit)).toBe(false);
    });
    it('hugging a wall keeps a usable distance and looks through the wall instead', () => {
        const hit = { t: 0.4, ax: 2 }, w = boomWant(14, 6, hit, false);
        expect(w.want).toBe(6);
        expect(boomThrough(6, w, hit)).toBe(true);
        // zoomed in closer than the least distance, the player's own choice wins
        expect(boomWant(4, 6, hit, false).want).toBe(4);
    });
    it('never goes under the floor', () => {
        const hit = { t: 3, ax: 1 }, w = boomWant(14, 6, hit, true);
        expect(w.floor).toBe(true); expect(w.hard).toBeCloseTo(2.6);
        expect(easeBoom(14, w, 1 / 60)).toBeCloseTo(2.6);
        expect(boomThrough(2.6, w, hit)).toBe(false);
        // a ceiling is fine to look through
        expect(boomWant(14, 6, { t: 2, ax: 1 }, false).floor).toBe(false);
    });
    it('eases in quicker than out, without jumping', () => {
        const w = boomWant(14, 6, { t: 0.4, ax: 0 }, false);
        const d1 = easeBoom(14, w, 1 / 60);
        expect(d1).toBeLessThan(14); expect(d1).toBeGreaterThan(12);
        let d = 14; for (let k = 0; k < 120; k++) d = easeBoom(d, w, 1 / 60);
        expect(d).toBeCloseTo(6, 1);
        const out = boomWant(14, 6, null, false);
        const back = easeBoom(6, out, 1 / 60);
        expect(back - 6).toBeLessThan(14 - d1);
    });
});
