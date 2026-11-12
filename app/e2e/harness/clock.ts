// A browser whose page clock is far from everyone else's. Real players open the game at different times, so the
// clocks their states carry (performance.now() on their own page) can differ by minutes; on one test machine they
// differ by a second or two, which hides bugs where one entity's states start coming from someone else (the sim
// leaving and another player taking over the bots). `clockShift` moves this page's clock on before any page script
// runs: performance.now() and the timestamps requestAnimationFrame hands its callbacks (the engine's frame loop mixes
// the two, so both must move together).
import type { Browser, BrowserContextOptions, Page } from '@playwright/test';

export type PageOpts = BrowserContextOptions & { clockShift?: number };

/** a new page in its own context; `clockShift` (ms) moves its clock forward */
export async function newPage(browser: Browser, opts: PageOpts = {}): Promise<Page> {
    const { clockShift = 0, ...ctxOpts } = opts;
    const ctx = await browser.newContext(ctxOpts);
    if (clockShift) {
        await ctx.addInitScript((ms: number) => {
            const now = performance.now.bind(performance);
            Object.defineProperty(performance, 'now', { configurable: true, writable: true, value: () => now() + ms });
            const raf = window.requestAnimationFrame.bind(window);
            window.requestAnimationFrame = (cb: FrameRequestCallback) => raf((t) => cb(t + ms));
            (window as unknown as { __clockShift: number }).__clockShift = ms;
        }, clockShift);
    }
    return ctx.newPage();
}

/** ten minutes: far more than any test runs, so states on the old clock can never catch up with the new one */
export const TEN_MINUTES = 10 * 60_000;
