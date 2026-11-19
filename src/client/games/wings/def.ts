// Wobble Wings' definition: in the main bundle, so it stays small. The game itself is ./index (its own chunk).
import { GAMES } from '../../../shared/games';
import { PL_WHEEL } from '../../town/vehicles/planePhysics';
import { VehicleParts } from '../../town/vehicles/models';
import type { MinigameDef } from '../types';
import icon from '@phosphor-icons/core/fill/airplane-tilt-fill.svg?raw';
import dice from '@phosphor-icons/core/fill/dice-five-fill.svg?raw';
import { MAP_ICON, MAP_NAME, MAP_ORDER } from './info';

export const def: MinigameDef = {
    info: GAMES.wings,
    icon,
    art: '/art/wings.webp',
    tone: 'sky',
    blurb: 'Dogfight: lock on, fire missiles, dodge with flares',
    controls: [
        ['Keep your nose on an enemy to lock on, then fire a homing missile, or shred them with the guns. Fly through rings for boost (blue) and repairs (green), and don\'t fly into the scenery.', '', ''],
        ['Steer (the stick pulls the nose up and down too)', 'Mouse · A D / ← →', 'stick'],
        ['Throttle', 'W S / ↑ ↓', 'the up and down buttons'],
        ['Boost', 'hold Shift', 'hold the boost button'],
        ['Guns', 'hold Click / F', 'hold the big crosshair button'],
        ['Missile (when locked)', 'Right-click / Q', 'the rocket button'],
        ['Flares', 'E', 'the sparkle button'],
        ['Scores', 'hold Tab', 'the scores button'],
        ['Watching: next pilot', 'Click · ← →', 'the arrow buttons'],
    ],
    settings: [
        { key: 'mode', label: 'Mode', type: 'select', default: 'ffa', choices: [{ value: 'ffa', label: 'Free-for-all' }, { value: 'teams', label: 'Teams' }] },
        { key: 'map', label: 'Map', type: 'select', default: 'isles', choices: [...MAP_ORDER.map((id) => ({ value: id, label: MAP_NAME[id], icon: MAP_ICON[id] })), { value: 'random', label: 'Random', icon: dice }] },
        { key: 'kills', label: 'Kills to win', type: 'select', default: 15, hint: 'Teams: double, for the whole team', choices: [10, 15, 25].map((n) => ({ value: n, label: String(n) })) },
        { key: 'n', label: 'Pilots', type: 'select', default: 6, hint: 'Bots fill the empty spots', choices: [4, 6, 8].map((n) => ({ value: n, label: String(n) })) },
        { key: 'diff', label: 'Bot skill', type: 'select', default: 'normal', choices: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }] },
    ],
    picks: [],
    addToTown(town, open) {
        // the hangar at the airfield
        town.addBuilder((c) => {
            const cx = -140, cz = -182, W = c.world;
            W.solid(cx - 18, 0, cz - 12, cx + 18, 0.4, cz + 10, c.cmat('#c9ccd1'));
            for (const sx of [-1, 1]) W.solid(cx + sx * 17.5 - 0.5, 0.4, cz - 12, cx + sx * 17.5 + 0.5, 14, cz + 10, c.cmat('#8d99ae'));
            W.solid(cx - 18, 0.4, cz - 12.5, cx + 18, 14, cz - 11.5, c.cmat('#8d99ae'));
            for (let k = 0; k < 9; k++) W.deco(cx - 18.5 + k * 4.1, 14 + Math.sin(k / 8 * Math.PI) * 4, cz - 12.5, cx - 14.4 + k * 4.1, 15 + Math.sin(k / 8 * Math.PI) * 4, cz + 10.5, c.cmat('#5c677d'));
            W.deco(cx - 12, 15, cz + 10.2, cx + 12, 19.5, cz + 10.6, c.cmat('#0b2f6b'));
            c.addSign(cx, 17.2, cz + 10.65, 23, 4.2, c.signTex('WOBBLE WINGS', 'PRESS E · DOGFIGHT', '#0b2f6b'), 0);
            const parts = new VehicleParts();
            const p = parts.plane('#3a86ff'); p.root.position.set(cx - 4, PL_WHEEL + 0.4, cz - 2); p.root.rotation.y = Math.PI * 0.85; c.addMesh(p.root);
            const q = parts.plane('#ff5a5a'); q.root.position.set(cx + 8, PL_WHEEL + 0.4, cz - 4); q.root.rotation.y = -Math.PI * 0.8; c.addMesh(q.root);
            c.addInteractable({ x: cx, y: 0, z: cz + 14, r: 12, h: 6, text: 'Dogfight', obj: 'Wobble Wings', act: open });
        });
    },
    load: () => import('./index'),
};
