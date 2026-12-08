// The power report for Wobble Defense units: every level's rating against its rarity's budget (sim/power.ts).
//   npm run power -- ajit harry        # these units
//   npm run power                      # every unit
// Runs the report through vitest, which already knows how to load the game's TypeScript.
import { spawnSync } from 'node:child_process';

const units = process.argv.slice(2).join(',');
const r = spawnSync('npx', ['vitest', 'run', '--config', 'vitest.unit.config.ts', '--reporter=dot', 'src/client/games/defense/sim/power.report.test.ts'], {
    stdio: 'inherit', shell: true, env: { ...process.env, WT_POWER: units || '*' },
});
process.exit(r.status ?? 1);
