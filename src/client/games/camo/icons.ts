// Paint & Seek's HUD icons (raw SVG text, drawn with the kit's .wk-ico; never emoji). The shared ones come from
// src/client/icons; the few the shared set doesn't have are imported here, so they ship in this game's own chunk.
import { ICONS } from '../../icons';
import i_pose from '@phosphor-icons/core/fill/person-arms-spread-fill.svg?raw';
import i_body from '@phosphor-icons/core/fill/shapes-fill.svg?raw';
import i_tap from '@phosphor-icons/core/fill/hand-tap-fill.svg?raw';
import i_ceil from '@phosphor-icons/core/fill/bug-fill.svg?raw';
import i_climb from '@phosphor-icons/core/fill/ladder-fill.svg?raw';

/** by the name used in HUD text as {{name}} */
export const CI: Record<string, string> = {
    paint: ICONS.palette, brush: ICONS.brush, pick: ICONS.eyedropper, pose: i_pose, body: i_body, watch: ICONS.watch, tag: i_tap,
    next: ICONS.caretRight, bucket: ICONS.bucket, undo: ICONS.reset, check: ICONS.check, ceil: i_ceil, climb: i_climb, trophy: ICONS.trophy, up: ICONS.caretUp, down: ICONS.caretDown,
};
