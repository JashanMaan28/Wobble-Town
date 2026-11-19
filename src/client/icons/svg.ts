// Turns an icon's raw SVG text into markup that carries the kit's .wk-ico class.
// No React here: HUDs built as plain DOM, touch buttons and canvases use this directly.

const inner = new Map<string, string>();

/** what's inside the <svg> tag of a raw icon (cached) */
export function iconInner(raw: string): string {
    let v = inner.get(raw);
    if (v === undefined) {
        const a = raw.indexOf('>'), b = raw.lastIndexOf('</svg>');
        v = a >= 0 && b > a ? raw.slice(a + 1, b) : '';
        inner.set(raw, v);
    }
    return v;
}

/**
 * An icon as an HTML string: <svg class="wk-ico ...">. `cls` adds kit modifiers
 * ('wk-ico--sun', 'wk-ico--ink', 'wk-ico--lg') or your own class names.
 */
export function svgIcon(raw: string, cls = ''): string {
    return `<svg class="wk-ico${cls ? ' ' + cls : ''}" viewBox="0 0 256 256" aria-hidden="true" focusable="false">${iconInner(raw)}</svg>`;
}

/** is this string an icon's raw SVG (and not a picture address or a colour)? */
export const isSvg = (s: string): boolean => s.startsWith('<svg');
