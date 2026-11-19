// Fills the kit demo page's <i data-i="name" data-c="classes"> placeholders with icons from the shared set.
import { icon, type IconName } from '../../src/client/icons';

for (const el of Array.from(document.querySelectorAll<HTMLElement>('i[data-i]'))) el.outerHTML = icon(el.dataset.i as IconName, el.dataset.c ?? '');
