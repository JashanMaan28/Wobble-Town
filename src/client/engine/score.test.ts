import { describe, expect, it } from 'vitest';
import { GAME_IDS } from '../../shared/games';
import { measure, renderLayers } from './audio-render';
import { kartBeat, matchBeat, themes } from './score';

describe('match scores', () => {
    it.each(GAME_IDS)('%s has a bounded arrangement and an audible opening on small devices', (game) => {
        const tempo = game === 'kart' ? 142 : themes[game].bpm;
        const beats = Array.from({ length: 128 }, (_, index) => game === 'kart' ? kartBeat(index, tempo) : matchBeat(themes[game], index));
        expect(beats.every(notes => notes.length <= 10)).toBe(true);
        for (const note of beats.flat()) {
            expect(note.dur > 0 && note.dur <= 5).toBe(true);
            expect((note.delay ?? 0) >= 0 && (note.delay ?? 0) < 2).toBe(true);
            expect(note.noise !== undefined || (note.f! >= 45 && note.f! <= 1600)).toBe(true);
        }
        const opening = beats.slice(0, 4).flatMap((notes, index) => notes.map(note => ({ ...note, delay: index * 60 / tempo + (note.delay ?? 0) })));
        const rate = 16000;
        const audio = renderLayers(opening, { rate, lowEnd: true, rand: () => 0.4 });
        const mix = measure(audio, rate);
        expect(mix.peak).toBeLessThan(0.2);
        expect(mix.loudA).toBeGreaterThan(-55);
    });
});
