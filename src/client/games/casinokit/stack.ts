// Your chips at a table are your credits. When the sim seats you it starts your stack from what you told it in your
// hello (your balance, or a poker buy-in); after that every change the sim makes to your stack (a bet taken, a win
// paid) is made to your credits too, the moment the public state shows it. So bets come out of your wallet when the
// dealer takes them, wins go in when they're paid, and standing up needs no cashing out: it was your wallet all along.
//
//   const bank = new StackSync();
//   onPub: bank.see(mySeat ? mySeat.stack : null, mySeat?.sit ?? 0)
//
// `sit` is a number the sim gives each sitting-down (a new one if you stand and sit again), so a fresh stack is
// never mistaken for a change.

import { addCredits } from '../../state/credits';

export class StackSync {
    private last: number | null = null;
    private sit: number | string | null = null;
    /** the total change made to my credits at this table (for the results line) */
    net = 0;

    /** my stack in the newest public state (null = not seated) */
    see(stack: number | null, sit: number | string): number {
        if (stack === null || !Number.isFinite(stack)) { this.last = null; this.sit = null; return 0; }
        stack = Math.round(stack);
        if (this.last === null || this.sit !== sit) { this.last = stack; this.sit = sit; return 0; }
        const d = stack - this.last;
        this.last = stack;
        if (!d) return 0;
        const made = addCredits(d);
        this.net += made;
        return made;
    }
}
