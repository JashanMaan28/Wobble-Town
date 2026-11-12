// Wobble Strike's definition: in the main bundle, so it stays small. The game itself is ./index (its own chunk).
// The arcade cabinet in the town already opens this lobby, so there's no addToTown.
import { GAMES } from '../../../shared/games';
import type { MinigameDef } from '../types';
import icon from '@phosphor-icons/core/fill/crosshair-fill.svg?raw';
import { AGENT_IDS, AGENT_INFO, MAP_INFO, MODES } from './info';

const teams = (v: Record<string, unknown>) => v.mode !== 'dm';

export const def: MinigameDef = {
    info: GAMES.strike,
    icon,
    art: '/art/strike.webp',
    tone: 'berry',
    blurb: 'Tactical team shooter with agents and abilities',
    controls: [
        ['Standard: attackers plant the Core on site A or B, defenders stop them or defuse it. Buy every round; sides swap at halftime.', '', ''],
        ['Move · walk quietly · crouch · jump', 'WASD · hold Shift · Z · Space', 'stick · WALK · CROUCH · JUMP'],
        ['Aim and shoot · zoom', 'mouse · left click · right click', 'drag the right side · FIRE · AIM'],
        ['Reload · guns · switch', 'R · 1 2 3 · wheel', 'R · SWAP'],
        ['Abilities (C and Q are bought, E is free every round, X is your ultimate)', 'C Q E X', 'the four ability buttons'],
        ['Plant / defuse the Core', 'hold F', 'hold F'],
        ['Buy menu · scores', 'B · hold Tab', 'BUY · SCORE'],
        ['Tip: stand still (or walk) for your first shots to land. Running and jumping throw your aim off.', '', ''],
        ['Watching: switch player · first/third person · free camera · overview', '← → / click · V · F · O', 'the arrows · the eye button'],
    ],
    settings: [
        { key: 'mode', label: 'Mode', type: 'select', default: 'std', choices: (['std', 'quick', 'tdm', 'dm'] as const).map((m) => ({ value: m, label: MODES[m].short, hint: MODES[m].desc })) },
        { key: 'first', label: 'Match length', type: 'select', default: 7, hint: 'Sides swap at halftime', choices: [[5, 'First to 5'], [7, 'First to 7'], [13, 'First to 13']].map(([v, l]) => ({ value: v as number, label: l as string })), when: (v) => v.mode === 'std' || v.mode === undefined },
        { key: 'size', label: 'Team size', type: 'select', default: 5, choices: [{ value: 3, label: '3 v 3' }, { value: 5, label: '5 v 5' }], when: teams },
        { key: 'dmN', label: 'Players', type: 'select', default: 8, choices: [6, 8, 10].map((n) => ({ value: n, label: String(n) })), when: (v) => v.mode === 'dm' },
        { key: 'dmMap', label: 'Map', type: 'select', default: 'ridge', choices: (['ridge', 'sand'] as const).map((m) => ({ value: m, label: MAP_INFO[m].name, icon: MAP_INFO[m].icon })), when: (v) => v.mode === 'dm' },
        { key: 'diff', label: 'Bot skill', type: 'select', default: 'normal', choices: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }] },
        { key: 'coop', label: 'All players on the same team (against bots)', type: 'toggle', default: false, when: teams },
    ],
    picks: [
        { key: 'agent', label: 'Agent', type: 'select', default: 'jolt', choices: AGENT_IDS.map((id) => ({ value: id, label: AGENT_INFO[id].name, icon: AGENT_INFO[id].icon, hint: `${AGENT_INFO[id].role} · ${AGENT_INFO[id].blurb} · ${AGENT_INFO[id].abil}` })) },
    ],
    load: () => import('./index'),
};
