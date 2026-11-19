// The seats in a car and who gets them. Seat 0 is the driver, 1 the front passenger, 2 and 3 the back seats
// (the old game's numbers). Everyone online works out who sits where from the same claims (what each player's
// newest movement says), so two people grabbing the same car or seat at once end up the same way everywhere:
// the smaller player id wins.

/** passenger seats in a car (seat 1..3) */
export const PASSENGER_SEATS = 3;

/** seat i in the car's own frame: x to the right of the car, z forward, and the seat height above the car */
export function seatLocal(i: number): { lx: number; fz: number } {
    return { lx: i % 2 ? -1.3 : 1.3, fz: i < 2 ? -0.8 : -3.4 };
}
export const SEAT_Y = 3.2;
/** a character sitting in a seat stands this far below the seat point (the old -1.6) */
export const SIT_DROP = 1.6;

/** where seat i of a car at (x, y, z) facing yaw is, written to out */
export function seatWorld(x: number, y: number, z: number, yaw: number, i: number, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
    const { lx, fz } = seatLocal(i), c = Math.cos(yaw), s = Math.sin(yaw);
    out.x = x + c * lx + s * fz; out.y = y + SEAT_Y; out.z = z - s * lx + c * fz;
    return out;
}

/** where someone in seat i steps out, in the car's frame (the driver on the driver's side) */
export function exitLocal(i: number): { sx: number; fz: number } {
    if (i === 0) return { sx: 5, fz: 0 };
    const k = i - 1;
    return { sx: (k + 1) % 2 ? -5 : 5, fz: k ? -3.4 : -0.8 };
}

/** a car point in its own frame (sideways sx, forward fz) in the world */
export function carToWorld(x: number, z: number, yaw: number, sx: number, fz: number, out: { x: number; z: number }): { x: number; z: number } {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    out.x = x + c * sx + s * fz; out.z = z - s * sx + c * fz;
    return out;
}

/** the winner when several players claim the driver's seat: the smallest id (null when nobody claims it) */
export function pickDriver(ids: readonly string[], n = ids.length): string | null {
    let best: string | null = null;
    for (let i = 0; i < n; i++) { const id = ids[i]!; if (best === null || id < best) best = id; }
    return best;
}

export interface SeatClaim { id: string; seat: number }
const byId = (a: SeatClaim, b: SeatClaim) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Who sits where among the passengers. Claims are handled smallest id first: each gets the seat it asked for
 * if that's still free, else the first free seat, else none (0). Writes the seat (1..3, or 0) for each claim
 * into `out` by id, and returns it. The same claims give the same answer on every computer.
 */
export function assignSeats(claims: readonly SeatClaim[], n: number, out: Map<string, number>, order: SeatClaim[] = []): Map<string, number> {
    out.clear();
    order.length = 0;
    for (let i = 0; i < n; i++) order.push(claims[i]!);
    order.sort(byId);
    let taken = 0;   // bit i = seat i taken
    for (const c of order) {
        if (out.has(c.id)) continue;
        let s = c.seat >= 1 && c.seat <= PASSENGER_SEATS && !(taken & (1 << c.seat)) ? c.seat : 0;
        if (!s) for (let k = 1; k <= PASSENGER_SEATS; k++) if (!(taken & (1 << k))) { s = k; break; }
        if (s) taken |= 1 << s;
        out.set(c.id, s);
    }
    return out;
}

/** the first free passenger seat (1..3) given the seats already taken, or 0 when the car is full */
export function freeSeat(taken: Iterable<number>, want = 0): number {
    let bits = 0;
    for (const s of taken) bits |= 1 << s;
    if (want >= 1 && want <= PASSENGER_SEATS && !(bits & (1 << want))) return want;
    for (let k = 1; k <= PASSENGER_SEATS; k++) if (!(bits & (1 << k))) return k;
    return 0;
}
