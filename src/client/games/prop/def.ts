// Prop Hunt's definition: in the main bundle, so it stays small. The game itself is ./index (its own chunk), and the
// props on the stall in town come from ./kiosk, fetched after the town is up.
import { GAMES } from '../../../shared/games';
import type { MinigameDef } from '../types';
import { SPOTS } from '../../town/layout';
import { turned } from '../../town/build';
import icon from '@phosphor-icons/core/fill/mask-happy-fill.svg?raw';
import { MAPS } from './mapinfo';

const sel = (key: string, label: string, def: string | number, choices: [string | number, string][], hint?: string) =>
    ({ key, label, type: 'select' as const, default: def, hint, choices: choices.map(([value, l]) => ({ value, label: l })) });

export const def: MinigameDef = {
    info: GAMES.prop,
    icon,
    art: '/art/prop.webp',
    tone: 'sky',
    blurb: 'Hiders turn into props, seekers hunt them',
    controls: [
        ['Hiders turn into props and blend in: in a toy shop, a diner, a haunted manor, a supermarket, a camp, a pirate ship, a school or an office. Seekers get a few minutes to find them, but every real prop they hit costs them health. Roles swap every round; the best total score wins.', '', ''],
        ['Move · jump', 'WASD · Space', 'stick · JUMP'],
        ['Hider: aim at a prop and become it', 'E / Click', 'the mask button'],
        ['Hider: lock / unlock your rotation', 'R', 'the lock button'],
        ['Hider: taunt (+3, but they hear you). Stay quiet too long and you taunt anyway', 'T', 'the megaphone button'],
        ['Hider: watch the others while you stay hidden', 'V', 'the eye button'],
        ['Seeker: blast suspicious props (a hit on a hider locks your aim on; a real prop costs you health)', 'Click', 'hold the target button'],
        ['Found: join the seekers, or spectate', 'V', 'the eye button'],
        ['Spectating: switch player · free camera', '← → / Click · F', 'the arrow buttons · the camera button'],
        ['Scores', 'hold Tab', 'the list button (top right)'],
        ['Points: a hit on a hider +1 · finding one +20 · a taunt +3 · surviving the round +30 · a point every 5 s still hiding', '', ''],
    ],
    settings: [
        {
            key: 'map', label: 'Map', type: 'select', default: 'depot', hint: 'Random picks a different one each match',
            choices: [{ value: 'random', label: 'Random', hint: 'Any of them, picked when the match starts' }, ...MAPS.map((m) => ({ value: m.id, label: m.name, hint: m.hint }))],
        },
        sel('rounds', 'Rounds', 3, [[2, '2'], [3, '3'], [4, '4']], 'Everyone gets a turn as a seeker'),
        sel('n', 'Players', 8, [[6, '6'], [8, '8'], [10, '10']], 'Bots fill the empty spots · about a third are seekers'),
        sel('hide', 'Hide time', 30, [[20, '20 s'], [30, '30 s'], [45, '45 s']]),
        sel('hunt', 'Hunt time', 180, [[120, '2 min'], [180, '3 min'], [240, '4 min']]),
        sel('diff', 'Bot skill', 'normal', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']]),
        sel('auto', 'Auto taunt', 30, [[0, 'Off'], [45, '45 s'], [30, '30 s'], [20, '20 s']], 'Hiders who stay quiet this long taunt anyway'),
        { key: 'lock', label: 'Aim lock', type: 'toggle', default: true, hint: 'Hitting a hider locks your aim onto it' },
        sel('found', 'When found', 'seek', [['seek', 'Join seekers'], ['spec', 'Spectate']], 'Spectators can follow anyone or fly around'),
    ],
    picks: [],
    addToTown(town, open) {
        // a striped stall in the sports park; built facing south, turned to face the plaza (north)
        const { x: cx, z: cz } = SPOTS.prop;
        town.addBuilder((c0) => {
            const c = turned(c0, cx, cz, 2), W = c.world;
            W.deco(cx - 12, 0, cz - 9, cx + 12, 0.08, cz + 9, c.cmat('#f6e7c1', { map: c.tex.tile, tile: 4 }));
            for (const [dx, dz] of [[-11, -8], [11, -8], [-11, 8], [11, 8]] as const) W.solid(cx + dx - 0.5, 0, cz + dz - 0.5, cx + dx + 0.5, 11, cz + dz + 0.5, c.cmat('#ffd23f'));
            for (let i = 0; i < 8; i++) W.deco(cx - 12 + i * 3, 11, cz - 9.6, cx - 9 + i * 3, 11.9 + (i % 2) * 0.3, cz + 9.6, c.cmat(i % 2 ? '#ffffff' : '#7b2ff7'));
            W.deco(cx - 10, 12.1, cz + 9.0, cx + 10, 15.1, cz + 9.4, c.cmat('#2b2e35'));
            c.addSign(cx, 13.6, cz + 9.45, 19, 2.6, c.signTex('PROP HUNT', 'PRESS E · HIDE AS A PROP', '#7b2ff7'), 0);
            c.addSign(cx, 13.6, cz + 8.95, 19, 2.6, c.signTex('PROP HUNT', 'HIDE · SEEK · TAUNT', '#7b2ff7'), Math.PI);
            W.deco(cx - 11.4, 0, cz - 8.6, cx + 11.4, 8, cz - 8.2, c.cmat('#e9dcf9', { map: c.tex.plaster, tile: 6 }));
            c.addInteractable({ x: cx, y: 0, z: cz + 3, r: 12, h: 6, text: 'Play', obj: 'Prop Hunt', act: open });
        });
        // a few props with googly eyes on the stall: one of them is not like the others
        void import('./kiosk').then((k) => town.addBuilder((c) => k.buildKiosk(turned(c, cx, cz, 2), cx, cz))).catch(() => { /* the stall just stays empty */ });
    },
    load: () => import('./index'),
};
