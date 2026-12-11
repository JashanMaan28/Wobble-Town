// A solo Wobble Soccer match wearing one skin, in the real app: a screenshot at kick-off, just after a full-charge
// jump, mid-air and on landing (g1..g4.png), and any page errors. Needs the dev server running:
//   WT_STATE=.wrangler/e2e-5299 WT_E2E=1 npx vite --port 5299 --strictPort &
//   node .claude/skills/soccer-premium-skin/ingame.mjs <skin id> <out folder> [port]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const req = createRequire(join(root, 'package.json'));
const [skin, out, port = '5299'] = process.argv.slice(2);
if (!skin || !out) { console.error('usage: ingame.mjs <skin id> <out folder> [port]'); process.exit(1); }
mkdirSync(out, { recursive: true });
let pw; try { pw = req('playwright'); } catch { pw = req('@playwright/test'); }
const b = await pw.chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
// the dev server's hot reload mustn't reload the page mid-match
await p.routeWebSocket((u) => u.pathname === '/' && u.searchParams.has('token'), () => {});
await p.goto(`http://localhost:${port}/?autoplay`);
await p.waitForFunction(() => window.__wt?.net.status === 'on' && window.__wt.engine.frames > 5, null, { timeout: 90000 });
await p.evaluate((s) => window.__wt.games.playSolo('soccer', { mode: 'classic', size: 1 }, { skin: s, hat: 'none', boots: 'none', acc: 'none' }), skin);
await p.waitForFunction(() => window.__soccer?.game?.s?.phase === 'playing', null, { timeout: 30000 });
await p.evaluate(() => { const g = window.__soccer.game; g.s.players.forEach((q, i) => { if (q.isBot) g.s.brains[i] = null; }); });
await p.waitForTimeout(500); await p.screenshot({ path: join(out, 'g1.png') });
await p.keyboard.down('KeyW'); await p.waitForTimeout(1100); await p.keyboard.up('KeyW');
await p.waitForTimeout(120); await p.screenshot({ path: join(out, 'g2.png') });
await p.waitForTimeout(350); await p.screenshot({ path: join(out, 'g3.png') });
await p.waitForFunction(() => { const g = window.__soccer.game, a = g.s.players[g.me]; return a.y + a.radius >= 478; }, null, { timeout: 5000 });
await p.waitForTimeout(60); await p.screenshot({ path: join(out, 'g4.png') });
console.log('page errors:', errs.length ? errs.join('\n') : 'none');
await b.close();
