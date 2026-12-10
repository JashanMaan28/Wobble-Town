// Wobble Kart's definition: in the main bundle, so it stays small. The game itself is ./index (its own chunk).
import { GAMES } from '../../../shared/games';
import type { MinigameDef } from '../types';
import { CARS } from './cars';
import { KART_COLORS, TRACK_HINT, TRACK_NAME, TRACK_ORDER } from './info';
import i_kart from '@phosphor-icons/core/fill/flag-checkered-fill.svg?raw';
import i_sunset from '@phosphor-icons/core/fill/sun-horizon-fill.svg?raw';
import i_coast from '@phosphor-icons/core/fill/tree-palm-fill.svg?raw';
import i_canyon from '@phosphor-icons/core/fill/mountains-fill.svg?raw';
import i_neon from '@phosphor-icons/core/fill/city-fill.svg?raw';
import i_farm from '@phosphor-icons/core/fill/barn-fill.svg?raw';
import i_woods from '@phosphor-icons/core/fill/tree-evergreen-fill.svg?raw';
import i_city from '@phosphor-icons/core/fill/traffic-signal-fill.svg?raw';
import i_beach from '@phosphor-icons/core/fill/waves-fill.svg?raw';
import i_summit from '@phosphor-icons/core/fill/snowflake-fill.svg?raw';
import i_garage from '@phosphor-icons/core/fill/garage-fill.svg?raw';

const TRACK_ICON = { sunset: i_sunset, coast: i_coast, canyon: i_canyon, neon: i_neon, hayfield: i_farm, pinewood: i_woods, downtown: i_city, shores: i_beach, summit: i_summit } as const;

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
        ['Garage: buy cars with the coins you win, pick your ride', 'G (on the grid or after a race)', 'GARAGE button'],
        ['Look back', 'Q', ''],
        ['Back on the road', 'R', ''],
        ['Watching: switch racer · camera', '← → / click · V', 'arrow buttons · camera button'],
    ],
    settings: [
        { key: 'track', label: 'Track', type: 'select', default: 'sunset', choices: TRACK_ORDER.map((id) => ({ value: id, label: TRACK_NAME[id], icon: TRACK_ICON[id], hint: TRACK_HINT[id] })) },
        { key: 'speed', label: 'Speed', type: 'select', default: 'fast', hint: 'Insane is really fast', choices: [{ value: 'normal', label: 'Normal' }, { value: 'fast', label: 'Fast' }, { value: 'insane', label: 'Insane' }] },
        { key: 'racers', label: 'Racers', type: 'select', default: 8, hint: 'Bots fill the empty spots', choices: [4, 6, 8].map((n) => ({ value: n, label: String(n) })) },
        { key: 'diff', label: 'Difficulty', type: 'select', default: 'normal', choices: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }] },
        { key: 'laps', label: 'Laps', type: 'select', default: 3, choices: [2, 3, 5].map((n) => ({ value: n, label: String(n) })) },
    ],
    picks: [
        // the garage (opened from the race screen) sells cars for kart coins; a car you don't own yet falls back to your garage's pick
        {
            key: 'car', label: 'Car', type: 'select', default: 'garage', hint: 'Buy cars in the Garage, on the race screen',
            choices: [{ value: 'garage', label: 'My garage pick', icon: i_garage }, ...CARS.map((c) => ({ value: c.id, label: c.price ? `${c.name} (${c.price} coins)` : c.name, icon: c.color, hint: c.kind }))],
        },
        { key: 'color', label: 'Kart color', type: 'select', default: 0, choices: KART_COLORS.map(([name, c], i) => ({ value: i, label: name, icon: c })) },
        { key: 'autoGas', label: 'Auto-gas', type: 'toggle', default: false, hint: 'The kart accelerates by itself; you just steer' },
    ],
    load: () => import('./index'),
};
