import { beforeEach, describe, expect, it } from 'vitest';
import {
    DAILY_CENTS, LIFELINE_CENTS, LIFELINE_MS, START_CENTS, WOBUX_KEY, addWobux, balance, bindWobux, dailyReady, fmtW, lifelineReady,
    parseW, parseWallet, spendWobux, takeDaily, takeLifeline, wobuxStore,
} from './wobux';

const saved = new Map<string, string>();
beforeEach(() => {
    saved.clear();
    bindWobux({ load: (k) => saved.get(k) ?? null, save: (k, v) => { saved.set(k, v); } });
});

describe('writing amounts', () => {
    it('formats cents as Wobux', () => {
        expect(fmtW(0)).toBe('W$0.00');
        expect(fmtW(1)).toBe('W$0.01');
        expect(fmtW(123456)).toBe('W$1,234.56');
        expect(fmtW(-300)).toBe('-W$3.00');
        expect(fmtW(250, { sign: true })).toBe('+W$2.50');
        expect(fmtW(100000, { short: true })).toBe('W$1,000');
        expect(fmtW(250_000_000, { short: true })).toBe('W$2.5M');
    });
    it('reads what people type, down to the cent', () => {
        expect(parseW('12')).toBe(1200);
        expect(parseW('12.5')).toBe(1250);
        expect(parseW('0.01')).toBe(1);
        expect(parseW('.5')).toBe(50);
        expect(parseW('W$1,000.25')).toBe(100025);
        expect(parseW('1.999')).toBe(199);   // cut, never rounded up
        expect(parseW('')).toBeNull();
        expect(parseW('abc')).toBeNull();
        expect(parseW('-5')).toBeNull();
        expect(parseW('1e5')).toBeNull();
    });
});

describe('the wallet', () => {
    it('starts a new player with the starting amount and saves it', () => {
        expect(balance()).toBe(START_CENTS);
        expect(JSON.parse(saved.get(WOBUX_KEY)!).c).toBe(START_CENTS);
    });
    it('reads a save, and starts again from a broken one', () => {
        expect(parseWallet('{"c":4321,"d":"2026-01-02","l":5}')).toEqual({ cents: 4321, daily: '2026-01-02', life: 5 });
        expect(parseWallet('nope').cents).toBe(START_CENTS);
        expect(parseWallet('{"c":-50}').cents).toBe(0);
    });
    it('spends only what is there, and never goes below zero', () => {
        expect(spendWobux(START_CENTS + 1)).toBe(false);
        expect(balance()).toBe(START_CENTS);
        expect(spendWobux(1)).toBe(true);
        expect(balance()).toBe(START_CENTS - 1);
        expect(addWobux(-10 * START_CENTS)).toBe(-(START_CENTS - 1));
        expect(balance()).toBe(0);
        expect(spendWobux(0)).toBe(false);
    });
    it('pays the daily bonus once a day', () => {
        expect(dailyReady()).toBe(true);
        expect(takeDaily()).toBe(true);
        expect(balance()).toBe(START_CENTS + DAILY_CENTS);
        expect(takeDaily()).toBe(false);
        expect(JSON.parse(saved.get(WOBUX_KEY)!).d).not.toBe('');
    });
    it('throws a lifeline only to the broke, every so often', () => {
        expect(lifelineReady()).toBe(false);
        addWobux(-balance());
        const t = 10 * LIFELINE_MS;
        expect(takeLifeline(t)).toBe(true);
        expect(balance()).toBe(LIFELINE_CENTS);
        addWobux(-balance());
        expect(takeLifeline(t + 1000)).toBe(false);
        expect(takeLifeline(t + LIFELINE_MS)).toBe(true);
        expect(wobuxStore.getState().flash.d).toBe(LIFELINE_CENTS);
    });
});
