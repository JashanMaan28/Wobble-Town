import { describe, expect, it } from 'vitest';
import { fmtC, parseC } from './credits';
import { tablePayback } from '../../shared/casino/bank';

describe('writing amounts', () => {
    it('formats cents as credits', () => {
        expect(fmtC(0)).toBe('CR 0.00');
        expect(fmtC(1)).toBe('CR 0.01');
        expect(fmtC(123456)).toBe('CR 1,234.56');
        expect(fmtC(-300)).toBe('-CR 3.00');
        expect(fmtC(250, { sign: true })).toBe('+CR 2.50');
        expect(fmtC(100000, { short: true })).toBe('CR 1,000');
        expect(fmtC(250_000_000, { short: true })).toBe('CR 2.5M');
    });
    it('reads what people type, down to the cent', () => {
        expect(parseC('12')).toBe(1200);
        expect(parseC('12.5')).toBe(1250);
        expect(parseC('0.01')).toBe(1);
        expect(parseC('.5')).toBe(50);
        expect(parseC('CR 1,000.25')).toBe(100025);
        expect(parseC('1.999')).toBe(199);   // cut, never rounded up
        expect(parseC('')).toBeNull();
        expect(parseC('abc')).toBeNull();
        expect(parseC('-5')).toBeNull();
    });
});

describe('a table pays back', () => {
    it('what you stand up with, never below 0 nor above the escrow plus the day\'s cap', () => {
        expect(tablePayback(500, 1000, 0)).toBe(500);
        expect(tablePayback(-5, 1000, 0)).toBe(0);
        expect(tablePayback(5000, 1000, 2000)).toBe(3000);
        expect(tablePayback(Number.NaN, 1000, 2000)).toBe(0);
    });
});
