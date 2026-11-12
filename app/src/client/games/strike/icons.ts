// Strike's HUD icons (raw SVG text, drawn with the kit's .wk-ico). The shared ones come from src/client/icons; the
// few the shared set doesn't have are imported here, so they ship in Strike's own chunk.
import { ICONS } from '../../icons';
import i_side from '@phosphor-icons/core/fill/crosshair-simple-fill.svg?raw';
import i_shot from '@phosphor-icons/core/fill/circles-three-fill.svg?raw';
import i_heavy from '@phosphor-icons/core/fill/barbell-fill.svg?raw';
import i_knife from '@phosphor-icons/core/fill/knife-fill.svg?raw';
import i_reload from '@phosphor-icons/core/fill/arrows-clockwise-fill.svg?raw';
import i_crouch from '@phosphor-icons/core/fill/caret-double-down-fill.svg?raw';
import i_swap from '@phosphor-icons/core/fill/swap-fill.svg?raw';
import i_core from '@phosphor-icons/core/fill/diamond-fill.svg?raw';
import i_use from '@phosphor-icons/core/fill/hand-fill.svg?raw';
import type { GunClass } from './weapons';

export const SI = {
    heart: ICONS.heart, shield: ICONS.shield, coins: ICONS.coins, timer: ICONS.timer, skull: ICONS.skull, head: ICONS.crosshair,
    watch: ICONS.watch, prev: ICONS.caretLeft, next: ICONS.caretRight, leave: ICONS.leave, check: ICONS.check, click: ICONS.click,
    fire: ICONS.crosshair, aim: ICONS.binoculars, reload: i_reload, crouch: i_crouch, use: i_use, swap: i_swap, buy: ICONS.shop,
    core: i_core, people: ICONS.people, trophy: ICONS.trophy, net: ICONS.globe, bot: ICONS.robot,
} as const;

/** a sticker for each kind of gun (and the knife) */
export const GUN_ICON: Record<GunClass, string> = {
    melee: i_knife, side: i_side, smg: ICONS.fast, shot: i_shot, rifle: ICONS.crosshair, snip: ICONS.target, heavy: i_heavy,
};
