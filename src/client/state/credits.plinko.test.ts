import { describe, expect, it } from 'vitest';
import { addWin, balance, bindCredits, plinkoDrop, unshownWins } from './credits';
import type { CasinoView } from '../../shared/casino/bank';

/** a pretend server: it takes each ball's bet and pays its win at once, as the real one does */
function server(start: number, pays: number[]) {
    let credits = start, i = 0;
    const view = (): CasinoView => ({ wobux: 0, credits, table: null, esc: 0, capLeft: 0 } as CasinoView);
    bindCredits({
        signedIn: () => true,
        wobuxChanged: () => {},
        call: (async (name: string, body: { bet?: number; n?: number }) => {
            if (name === 'cz') return { ok: true, v: view() };
            const drops = [];
            for (let k = 0; k < (body.n ?? 1); k++) {
                const pay = pays[i++ % pays.length]!;
                credits += pay - (body.bet ?? 0);
                drops.push({ path: [], bin: 0, pay });
            }
            return { ok: true, drops, v: view() };
        }) as never,
    });
    return { real: () => credits };
}

describe('Plinko balls dropped while others are still falling', () => {
    it('never show more credits than the server holds, and end on exactly what it holds', async () => {
        const s = server(10_000, [0, 300, 50, 2000, 0]);
        await new Promise((r) => setTimeout(r, 0));   // the first read of the balance
        expect(balance()).toBe(10_000);
        // spam: three batches before any ball lands
        const a = await plinkoDrop('mid', 100, 2);
        const b = await plinkoDrop('mid', 100, 2);
        const c = await plinkoDrop('mid', 100, 1);
        const all = [...a as { pay: number }[], ...b as { pay: number }[], ...c as { pay: number }[]];
        expect(balance()).toBeLessThanOrEqual(s.real());
        // the balls land one by one
        for (const d of all) { addWin(d.pay); expect(balance()).toBeLessThanOrEqual(s.real()); }
        expect(balance()).toBe(s.real());
        expect(unshownWins()).toBe(0);
        // the next bet doesn't snap the balance down
        const before = balance();
        await plinkoDrop('mid', 100, 1);
        expect(balance()).toBe(before - 100);
    });
});
