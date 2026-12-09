// What Wobble Bluff's HUD draws. The match writes it; hud.tsx reads it with useStore. The timer bar and where the
// seat badges float are in `cardsLive`, read in the HUD's own animation frame, so React only re-renders on changes.

import { createStore } from 'zustand/vanilla';
import { noTutView, type TutView, type TutVote } from '../casinokit/tutorial';

/** a piece of a line: plain text, a coloured word, or a rank icon */
/** `i` is a HUD icon from the shared set (src/client/icons/core.ts) shown before the text */
export interface Seg { t?: string; c?: 'sun' | 'berry' | 'leaf' | 'b'; icon?: number; i?: string }

export interface Badge {
    s: number; name: string; n: number;
    /** the Jelly Dial's odds for them next time (k in 6) */
    k: number;
    out: boolean; left: boolean; safe: boolean; turn: boolean; bot: boolean;
}

export interface HandCard { c: number; r: number; sel: boolean; key: number }

export interface Banner { text: string; icon: number; sub: Seg[]; tone: '' | 'berry' | 'leaf' | 'sun'; key: number }

export interface DialPop { who: string; k: number; slot: number; hit: boolean; res: '' | 'hit' | 'ok'; key: number }

export interface ResultRow { place: number; name: string; me: boolean; bot: boolean; win: boolean; left: boolean }

export interface Results {
    title: string; sub: string; win: boolean; rows: ResultRow[];
    main: string; alt: string | null;
    /** seconds until the table closes (null = waits for you) */
    left: number | null;
}

export interface TableLine {
    rank: number; rd: number; pile: number;
    status: Seg[];
    /** the last claim: who said how many */
    last: Seg[] | null;
    timer: boolean;
}

export interface CardsHud {
    open: boolean;
    watching: boolean;
    /** I'm dealt in (seated, playing) */
    seated: boolean;
    table: TableLine | null;
    badges: Badge[];
    hand: HandCard[];
    /** the rank cards are played as */
    rank: number;
    myTurn: boolean;
    canPlay: boolean;
    canCall: boolean;
    selN: number;
    /** instead of my hand: jellied, left, safe for the round */
    note: string;
    banner: Banner | null;
    dial: DialPop | null;
    log: { id: number; segs: Seg[] }[];
    results: Results | null;
    /** plays sent so far */
    played: number;
    /** the cards I just played, squashing and flying off to the pile */
    flying: { cards: number[]; key: number } | null;
    /** taking over the table after the sim left */
    wait: boolean;
    /** the host's tutorial: the vote, the step showing */
    tut: TutView;
}

export interface TagPos { x: number; y: number; show: boolean }
export interface CardsLive { timer: number; low: boolean; tags: TagPos[] }

export interface CardsActions {
    toggle(c: number): void;
    play(): void;
    call(): void;
    stand(): void;
    main(): void;
    alt(): void;
    /** a vote on the host's tutorial */
    tut(v: TutVote): void;
}

const none = (): CardsHud => ({
    open: false, watching: false, seated: false, table: null, badges: [], hand: [], rank: 0, myTurn: false, canPlay: false, canCall: false, selN: 0,
    note: '', banner: null, dial: null, log: [], results: null, played: 0, flying: null, wait: false, tut: noTutView(),
});

export const cardsStore = createStore<CardsHud>(none);
export const cardsLive: CardsLive = { timer: 0, low: false, tags: [0, 1, 2, 3].map(() => ({ x: 0, y: 0, show: false })) };
export const cardsActions: CardsActions = { toggle() {}, play() {}, call() {}, stand() {}, main() {}, alt() {}, tut() {} };
/** the table's clock (ms) as this screen guesses it, for the tutorial's bar */
export const cardsClock = { now: (): number => 0 };

export function resetCardsHud(): void {
    cardsStore.setState(none(), true);
    for (const t of cardsLive.tags) t.show = false;
    cardsLive.timer = 0;
    cardsClock.now = () => 0;
}
