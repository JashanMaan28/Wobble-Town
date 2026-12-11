// Wobbly Soccer's definition: in the main bundle, so it stays small. The game itself is ./index (its own chunk).
//
// The cosmetics (140 skins, two of them premium; 137 hats, 56 boots, 76 accessories, 85 balls, 24 arenas) are too many to list here, so
// the lobby's choices start with just the defaults and are filled from ./cosmetics/names (its own small chunk,
// fetched at startup). A look saved on your account becomes your default on a new browser.
import { GAMES } from '../../../shared/games';
import type { Json } from '../../../shared/protocol';
import { pickItem } from '../../../shared/shop';
import { accountStore } from '../../state/account';
import type { Choice, MinigameDef, OptionDef } from '../types';
import i_soccer from '@phosphor-icons/core/fill/soccer-ball-fill.svg?raw';
import i_rare from '@phosphor-icons/core/fill/diamond-fill.svg?raw';
import i_epic from '@phosphor-icons/core/fill/star-fill.svg?raw';
import i_legend from '@phosphor-icons/core/fill/crown-simple-fill.svg?raw';
import { MODE_ORDER, MODES, TARGETS, TIMES, fmtClock, type ModeId } from './info';

const kind = (v: Record<string, Json>) => MODES[(v.mode as ModeId) ?? 'classic']?.kind ?? 'goals';
const RARITY = ['', 'Rare', 'Epic', 'Legendary'];
/** a rarity's icon in the lobby's list (raw SVG from the icon set): rare, epic, legendary */
const MARK = ['', i_rare, i_epic, i_legend];

const look = (key: string, label: string, def: string, defName: string): OptionDef =>
    ({ key, label, type: 'select', default: def, choices: [{ value: def, label: defName }] });

const LOOK_KEYS = { skin: 'skin', hat: 'hat', boots: 'boots', acc: 'acc' } as const;

export const def: MinigameDef = {
    info: GAMES.soccer,
    icon: i_soccer,
    art: '/art/soccer.webp',
    tone: 'leaf',
    blurb: 'Wobbly blobs, one ball: charge your jump, lean to aim it, head it in',
    controls: [
        ['Hold jump to charge (the blob squashes, then glows gold when full), lean to aim, let go to launch. Head or bump the ball into their goal.', '', ''],
        ['Charge jump (hold, release)', 'W / ↑', 'hold JUMP'],
        ['Lean left / right', 'A D / ← →', 'the arrow buttons'],
        ['Dig: scoop a ball off the ground (hold to dig harder)', 'S / ↓', 'DIG'],
        ['Duel (when the ball is pinned for 4 s): mash jump', 'W / ↑', 'JUMP'],
        ['Same keyboard: Player 2 · Player 3 · Player 4', '↑ ← → ↓ · T F H G · I J L K', ''],
        ['Mute', 'M', 'the speaker button'],
    ],
    settings: [
        { key: 'mode', label: 'Mode', type: 'select', default: 'classic', choices: MODE_ORDER.map((id) => ({ value: id, label: MODES[id].name, hint: MODES[id].desc })) },
        { key: 'target', label: 'First to', type: 'select', default: 5, choices: TARGETS.map((n) => ({ value: n, label: `${n} goals` })), when: (v) => kind(v) === 'goals' },
        { key: 'time', label: 'Match time', type: 'select', default: 90, choices: TIMES.map((s) => ({ value: s, label: fmtClock(s) })), when: (v) => kind(v) === 'time' },
        { key: 'size', label: 'Teams', type: 'select', default: 1, hint: 'Bots fill the empty spots', choices: [{ value: 1, label: '1v1' }, { value: 2, label: '2v2' }] },
        { key: 'field', label: 'Field', type: 'select', default: 'standard', choices: [{ value: 'standard', label: 'Standard' }, { value: 'long', label: 'Long', hint: 'Twice as wide; the camera follows the ball' }] },
        { key: 'diff', label: 'Bot skill', type: 'select', default: 'normal', choices: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }] },
        {
            key: 'couch', label: 'Same keyboard', type: 'select', default: 'off', hint: 'Playing alone: friends share your keyboard',
            choices: [
                { value: 'off', label: 'Just me' },
                { value: 'vs', label: 'Friend vs me', hint: 'Player 2 on the arrows, on the other team' },
                { value: 'with', label: 'Friend with me', hint: '2v2: Player 3 on the arrows, on your team, against bots' },
                { value: 'four', label: '4 players', hint: '2v2: you + T F H G against the arrows + I J K L' },
            ],
        },
        look('arena', 'Arena', 'night', 'Night Stadium'),
        look('ball', 'Ball', 'classic', 'Classic'),
    ],
    picks: [
        look('skin', 'Skin', 'classic', 'Classic'),
        look('hat', 'Hat', 'none', 'None'),
        look('boots', 'Boots', 'none', 'None'),
        look('acc', 'Accessory', 'none', 'None'),
    ],
    addToTown(town) {
        // the cabinet is in the base town already (the Pixel Arcade); here we only fill in the lobby's look choices
        void import('./cosmetics/names').then(({ LOOKS }) => {
            const fill = (o: OptionDef | undefined, cat: keyof typeof LOOKS) => {
                if (!o) return;
                // skins show a snapshot of the blob's top half (scripts/soccer-skin-art.mjs draws them); the rest, their rarity
                const list = LOOKS[cat].map(([value, label, r]): Choice => {
                    const item = pickItem('soccer', cat, value);
                    return {
                        value, label, icon: cat === 'skin' ? `/art/soccer/skins/${value}.webp` : MARK[r] || undefined,
                        hint: item ? `Premium · ${RARITY[r] || 'Common'}` : RARITY[r] || undefined, ...(item ? { item: item.id } : {}),
                    };
                });
                // premium choices (sold for Wobux) right after the default, where they're seen
                o.choices = [list[0]!, ...list.slice(1).filter((c) => c.item), ...list.slice(1).filter((c) => !c.item)];
            };
            for (const k of ['arena', 'ball'] as const) fill(def.settings.find((o) => o.key === k), k);
            for (const k of Object.keys(LOOK_KEYS) as (keyof typeof LOOK_KEYS)[]) fill(def.picks.find((o) => o.key === k), k);
            // the look saved on the account (the match saves it) is the default for a new browser
            const net = town.remotes.attached;
            const fromAccount = () => {
                let saved: Record<string, Json> | null = null;
                try { saved = JSON.parse(net?.accounts.load('wobbleTown.soccer.look') ?? 'null') as Record<string, Json> | null; } catch { saved = null; }
                if (!saved || typeof saved !== 'object') return;
                const owned = accountStore.getState().acct?.owned ?? [];
                for (const o of def.picks) {
                    const v = saved[o.key];
                    if (typeof v === 'string' && o.choices?.some((c) => c.value === v && (!c.item || owned.includes(c.item)))) o.default = v;
                }
            };
            fromAccount();
            net?.on('account', fromAccount);
        }).catch(() => { /* the defaults still work */ });
    },
    load: () => import('./index'),
};
