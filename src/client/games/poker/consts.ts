// Wobble Hold'em's numbers that the dealer needs too (geo.ts re-exports them; host.ts runs on the server, so no town here).

export const N_SEATS = 6;
/** the big blinds a host can pick (cents); the small blind is half */
export const BLINDS = [2, 10, 50, 200, 1000, 5000] as const;
/** seconds to act */
export const TURN_SECS = 25;
