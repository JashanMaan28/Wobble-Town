// Prop Hunt's HUD icons (raw SVG text, drawn with the kit's .wk-ico; never emoji). The shared ones come from
// src/client/icons; the few the shared set doesn't have are imported here, so they ship in Prop Hunt's own chunk.
import { ICONS } from '../../icons';
import i_lockOpen from '@phosphor-icons/core/fill/lock-open-fill.svg?raw';
import i_spiral from '@phosphor-icons/core/fill/spiral-fill.svg?raw';
import i_board from '@phosphor-icons/core/fill/list-numbers-fill.svg?raw';
import i_note from '@phosphor-icons/core/fill/music-note-fill.svg?raw';

export const PI = {
    hider: ICONS.mask, seeker: ICONS.target, spec: ICONS.ghost, watch: ICONS.watch,
    become: ICONS.mask, lock: ICONS.lock, unlock: i_lockOpen, taunt: ICONS.megaphone, peek: ICONS.watch, fire: ICONS.target,
    prev: ICONS.caretLeft, next: ICONS.caretRight, free: ICONS.video, board: i_board, close: ICONS.close, leave: ICONS.leave,
    heart: ICONS.heart, box: ICONS.box, star: ICONS.star, timer: ICONS.timer, hide: ICONS.hide, sound: ICONS.sound, note: i_note,
    dizzy: i_spiral, crown: ICONS.crown, trophy: ICONS.trophy, click: ICONS.click, medal: ICONS.medal,
} as const;
export type PropIcon = keyof typeof PI;
