// The game's icons. See core.ts for the shared set and how a minigame brings its own.

import { ICONS, type IconName } from './core';
import { svgIcon } from './svg';

export { ICONS, type IconName } from './core';
export { svgIcon, iconInner, isSvg } from './svg';

/** a shared icon as an HTML string: icon('play'), icon('heart', 'wk-ico--berry') */
export const icon = (name: IconName, cls = ''): string => svgIcon(ICONS[name], cls);
