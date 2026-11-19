// Wobble Kart's definition: in the main bundle, so it stays small. The game itself is ./index (its own chunk).
import { GAMES } from '../../../shared/games';
import type { MinigameDef } from '../types';
import { KART_COLORS, TRACK_NAME, TRACK_ORDER } from './info';
import i_kart from '@phosphor-icons/core/fill/flag-checkered-fill.svg?raw';
import i_sunset from '@phosphor-icons/core/fill/sun-horizon-fill.svg?raw';
import i_coast from '@phosphor-icons/core/fill/tree-palm-fill.svg?raw';
import i_canyon from '@phosphor-icons/core/fill/mountains-fill.svg?raw';
import i_neon from '@phosphor-icons/core/fill/city-fill.svg?raw';

const TRACK_ICON = { sunset: i_sunset, coast: i_coast, canyon: i_canyon, neon: i_neon } as const;

export const def: MinigameDef = {
    info: GAMES.kart,
    icon: i_kart,
    art: '/art/kart.webp',
    tone: 'sun',
    blurb: 'Kart racing with drifts and boosts',
    controls: [
        ['Gas', 'W / ↑', 'automatic'],
        ['Brake / reverse', 'S / ↓', 'BRAKE'],
        ['Steer', 'A D / ← →', 'stick'],
        ['Drift: hold while turning until the sparks turn blue → orange → purple, then let go for a boost', 'Space', 'hold DRIFT'],
        ['Use your item', 'Shift / E', 'ITEM'],
        ['Rocket start: hold gas when the second light turns on', 'W', ''],
        ['Look back', 'Q', ''],
        ['Back on the road', 'R', ''],
        ['Watching: switch racer · camera', '← → / click · V', 'arrow buttons · camera button'],
    ],
    settings: [
        { key: 'track', label: 'Track', type: 'select', default: 'sunset', choices: TRACK_ORDER.map((id) => ({ value: id, label: TRACK_NAME[id], icon: TRACK_ICON[id] })) },
        { key: 'speed', label: 'Speed', type: 'select', default: 'fast', hint: 'Insane is really fast', choices: [{ value: 'normal', label: 'Normal' }, { value: 'fast', label: 'Fast' }, { value: 'insane', label: 'Insane' }] },
        { key: 'racers', label: 'Racers', type: 'select', default: 8, hint: 'Bots fill the empty spots', choices: [4, 6, 8].map((n) => ({ value: n, label: String(n) })) },
        { key: 'diff', label: 'Difficulty', type: 'select', default: 'normal', choices: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }] },
        { key: 'laps', label: 'Laps', type: 'select', default: 3, choices: [2, 3, 5].map((n) => ({ value: n, label: String(n) })) },
    ],
    picks: [
        { key: 'color', label: 'Kart color', type: 'select', default: 0, choices: KART_COLORS.map(([name, c], i) => ({ value: i, label: name, icon: c })) },
        { key: 'autoGas', label: 'Auto-gas', type: 'toggle', default: false, hint: 'The kart accelerates by itself; you just steer' },
    ],
    load: () => import('./index'),
};
