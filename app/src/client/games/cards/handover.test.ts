// The table's public state is versioned by whoever runs it. When the sim leaves, the new one rebuilds the table from
// the newest state it had, which can be behind the version another player already has: its news must still count.
import { describe, expect, it } from 'vitest';
import { takesOver } from './takeover';

describe('public state from a new sim (the sim changed)', () => {
    it('from the same sim: only newer versions count', () => {
        expect(takesOver({ gid: 7, v: 10 }, 'A', { gid: 7, v: 11 }, 'A')).toBe(true);
        expect(takesOver({ gid: 7, v: 10 }, 'A', { gid: 7, v: 10 }, 'A')).toBe(false);
        expect(takesOver({ gid: 7, v: 10 }, 'A', { gid: 7, v: 9 }, 'A')).toBe(false);
    });

    it('from a new sim whose table is behind mine: it counts, and its next news after it', () => {
        // I had A's version 10; B only got 9 before A left, rebuilt from it and sends its own 10, then 11
        expect(takesOver({ gid: 7, v: 10 }, 'A', { gid: 7, v: 10 }, 'B')).toBe(true);
        expect(takesOver({ gid: 7, v: 10 }, 'B', { gid: 7, v: 11 }, 'B')).toBe(true);
        expect(takesOver({ gid: 7, v: 11 }, 'B', { gid: 7, v: 11 }, 'B')).toBe(false);
    });

    it('a new game always counts', () => {
        expect(takesOver({ gid: 7, v: 30 }, 'A', { gid: 8, v: 1 }, 'A')).toBe(true);
    });
});
