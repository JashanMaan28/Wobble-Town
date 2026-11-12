// Wobble Beds' own icons (Phosphor "fill", see src/client/icons). Items, shop tabs, upgrades and the HUD refer to
// them by these names; the raw SVG ships in this game's chunk only.

import sword from '@phosphor-icons/core/fill/sword-fill.svg?raw';
import wand from '@phosphor-icons/core/fill/magic-wand-fill.svg?raw';
import hammer from '@phosphor-icons/core/fill/hammer-fill.svg?raw';
import axe from '@phosphor-icons/core/fill/axe-fill.svg?raw';
import scissors from '@phosphor-icons/core/fill/scissors-fill.svg?raw';
import target from '@phosphor-icons/core/fill/target-fill.svg?raw';
import arrow from '@phosphor-icons/core/fill/arrow-up-right-fill.svg?raw';
import fire from '@phosphor-icons/core/fill/fire-fill.svg?raw';
import bomb from '@phosphor-icons/core/fill/bomb-fill.svg?raw';
import orange from '@phosphor-icons/core/fill/orange-fill.svg?raw';
import sphere from '@phosphor-icons/core/fill/sphere-fill.svg?raw';
import shield from '@phosphor-icons/core/fill/shield-fill.svg?raw';
import shieldPlus from '@phosphor-icons/core/fill/shield-plus-fill.svg?raw';
import flame from '@phosphor-icons/core/fill/flame-fill.svg?raw';
import bolt from '@phosphor-icons/core/fill/lightning-fill.svg?raw';
import heart from '@phosphor-icons/core/fill/heart-fill.svg?raw';
import heartBreak from '@phosphor-icons/core/fill/heart-break-fill.svg?raw';
import siren from '@phosphor-icons/core/fill/siren-fill.svg?raw';
import cube from '@phosphor-icons/core/fill/cube-fill.svg?raw';
import toolbox from '@phosphor-icons/core/fill/toolbox-fill.svg?raw';
import bed from '@phosphor-icons/core/fill/bed-fill.svg?raw';
import skull from '@phosphor-icons/core/fill/skull-fill.svg?raw';
import sparkle from '@phosphor-icons/core/fill/sparkle-fill.svg?raw';
import crown from '@phosphor-icons/core/fill/crown-simple-fill.svg?raw';
import timer from '@phosphor-icons/core/fill/timer-fill.svg?raw';
import cart from '@phosphor-icons/core/fill/shopping-cart-fill.svg?raw';
import up from '@phosphor-icons/core/fill/arrow-fat-up-fill.svg?raw';
import eye from '@phosphor-icons/core/fill/eye-fill.svg?raw';
import run from '@phosphor-icons/core/fill/person-simple-run-fill.svg?raw';
import feet from '@phosphor-icons/core/fill/footprints-fill.svg?raw';
import next from '@phosphor-icons/core/fill/caret-right-fill.svg?raw';
import close from '@phosphor-icons/core/fill/x-fill.svg?raw';
import gem from '@phosphor-icons/core/fill/diamond-fill.svg?raw';
import trophy from '@phosphor-icons/core/fill/trophy-fill.svg?raw';
import plus from '@phosphor-icons/core/fill/plus-fill.svg?raw';

export const BI = {
    sword, stick: wand, pick: hammer, axe, shears: scissors, bow: target, arrows: arrow, fireball: fire, tnt: bomb, apple: orange, pearl: sphere, armor: shield,
    sharp: sword, prot: shieldPlus, forge: flame, haste: bolt, heal: heart, trap: siren,
    blocks: cube, tools: toolbox, ranged: target, utility: bomb,
    bed, heart, heartBreak, shield, skull, sparkle, crown, timer, shop: cart, up, eye, run, sneak: feet, next, close, gem, trophy, plus, bolt, siren, cube,
} as const;

export type BedsIcon = keyof typeof BI;
/** an icon's raw SVG by name ('' for an unknown name) */
export const bi = (n: string): string => (BI as Record<string, string>)[n] ?? '';
