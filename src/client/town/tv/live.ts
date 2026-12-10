// CH 4: Live: Players, the board of every match people are playing in Wobble Town right now: the game, who's in
// it, how long it's been on and how many are watching (from the room list the server already sends everyone).
// Up close, the bar under the screen has a Watch button for each, and the one picked here is lit.

import * as THREE from 'three';
import { GAMES } from '../../../shared/games';
import { OW, type ChannelEnv, type Kit, type TvChannel } from './channel';
import { LIVE_ICON, liveMatches, matchAge, type LiveMatch } from './board';
import { icon, measure, panel, text } from './paint';
import eyeIcon from '@phosphor-icons/core/fill/eye-fill.svg?raw';
import timerIcon from '@phosphor-icons/core/fill/timer-fill.svg?raw';

export function make(env: ChannelEnv): TvChannel { return new LiveChannel(env); }

class LiveChannel implements TvChannel {
    readonly texture: THREE.CanvasTexture;
    private L: LiveMatch[] = [];

    constructor(private env: ChannelEnv) {
        // a dark studio backdrop, drawn once
        const cv = document.createElement('canvas'); cv.width = 256; cv.height = 144;
        const g = cv.getContext('2d')!, gr = g.createLinearGradient(0, 0, 0, 144);
        gr.addColorStop(0, '#16224a'); gr.addColorStop(1, '#0a1424');
        g.fillStyle = gr; g.fillRect(0, 0, 256, 144);
        g.fillStyle = 'rgba(87, 219, 107, 0.08)';
        for (let x = -144; x < 256; x += 24) { g.beginPath(); g.moveTo(x, 144); g.lineTo(x + 144, 0); g.lineTo(x + 156, 0); g.lineTo(x + 12, 144); g.fill(); }
        this.texture = new THREE.CanvasTexture(cv);
        this.texture.colorSpace = THREE.SRGBColorSpace;
    }

    step(): void { /* nothing moves: the board is the graphics */ }
    draw(): void { /* drawn once */ }
    resize(): void { /* fixed */ }

    overlay(g: CanvasRenderingContext2D, k: Kit): void {
        const net = this.env.tv.town.remotes.attached, on = net?.status === 'on', W = OW;
        const L = on ? liveMatches(net!.rooms.list, net!.id, this.L) : (this.L.length = 0, this.L);
        const zoomed = this.env.view.zoomed;
        text(g, k, 'LIVE IN WOBBLE TOWN', 40, 124, 44, k.leaf);
        text(g, k, !on ? 'Not connected to the multiplayer server'
            : L.length ? `${L.length} match${L.length === 1 ? '' : 'es'} on · ${zoomed ? 'pick one below to watch' : 'press E at the TV to watch one'}`
                : "No matches on right now · start one and you're on TV!", 42, 166, 21, k.white, 'left', 600, true);
        const sel = zoomed ? Math.max(0, Math.min(this.env.view.sel, L.length - 1)) : -1;
        const now = net ? net.serverNow() : Date.now();
        for (let n = 0; n < Math.min(6, L.length); n++) {
            const r = L[n]!, y = 190 + n * 62, picked = n === sel;
            panel(g, k, 36, y, W - 72, 52, picked ? k.leaf : k.plate, 16, 4);
            // the game's sticker in a glossy round badge
            panel(g, k, 46, y + 5, 42, 42, picked ? k.white : k.sky, 21, 3);
            icon(g, k, LIVE_ICON[r.g]!, 67, y + 26, 30, picked ? k.leaf : k.white);
            text(g, k, GAMES[r.g].name.toUpperCase(), 102, y + 17, 21, k.white);
            let who = r.members.slice(0, 4).map((id) => net!.nameOf(id)).join(', ') + (r.members.length > 4 ? ` +${r.members.length - 4}` : '');
            if (who.length > 58) who = who.slice(0, 56) + '…';
            text(g, k, who, 102, y + 39, 16, picked ? k.ink : k.onPlate2, 'left', 600, false);
            const aw = measure(g, k, matchAge(now, r.at), 22);
            text(g, k, matchAge(now, r.at), W - 56, y + 18, 22, k.sun, 'right');
            icon(g, k, timerIcon, W - 72 - aw, y + 17, 20, k.sun);
            const tail = `${r.mine ? "you're playing · " : ''}${r.members.length} playing${r.watchers ? ` ·      ${r.watchers}` : ''}`;
            text(g, k, tail, W - 56, y + 39, 15, picked ? k.ink : k.onPlate2, 'right', 600, false);
            if (r.watchers) icon(g, k, eyeIcon, W - 56 - measure(g, k, String(r.watchers), 15, 600) - 13, y + 39, 18, k.sky);
        }
        if (L.length > 6) text(g, k, `+${L.length - 6} more`, 42, 190 + 6 * 62 + 14, 18, k.white, 'left', 600, true);
    }

    dispose(): void { this.texture.dispose(); }
}
