import { describe, expect, it } from 'vitest';
import { levelPartsShown, type LevelPart } from './models';

const shown = (parts: LevelPart[], level: number): string[] =>
    parts.filter((_, i) => levelPartsShown(parts, level)[i]).map((p) => `${p.name}_lv${p.from}to${p.to}`);

describe('level parts', () => {
    const hoodie: LevelPart[] = [{ name: 'hoodie', from: 0, to: 4 }, { name: 'hoodie', from: 5, to: 6 }];
    const trees: LevelPart[] = [0, 1, 2].map((i) => ({ name: 'tree', from: i, to: i })).concat([{ name: 'tree', from: 3, to: 7 }]);

    it('shows the part whose range covers the level', () => {
        expect(shown(hoodie, 0)).toEqual(['hoodie_lv0to4']);
        expect(shown(hoodie, 4)).toEqual(['hoodie_lv0to4']);
        expect(shown(hoodie, 5)).toEqual(['hoodie_lv5to6']);
        expect(shown(trees, 5)).toEqual(['tree_lv3to7']);
    });

    it('keeps the top look past the last level a name covers (awakened)', () => {
        expect(shown(hoodie, 7)).toEqual(['hoodie_lv5to6']);
        expect(shown(trees, 7)).toEqual(['tree_lv3to7']);
    });

    it('hides a part after its range when nothing of its name follows', () => {
        const sprout: LevelPart[] = [{ name: 'sprout', from: 0, to: 2 }, { name: 'badge', from: 3, to: 6 }];
        expect(shown(sprout, 2)).toEqual(['sprout_lv0to2']);
        expect(shown(sprout, 3)).toEqual(['badge_lv3to6']);
        expect(shown(sprout, 4)).toEqual(['badge_lv3to6']);
        // awakened keeps the top look, which a part that ended at 2 isn't part of
        expect(shown(sprout, 7)).toEqual(['badge_lv3to6']);
    });

    it('leaves a gap empty between parts of one name', () => {
        const gap: LevelPart[] = [{ name: 'cape', from: 0, to: 1 }, { name: 'cape', from: 4, to: 6 }];
        expect(shown(gap, 2)).toEqual([]);
        expect(shown(gap, 7)).toEqual(['cape_lv4to6']);
    });
});
