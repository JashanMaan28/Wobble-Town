import { describe, expect, it } from 'vitest';
import { LOOKS } from './names';

// the lobby's skin picker shows public/art/soccer/skins/<id>.webp; scripts/soccer-skin-art.mjs draws them
const pics = Object.keys(import.meta.glob('/public/art/soccer/skins/*.webp'));

describe('soccer skin pictures', () => {
    it('every skin in the picker has one', () => {
        const missing = LOOKS.skin.map(([id]) => id).filter((id) => !pics.includes(`/public/art/soccer/skins/${id}.webp`));
        expect(missing).toEqual([]);
        expect(pics.length).toBe(LOOKS.skin.length);
    });
});
