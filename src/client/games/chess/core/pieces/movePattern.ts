import { Coord } from '../board/coord';

export const Symmetry = {
    /** Offsets used exactly as written. */
    None: 'None',
    /** Offsets plus their left/right mirror. */
    Mirror: 'Mirror',
    /** All 8 rotations/reflections (rook-, bishop-, knight-style). */
    All: 'All',
} as const;
export type Symmetry = (typeof Symmetry)[keyof typeof Symmetry];
export const SYMMETRIES: readonly Symmetry[] = [Symmetry.None, Symmetry.Mirror, Symmetry.All];

export const MoveMode = {
    /** Move to an empty tile or capture an enemy. */
    Any: 'Any',
    /** Empty tiles only. */
    Move: 'Move',
    /** Captures only. */
    Capture: 'Capture',
    /**
     * Shoots: hits the first enemy along each direction (stopped by the first piece of either side, like a
     * slider) and never moves the attacker, even if the shot kills. Never moves to empty tiles.
     */
    Ranged: 'Ranged',
    /**
     * Hooks the first enemy along each direction (walked like Ranged) at least 2 tiles away and drags it to the
     * nearest open tile next to the puller along that line. No damage; the puller never moves. Unit offsets only.
     */
    Pull: 'Pull',
} as const;
export type MoveMode = (typeof MoveMode)[keyof typeof MoveMode];
export const MOVE_MODES: readonly MoveMode[] = [MoveMode.Any, MoveMode.Move, MoveMode.Capture, MoveMode.Ranged, MoveMode.Pull];

/**
 * One movement rule. Each direction is stepped up to `range` times; the path stops at the first occupied tile.
 * Range 1 is a leap (never blocked), e.g. the knight. `damage` is dealt when the pattern attacks an enemy.
 * `phase` walks through at most one piece of either side, then stops like a normal slider (obstacles still stop
 * it immediately).
 */
export class MovePattern {
    static readonly unlimited = 2147483647; // C# int.MaxValue

    private dirs: readonly Coord[] | null = null;

    constructor(
        readonly offsets: readonly Coord[],
        readonly symmetry: Symmetry,
        readonly mode: MoveMode,
        readonly range: number,
        readonly firstMoveOnly: boolean,
        readonly damage: number = 1,
        readonly phase: boolean = false,
    ) {}

    /** Every direction the offsets and symmetry give, duplicates dropped, first occurrence first. */
    directions(): readonly Coord[] {
        if (this.dirs) return this.dirs;
        const seen = new Set<number>();
        const out: Coord[] = [];
        for (const o of this.offsets) {
            const variants = this.symmetry === Symmetry.Mirror ? [o, new Coord(-o.x, o.y)]
                : this.symmetry === Symmetry.All ? [
                    o, new Coord(-o.x, o.y), new Coord(o.x, -o.y), new Coord(-o.x, -o.y),
                    new Coord(o.y, o.x), new Coord(-o.y, o.x), new Coord(o.y, -o.x), new Coord(-o.y, -o.x),
                ]
                : [o];
            for (const d of variants) {
                if (seen.has(d.key)) continue;
                seen.add(d.key);
                out.push(d);
            }
        }
        this.dirs = out;
        return out;
    }
}
