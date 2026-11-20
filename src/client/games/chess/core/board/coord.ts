/**
 * Tile position. X = file (left to right from White's view), Y = rank (White's back rank is 0). Immutable; compare
 * with `equals`, and use `key` (or CoordSet / CoordMap) where C# used a Coord as a dictionary key.
 */
export class Coord {
    constructor(readonly x: number, readonly y: number) {}

    /** A number unique to this tile, for maps and sets. */
    get key(): number {
        return coordKey(this.x, this.y);
    }

    static fromKey(key: number): Coord {
        const x = Math.round(key / KEY_SPAN);
        return new Coord(x, key - x * KEY_SPAN);
    }

    plus(other: Coord): Coord {
        return new Coord(this.x + other.x, this.y + other.y);
    }

    times(k: number): Coord {
        return new Coord(this.x * k, this.y * k);
    }

    equals(other: Coord | null | undefined): boolean {
        return other != null && other.x === this.x && other.y === this.y;
    }

    toString(): string {
        return `(${this.x},${this.y})`;
    }

    toJSON(): [number, number] {
        return [this.x, this.y];
    }
}

const KEY_SPAN = 65536;

/** The key of tile (x, y) without making a Coord. Unique while |y| < 32768. */
export function coordKey(x: number, y: number): number {
    return x * KEY_SPAN + y;
}
