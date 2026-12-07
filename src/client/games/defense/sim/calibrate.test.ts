// Writes the calibrated HP of every act to calibration.txt (or $CALIBRATE_OUT). Skipped unless CALIBRATE=1:
// it plays a few hundred matches.
import { describe, expect, it } from 'vitest';
import { WORLDS } from '../content/index';
import { calibrate } from './calibrate';

const proc = (globalThis as { process?: { env?: Record<string, string | undefined>; getBuiltinModule?(id: string): unknown } }).process;
const on = proc?.env?.CALIBRATE === '1';

describe.skipIf(!on)('calibrate', () => {
    it('suggests act HP', () => {
        const lines: string[] = [];
        for (const w of WORLDS) w.acts.forEach((a, i) => {
            const hp = calibrate(w, i);
            lines.push(`${a.id}: now ${a.hp}, suggested ${hp}`);
            expect(hp).toBeGreaterThan(0);
        });
        const fs = proc!.getBuiltinModule!('fs') as { writeFileSync(path: string, text: string): void };
        fs.writeFileSync(proc!.env!.CALIBRATE_OUT ?? 'calibration.txt', lines.join('\n') + '\n');
    }, 600_000);
});
