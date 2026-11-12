import { describe, expect, it } from 'vitest';
import { assignSeats, carToWorld, exitLocal, freeSeat, pickDriver, seatWorld, type SeatClaim } from './seats';

describe('car seats', () => {
    it('puts the driver front right, passengers front left and in the back (the old seat numbers)', () => {
        const o = { x: 0, y: 0, z: 0 };
        seatWorld(10, 0, 20, 0, 0, o);
        expect([o.x, o.y, o.z]).toEqual([11.3, 3.2, 19.2]);
        seatWorld(10, 0, 20, 0, 1, o);
        expect(o.x).toBeCloseTo(8.7); expect(o.z).toBeCloseTo(19.2);
        seatWorld(10, 0, 20, 0, 2, o);
        expect(o.x).toBeCloseTo(11.3); expect(o.z).toBeCloseTo(16.6);
        seatWorld(10, 0, 20, 0, 3, o);
        expect(o.x).toBeCloseTo(8.7); expect(o.z).toBeCloseTo(16.6);
        // turned half round, the driver's side is the other way
        seatWorld(0, 0, 0, Math.PI, 0, o);
        expect(o.x).toBeCloseTo(-1.3); expect(o.z).toBeCloseTo(0.8);
    });

    it('steps people out by their own door', () => {
        const o = { x: 0, z: 0 };
        expect(exitLocal(0)).toEqual({ sx: 5, fz: 0 });
        expect(exitLocal(1)).toEqual({ sx: -5, fz: -0.8 });
        expect(exitLocal(2)).toEqual({ sx: 5, fz: -3.4 });
        expect(exitLocal(3)).toEqual({ sx: -5, fz: -3.4 });
        carToWorld(0, 0, Math.PI / 2, 5, 0, o);
        expect(o.x).toBeCloseTo(0); expect(o.z).toBeCloseTo(-5);
    });

    it('gives the driver\'s seat to the smallest id when two grab it at once', () => {
        expect(pickDriver([])).toBeNull();
        expect(pickDriver(['b2c3d4e5'])).toBe('b2c3d4e5');
        // the same answer whatever order the claims arrive in
        expect(pickDriver(['b2c3d4e5', '0a1b2c3d'])).toBe('0a1b2c3d');
        expect(pickDriver(['0a1b2c3d', 'b2c3d4e5'])).toBe('0a1b2c3d');
        // only the first n count (the arrays are reused)
        expect(pickDriver(['ffffffff', '00000000'], 1)).toBe('ffffffff');
    });

    it('seats passengers the same way on every computer', () => {
        const out = new Map<string, number>();
        const claims: SeatClaim[] = [{ id: 'cc', seat: 1 }, { id: 'aa', seat: 1 }, { id: 'bb', seat: 3 }];
        assignSeats(claims, 3, out);
        expect([...out.entries()].sort()).toEqual([['aa', 1], ['bb', 3], ['cc', 2]]);
        const again = new Map<string, number>();
        assignSeats([...claims].reverse(), 3, again);
        expect([...again.entries()].sort()).toEqual([...out.entries()].sort());
        // a fourth passenger doesn't fit
        assignSeats([...claims, { id: 'dd', seat: 2 }], 4, out);
        expect(out.get('dd')).toBe(0);
        // nonsense seat numbers get the first free seat
        assignSeats([{ id: 'x', seat: 9 }], 1, out);
        expect(out.get('x')).toBe(1);
    });

    it('finds a free seat', () => {
        expect(freeSeat([])).toBe(1);
        expect(freeSeat([1, 2])).toBe(3);
        expect(freeSeat([1, 2, 3])).toBe(0);
        expect(freeSeat([0, 0])).toBe(1);
        expect(freeSeat([1], 3)).toBe(3);
    });
});
