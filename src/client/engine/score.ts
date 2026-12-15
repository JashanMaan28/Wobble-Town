import type { GameId } from '../../shared/games';
import type { Layer, Wave } from './audio-kit';

const major = [0, 2, 4, 5, 7, 9, 11];
const dorian = [0, 2, 3, 5, 7, 9, 10];
const mixolydian = [0, 2, 4, 5, 7, 9, 10];
const lydian = [0, 2, 4, 6, 7, 9, 11];

const changes = {
    drift: [0, 0, 3, 3, 5, 5, 1, 4, 0, 2, 3, 3, 1, 1, 4, 4],
    sneak: [0, 0, 3, 0, 1, 1, 4, 4, 0, 0, 5, 3, 1, 4, 0, 4],
    lounge: [0, 5, 1, 4, 2, 5, 1, 4, 3, 4, 2, 5, 1, 4, 0, 4],
    bounce: [0, 2, 3, 4, 5, 4, 3, 4, 0, 0, 5, 5, 1, 3, 4, 4],
    drive: [0, 0, 5, 3, 0, 0, 3, 4, 5, 5, 3, 0, 1, 3, 4, 4],
};

type Theme = { style: keyof typeof changes; bpm: number; root: number; scale: number[]; level: number };

export const themes: Record<Exclude<GameId, 'kart'>, Theme> = {
    wilds:     { style: 'drift',  bpm: 66,  root: 40, scale: dorian,     level: 0.84 },
    chess:     { style: 'drift',  bpm: 60,  root: 36, scale: major,      level: 0.7 },
    wings:     { style: 'drift',  bpm: 84,  root: 45, scale: mixolydian, level: 0.86 },
    prop:      { style: 'sneak',  bpm: 82,  root: 46, scale: dorian,     level: 0.52 },
    camo:      { style: 'sneak',  bpm: 94,  root: 45, scale: lydian,     level: 0.64 },
    cards:     { style: 'lounge', bpm: 94,  root: 39, scale: major,      level: 0.78 },
    blackjack: { style: 'lounge', bpm: 86,  root: 41, scale: major,      level: 0.74 },
    poker:     { style: 'lounge', bpm: 78,  root: 38, scale: dorian,     level: 0.7 },
    roulette:  { style: 'lounge', bpm: 102, root: 38, scale: lydian,     level: 0.78 },
    gum:       { style: 'bounce', bpm: 108, root: 45, scale: major,      level: 0.84 },
    tower:     { style: 'bounce', bpm: 120, root: 46, scale: major,      level: 0.88 },
    soccer:    { style: 'bounce', bpm: 116, root: 41, scale: major,      level: 1 },
    brawl:     { style: 'drive',  bpm: 126, root: 43, scale: mixolydian, level: 1 },
    strike:    { style: 'drive',  bpm: 114, root: 38, scale: dorian,     level: 0.56 },
    smash:     { style: 'drive',  bpm: 130, root: 40, scale: mixolydian, level: 1 },
    beds:      { style: 'drive',  bpm: 110, root: 36, scale: major,      level: 0.86 },
    defense:   { style: 'drive',  bpm: 104, root: 38, scale: dorian,     level: 0.88 },
};

export const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

function rhythm(notes: Layer[], pulse: number, beat: number, offbeat: number, busy: boolean): void {
    if (busy || pulse % 2 === 0) notes.push({ f: 138, f2: 54, glide: 0.09, dur: 0.24, vol: 0.052 });
    if (pulse % 2) notes.push({ noise: 'pink', filter: { type: 'bandpass', f: 1560, q: 0.7 }, dur: 0.16, vol: 0.04, pan: -0.12 });
    notes.push({ noise: 'white', filter: { type: 'highpass', f: 5200 }, dur: 0.068, vol: pulse % 2 ? 0.011 : 0.008, delay: offbeat * beat, pan: 0.26, detail: true });
}

const calls = [4, -1, 7, 9, 8, 7, -1, -1, 2, 4, -1, 7, 4, -1, -1, -1];
const answers = [9, 7, -1, 4, 6, -1, 4, 2, -1, 2, 4, 8, 7, -1, -1, -1];

export function matchBeat(theme: Theme, index: number): Layer[] {
    const { style, root, scale, bpm } = theme;
    const bar = Math.floor(index / 4), pulse = index % 4, beat = 60 / bpm;
    const chord = changes[style][bar % 16];
    const pitch = (degree: number) => hz(root + scale[degree % 7] + 12 * Math.floor(degree / 7));
    const bass = pitch(chord) / (pitch(chord) > 155 ? 2 : 1);
    const notes: Layer[] = [];
    const spacious = style === 'drift', stealth = style === 'sneak', swing = style === 'lounge';
    const offbeat = swing ? 0.63 : style === 'bounce' || stealth ? 0.56 : 0.5;
    const breakdown = bar % 8 === 7 || (bar >= 16 && bar < 20);
    if (pulse === 0 || (!spacious && !stealth && pulse === 2)) {
        notes.push({ f: bass * (pulse && (swing || bar % 2) ? 1.5 : 1), wave: 'triangle', vol: 0.046,
            attack: spacious ? 0.24 : 0.012, dur: beat * (spacious ? 4.8 : stealth ? 0.7 : 1.65) });
    }
    if (spacious && !pulse) {
        [2, 4, 8].forEach((degree, part) => notes.push({ f: pitch(chord + degree + 7), vol: 0.014, dur: 5 * beat,
            attack: 0.38, delay: part * 0.11, pan: (part - 1) * 0.38 }));
    } else if (stealth) {
        if (pulse === 2 && bar % 4 !== 3) notes.push({ f: bass * 3, vol: 0.024, delay: offbeat * beat, dur: 0.28, fm: { ratio: 2, index: 0.7 } });
    } else if (!spacious && (pulse === 1 || (pulse === 3 && !breakdown))) {
        const delay = (swing ? pulse === 1 : style === 'bounce') ? offbeat * beat : 0;
        [2, 6].forEach((degree, part) => notes.push({ f: pitch(chord + degree + 7), wave: 'triangle', vol: 0.019,
            delay: delay + part * 0.016, pan: part ? 0.25 : -0.25, dur: beat * (swing ? 1.4 : 0.68), attack: 0.012 }));
    }
    if (!breakdown && (style === 'drive' || style === 'bounce')) {
        rhythm(notes, pulse, beat, offbeat, style === 'drive');
        if (pulse === 0 || pulse === 2) notes.push({ f: bass * 2, wave: 'triangle', dur: 0.21, vol: 0.026, delay: offbeat * beat });
    }
    if (swing && pulse % 2 && !breakdown) notes.push({ noise: 'pink', vol: 0.02, filter: { type: 'bandpass', f: 3600 }, attack: 0.055, dur: 0.26, pan: 0.28, detail: true });
    const melody = (bar % 8 < 4) !== (bar < 16) ? answers : calls;
    const degree = melody[index % 16];
    if (degree >= 0 && !breakdown && (!stealth || bar % 2) && (!spacious || pulse % 2 === 0)) {
        const voice: Wave = style === 'drive' ? 'reed' : swing ? 'triangle' : 'sine';
        const delay = pulse % 2 && !spacious ? beat * offbeat : 0.02;
        const frequency = pitch(chord + degree + 7);
        notes.push({ f: frequency, wave: voice, vol: voice === 'reed' ? 0.015 : 0.029, pan: -0.13, delay,
            dur: beat * (spacious ? 2.8 : stealth ? 0.42 : 0.98), attack: spacious ? 0.055 : 0.009,
            fm: voice === 'sine' ? { ratio: 2, index: spacious ? 0.32 : 0.68 } : undefined });
        if (spacious || style === 'bounce') notes.push({ f: frequency, vol: 0.006, delay: delay + 0.75 * beat, dur: 1.3 * beat, pan: 0.38, detail: true });
    }
    return notes;
}

export function kartBeat(index: number, bpm: number): Layer[] {
    const notes: Layer[] = [], beat = 60 / bpm, pulse = index % 4, bar = Math.floor(index / 4) % 4;
    const root = hz([45, 41, 48, 43][bar]), third = 2 ** ((bar ? 4 : 3) / 12);
    rhythm(notes, pulse, beat, 0.5, true);
    const arp = [1, 1.5, 2, 2 * third, 3, 2 * third, 2, 1.5];
    for (const step of [0, 3, 6, 8, 10, 11, 14]) {
        if (Math.floor(step / 4) === pulse) notes.push({ f: root, wave: 'reed', dur: 0.16, vol: 0.032, delay: step % 4 * beat / 4 });
    }
    for (const half of [0, 1]) notes.push({ f: root * 2 * arp[pulse * 2 + half], wave: 'triangle', vol: 0.023, dur: 0.19, delay: half * beat / 2, pan: half ? 0.19 : -0.19 });
    if (pulse % 2 === 0) notes.push({ f: root * 4 * (pulse ? third : 1), wave: 'horn', dur: 0.47, vol: 0.012 });
    return notes;
}
