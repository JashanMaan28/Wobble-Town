// The flat chess pieces for the 2D board, the captured rows and the promotion picker: our own chunky shapes,
// drawn as SVG with the kit's thick ink outline (a cream set and a plum set, like the 3D ones).

import type { ReactElement } from 'react';
import { BISHOP, BLACK_BIT, KING, KNIGHT, PAWN, QUEEN, ROOK } from './rules';

const BASE = <path d="M22 80 Q22 74 28 74 H72 Q78 74 78 80 V86 Q78 90 74 90 H26 Q22 90 22 86 Z" />;

const SHAPES: Record<number, ReactElement> = {
    [PAWN]: <>
        <path d="M37 74 L43 46 H57 L63 74 Z" />
        <rect x="33" y="41" width="34" height="8" rx="4" />
        <circle cx="50" cy="29" r="14" />
        {BASE}
    </>,
    [ROOK]: <>
        <path d="M33 74 L35 40 H65 L67 74 Z" />
        <path d="M28 18 H38 V26 H45 V18 H55 V26 H62 V18 H72 V36 Q72 40 68 40 H32 Q28 40 28 36 Z" />
        {BASE}
    </>,
    [KNIGHT]: <>
        <path d="M33 74 L37 58 L27 54 Q22 51 24 45 L38 30 L40 18 L49 25 L57 21 Q73 27 73 50 L71 74 Z" />
        <circle cx="45" cy="36" r="3.2" className="chess-g__eye" />
        {BASE}
    </>,
    [BISHOP]: <>
        <path d="M37 74 Q35 62 42 52 H58 Q65 62 63 74 Z" />
        <rect x="36" y="46" width="28" height="8" rx="4" />
        <path d="M50 14 Q65 26 60 42 Q57 47 50 47 Q43 47 40 42 Q35 26 50 14 Z" />
        <path d="M53 25 L46 35" className="chess-g__cut" />
        <circle cx="50" cy="11" r="5" />
        {BASE}
    </>,
    [QUEEN]: <>
        <path d="M31 68 L24 32 L35 48 L39 25 L45 46 L50 20 L55 46 L61 25 L65 48 L76 32 L69 68 Z" />
        <rect x="29" y="64" width="42" height="10" rx="4" />
        <circle cx="24" cy="30" r="5" /><circle cx="39" cy="23" r="5" /><circle cx="50" cy="17" r="5.5" /><circle cx="61" cy="23" r="5" /><circle cx="76" cy="30" r="5" />
        {BASE}
    </>,
    [KING]: <>
        <path d="M31 70 L27 42 Q50 32 73 42 L69 70 Z" />
        <rect x="29" y="64" width="42" height="10" rx="4" />
        <path d="M46 8 H54 V16 H62 V24 H54 V36 H46 V24 H38 V16 H46 Z" />
        {BASE}
    </>,
};

/** one piece (a number from rules.ts) */
export function Glyph({ p, className }: { p: number; className?: string }): ReactElement | null {
    const shape = SHAPES[p & 7];
    if (!shape) return null;
    return (
        <svg className={'chess-g ' + (p & BLACK_BIT ? 'chess-g--b' : 'chess-g--w') + (className ? ' ' + className : '')} viewBox="0 0 100 100" aria-hidden="true">
            <g className="chess-g__body">{shape}</g>
        </svg>
    );
}

export const PIECE_NAMES: Record<number, string> = { [PAWN]: 'Pawn', [KNIGHT]: 'Knight', [BISHOP]: 'Bishop', [ROOK]: 'Rook', [QUEEN]: 'Queen', [KING]: 'King' };
