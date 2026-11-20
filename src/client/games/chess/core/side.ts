/** White starts at rank 0 and moves first; Black starts at the far rank. */
export const Side = { White: 'White', Black: 'Black' } as const;
export type Side = (typeof Side)[keyof typeof Side];

export const SIDES: readonly Side[] = [Side.White, Side.Black];

export function opponent(side: Side): Side {
    return side === Side.White ? Side.Black : Side.White;
}

/** +1 for White, -1 for Black. Piece offsets are written from the piece's own perspective. */
export function forward(side: Side): number {
    return side === Side.White ? 1 : -1;
}

/** The C# enum value: White 0, Black 1. Used to index per-side arrays and in the position hash. */
export function sideIndex(side: Side): number {
    return side === Side.White ? 0 : 1;
}

export function isSide(value: unknown): value is Side {
    return value === Side.White || value === Side.Black;
}

/** The C# extension methods under their old names, for code translated from `side.Opponent()`. */
export const SideExtensions = { opponent, forward } as const;
