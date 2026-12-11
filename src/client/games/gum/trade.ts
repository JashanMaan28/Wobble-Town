// Trading pets between two players, as messages between them (no server: each side keeps its own pets). Pure logic,
// so trade.test.ts can play both sides through every order the messages can arrive in.
//
// The one who asked leads. When both have said ready to the same table (each side's pets, the asker's first, as a
// signature), the leader sends `go`; the other side checks it's still the table it agreed to, hands over and takes,
// and answers `done`; only then does the leader hand over and take. If the table changed on the way, the answer is
// `abort` and both are simply not ready any more. Nothing is decided by comparing player ids, so it works however the
// ids are spelled; the only tie-break is two players asking each other at the same moment, and then both sides pick
// the same leader.

export type PetCode = string;
export interface TradeIO {
    send(peer: string, m: TradeMsg): void;
    /** a pet of mine as it travels (null if I don't have it) */
    codeOf(id: number): PetCode | null;
    /** is a pet's code one that exists? */
    valid(code: PetCode): boolean;
    /** room in my storage to give `give` and get `get`? */
    room(give: number, get: number): boolean;
    /** hand over these and take those */
    exec(give: number[], get: PetCode[]): void;
    say(text: string, bad?: boolean): void;
    nameOf(peer: string): string;
}

export type TradeMsg =
    | { t: 'req' } | { t: 'yes' } | { t: 'no' } | { t: 'end' }
    | { t: 'off'; o: PetCode[] }
    | { t: 'rdy'; on: boolean; sig: string }
    | { t: 'go'; sig: string } | { t: 'done'; sig: string } | { t: 'abort' };

export interface TradeState {
    peer: string;
    /** did I ask (and so lead)? */
    lead: boolean;
    phase: 'out' | 'in' | 'open' | 'commit';
    mine: number[]; mineCodes: PetCode[]; theirs: PetCode[];
    ready: boolean; theirReady: boolean; theirSig: string;
    /** when it last moved on (for the timeouts) */
    at: number;
}

export const MAX_OFFER = 8;
/** an ask nobody answers, or a `go` nobody confirms, gives up after this long (s) */
export const ASK_WAIT = 30;
export const COMMIT_WAIT = 10;
/** one ask per player this often (s): more pop no window and get at most one `no` back */
export const ASK_GAP = 3;

export class Trader {
    state: TradeState | null = null;
    /** per player: when their last ask counted, and whether a cooldown `no` already went back */
    private asks = new Map<string, { at: number; noed: boolean }>();
    constructor(private me: string, private io: TradeIO) {}

    /** may this ask from `from` count? (an ask spam can't keep popping windows or make me send a reply each time) */
    private askOk(from: string, now: number): boolean {
        const a = this.asks.get(from);
        if (a && now - a.at < ASK_GAP) {
            if (!a.noed) { a.noed = true; this.io.send(from, { t: 'no' }); }
            return false;
        }
        if (!a && this.asks.size >= 64) this.asks.clear();
        this.asks.set(from, { at: now, noed: false });
        return true;
    }

    /** both sides' pets as both must see them: the leader's first */
    sig(): string {
        const T = this.state; if (!T) return '';
        const mine = T.mineCodes.join(','), theirs = T.theirs.join(',');
        return T.lead ? mine + '|' + theirs : theirs + '|' + mine;
    }

    private open(peer: string, lead: boolean, phase: TradeState['phase'], now: number): TradeState {
        return this.state = { peer, lead, phase, mine: [], mineCodes: [], theirs: [], ready: false, theirReady: false, theirSig: '', at: now };
    }

    ask(peer: string, now: number): boolean {
        if (this.state) { this.io.say('Finish your other trade first', true); return false; }
        this.open(peer, true, 'out', now);
        this.io.send(peer, { t: 'req' });
        return true;
    }

    answer(yes: boolean, now: number): void {
        const T = this.state;
        if (!T || T.phase !== 'in') return;
        if (!yes) { this.io.send(T.peer, { t: 'no' }); this.state = null; return; }
        T.phase = 'open'; T.at = now;
        this.io.send(T.peer, { t: 'yes' });
    }

    /** put a pet on the table, or take it back */
    toggle(id: number): void {
        const T = this.state;
        if (!T || T.phase !== 'open') return;
        const i = T.mine.indexOf(id);
        if (i >= 0) T.mine.splice(i, 1);
        else if (T.mine.length >= MAX_OFFER) { this.io.say(`Up to ${MAX_OFFER} pets a trade`, true); return; }
        else if (this.io.codeOf(id) === null) return;
        else T.mine.push(id);
        T.mineCodes = T.mine.map((q) => this.io.codeOf(q)!);
        T.ready = T.theirReady = false; T.theirSig = '';
        this.io.send(T.peer, { t: 'off', o: T.mineCodes });
    }

    setReady(on: boolean, now: number): void {
        const T = this.state;
        if (!T || T.phase !== 'open') return;
        if (on && !T.mine.length && !T.theirs.length) { this.io.say('Put a pet on the table first', true); return; }
        if (on && !this.io.room(T.mine.length, T.theirs.length)) { this.io.say('Not enough room in your pet storage for this trade', true); return; }
        T.ready = on; T.at = now;
        this.io.send(T.peer, { t: 'rdy', on, sig: this.sig() });
        this.tryGo(now);
    }

    /** I lead: if we're both ready to the same table, ask them to do it */
    private tryGo(now: number): void {
        const T = this.state;
        if (!T || !T.lead || T.phase !== 'open' || !T.ready || !T.theirReady) return;
        const sig = this.sig();
        if (T.theirSig !== sig) return;
        T.phase = 'commit'; T.at = now;
        this.io.send(T.peer, { t: 'go', sig });
    }

    cancel(): boolean {
        const T = this.state;
        if (!T) return false;
        if (T.phase === 'commit') { this.io.say('Finishing the trade…'); return false; }
        this.io.send(T.peer, { t: T.phase === 'in' ? 'no' : 'end' });
        this.state = null;
        return true;
    }

    /** the other one went away */
    left(peer: string): boolean {
        if (this.state?.peer !== peer) return false;
        this.state = null;
        return true;
    }

    /** give up on what's been waiting too long; true if something changed */
    tick(now: number): boolean {
        const T = this.state;
        if (!T) return false;
        if ((T.phase === 'out' && now - T.at > ASK_WAIT) || (T.phase === 'commit' && now - T.at > COMMIT_WAIT)) {
            this.io.send(T.peer, { t: 'end' });
            this.io.say(T.phase === 'out' ? `${this.io.nameOf(T.peer)} didn't answer` : 'The trade timed out', true);
            this.state = null;
            return true;
        }
        return false;
    }

    /** a message from `from`; true if anything changed */
    receive(from: string, m: TradeMsg, now: number): boolean {
        const T = this.state, mine = T?.peer === from ? T : null;
        switch (m.t) {
            case 'req':
                // we asked each other at once: both take it as a yes, and the same one of us leads on both sides
                if (mine?.phase === 'out') { mine.phase = 'open'; mine.lead = this.me < from; mine.at = now; return true; }
                if (!this.askOk(from, now)) return false;
                if (T) { this.io.send(from, { t: 'no' }); return false; }
                this.open(from, false, 'in', now);
                return true;
            case 'yes':
                if (mine?.phase !== 'out') return false;
                mine.phase = 'open'; mine.at = now;
                return true;
            case 'no':
                if (mine?.phase !== 'out') return false;
                this.state = null;
                this.io.say(`${this.io.nameOf(from)} can't trade right now`);
                return true;
            case 'off': {
                if (!mine || (mine.phase !== 'open' && mine.phase !== 'commit') || !Array.isArray(m.o)) return false;
                mine.theirs = m.o.slice(0, MAX_OFFER).filter((c) => typeof c === 'string' && this.io.valid(c));
                mine.ready = mine.theirReady = false; mine.theirSig = '';
                return true;
            }
            case 'rdy':
                if (mine?.phase !== 'open') return false;
                mine.theirReady = m.on === true; mine.theirSig = typeof m.sig === 'string' ? m.sig : '';
                this.tryGo(now);
                return true;
            case 'go': {
                // I follow: their word is final if it's the table I'm ready to
                if (!mine || mine.lead || mine.phase !== 'open') return false;
                const sig = this.sig();
                if (!mine.ready || m.sig !== sig || !this.io.room(mine.mine.length, mine.theirs.length)) {
                    mine.ready = mine.theirReady = false;
                    this.io.send(from, { t: 'abort' });
                    return true;
                }
                this.io.send(from, { t: 'done', sig });
                this.state = null;
                this.io.exec(mine.mine, mine.theirs);
                return true;
            }
            case 'done':
                if (!mine?.lead || mine.phase !== 'commit' || m.sig !== this.sig()) return false;
                this.state = null;
                this.io.exec(mine.mine, mine.theirs);
                return true;
            case 'abort':
                if (!mine?.lead || mine.phase !== 'commit') return false;
                mine.phase = 'open'; mine.ready = mine.theirReady = false; mine.theirSig = ''; mine.at = now;
                return true;
            case 'end':
                if (!mine) return false;
                this.state = null;
                this.io.say(`${this.io.nameOf(from)} cancelled the trade`);
                return true;
            default:
                return false;
        }
    }
}

/** a message off the wire, checked */
export function readTradeMsg(d: unknown): TradeMsg | null {
    if (!d || typeof d !== 'object') return null;
    const m = d as Record<string, unknown>, str = (v: unknown): string => typeof v === 'string' ? v.slice(0, 400) : '';
    switch (m.t) {
        case 'req': case 'yes': case 'no': case 'end': case 'abort': return { t: m.t };
        case 'off': return Array.isArray(m.o) ? { t: 'off', o: m.o.slice(0, MAX_OFFER).filter((c): c is string => typeof c === 'string' && c.length <= 24) } : null;
        case 'rdy': return { t: 'rdy', on: m.on === true, sig: str(m.sig) };
        case 'go': case 'done': return { t: m.t, sig: str(m.sig) };
        default: return null;
    }
}
