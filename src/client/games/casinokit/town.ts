// Pressing E on a casino chair. If the table is open online and a game is on, you just sit down (drop in: no lobby);
// otherwise the table's lobby opens (play alone with the dealer, or open the table for everyone). Small and free of
// three.js: def.ts (main bundle) uses it.

import type { TownScene } from '../../town/town';
import type { GameId } from '../../../shared/games';
import { isTableGame } from '../../../shared/casino/bank';
import { casinoGate } from '../../state/casino';
import { gameStore } from '../../state/game';
import { toast } from '../../state/hud';
import { WANT } from './table';

export function sitOrOpen(town: TownScene, g: GameId, seat: number, open: () => void): void {
    if (gameStore.getState().phase !== 'town') return;
    if (isTableGame(g) && !casinoGate()) return;
    WANT[g] = seat;
    const net = town.remotes.attached;
    const live = net && net.status === 'on' ? net.rooms.list.find((r) => r.g === g && r.state === 'playing' && r.members.length) : null;
    if (net && live) {
        if (net.rooms.current && net.rooms.current.g !== g) net.rooms.leave();
        net.rooms.join(g, live.id, {});
        toast('Sitting down…', 1200);
        return;
    }
    open();
}

/** a felt cloth with the casino's name printed round it, as a canvas (the table builder makes a texture of it) */
export function feltCanvas(o: { w?: number; h?: number; col?: string; dark?: string; text?: string; oval?: boolean } = {}): HTMLCanvasElement {
    const W = o.w ?? 1024, H = o.h ?? 512, c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, Math.max(W, H) * 0.6);
    gr.addColorStop(0, o.col ?? '#1c9a68'); gr.addColorStop(1, o.dark ?? '#0b5a3c');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    // a fine weave
    g.globalAlpha = 0.06; g.fillStyle = '#000';
    for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);
    g.globalAlpha = 1;
    if (o.text) {
        g.fillStyle = 'rgba(255, 226, 120, 0.5)'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = `${Math.round(H * 0.09)}px "Lilita One", "Segoe UI", Arial, sans-serif`;
        g.fillText(o.text, W / 2, H * 0.5);
    }
    return c;
}
