import { ArgumentError, ArgumentOutOfRangeError } from '../errors';
import { Side } from '../side';
import { Coord } from './coord';
import { CoordMap, CoordSet, type ReadonlyCoordMap, type ReadonlyCoordSet } from './coordCollections';
import type { Perk } from './perk';

/**
 * The board a match is played on: a width x height rectangle minus void tiles (holes). Nothing stands on a void,
 * but any piece whose move is long enough can pass over one. Obstacles (boulders) sit on real tiles: nothing
 * stands on them and stepping/sliding moves stop at them; only leaps (knight-style) pass over them.
 */
export class Stadium {
    static readonly minSize = 6;
    static readonly maxSize = 18;

    readonly width: number;
    readonly height: number;
    readonly voids: ReadonlyCoordSet;

    // shortcut: every obstacle is a boulder (impassable, indestructible); add a type per tile when a second kind exists.
    readonly obstacles: ReadonlyCoordSet;

    /** Perks at match start. Taken perks are tracked by the match, not here. */
    readonly perks: ReadonlyCoordMap<Perk>;

    constructor(width: number, height: number, voids?: Iterable<Coord> | null, obstacles?: Iterable<Coord> | null,
        perks?: Iterable<readonly [Coord, Perk]> | null) {
        if (!Number.isInteger(width) || width < Stadium.minSize || width > Stadium.maxSize)
            throw new ArgumentOutOfRangeError(`width: Must be ${Stadium.minSize}–${Stadium.maxSize}. (Actual value was ${width}.)`);
        if (!Number.isInteger(height) || height < Stadium.minSize || height > Stadium.maxSize)
            throw new ArgumentOutOfRangeError(`height: Must be ${Stadium.minSize}–${Stadium.maxSize}. (Actual value was ${height}.)`);
        this.width = width;
        this.height = height;
        this.voids = new CoordSet(voids);
        for (const v of this.voids)
            if (!this.inBounds(v)) throw new ArgumentError(`Void ${v} is outside the ${width}×${height} stadium.`);
        this.obstacles = new CoordSet(obstacles);
        for (const o of this.obstacles)
            if (!this.contains(o)) throw new ArgumentError(`Obstacle ${o} is not on a stadium tile.`);
        this.perks = new CoordMap<Perk>(perks);
        for (const c of this.perks.keys())
            if (!this.isOpen(c)) throw new ArgumentError(`Perk ${c} is not on an open stadium tile.`);
    }

    contains(c: Coord): boolean {
        return this.inBounds(c) && !this.voids.has(c);
    }

    /** A piece can stand here: a stadium tile with no obstacle. */
    isOpen(c: Coord): boolean {
        return this.contains(c) && !this.obstacles.has(c);
    }

    inBounds(c: Coord): boolean {
        return c.x >= 0 && c.y >= 0 && c.x < this.width && c.y < this.height;
    }

    /** Rows per placement zone: ceil(height / 4), 2 on 6–8, up to 5 on 17–18. */
    get zoneDepth(): number {
        return Math.trunc((this.height + 3) / 4);
    }

    inZone(side: Side, c: Coord): boolean {
        return this.isOpen(c) && (side === Side.White ? c.y < this.zoneDepth : c.y >= this.height - this.zoneDepth);
    }

    /** The side's placement tiles, rank by rank then file by file. */
    zone(side: Side): Coord[] {
        const tiles: Coord[] = [];
        for (let y = 0; y < this.height; y++)
            for (let x = 0; x < this.width; x++) {
                const c = new Coord(x, y);
                if (this.inZone(side, c)) tiles.push(c);
            }
        return tiles;
    }
}
