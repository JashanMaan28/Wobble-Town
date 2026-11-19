// CH 1: Wobbly Soccer, the real game playing itself (CPU vs CPU), drawn onto a 2D canvas that is the screen's
// texture. The match comes from the soccer chunk (createDemo), which is fetched the first time this channel is on.
// As on the old TV, each match is 1 v 1 or (sometimes) 2 v 2, against normal or hard bots, first to 5.

import * as THREE from 'three';
import { FixedStep } from '../../engine/loop';
import type { SoccerDemo } from '../../games/soccer';
import type { ChannelEnv, Kit, TvChannel } from './channel';
import { OH, OW } from './channel';
import { icon, panel, text } from './paint';
import ballIcon from '@phosphor-icons/core/fill/soccer-ball-fill.svg?raw';

type Make = typeof import('../../games/soccer').createDemo;

export async function make(env: ChannelEnv): Promise<TvChannel> {
    const { createDemo } = await import('../../games/soccer');
    return new SoccerChannel(env, createDemo);
}

class SoccerChannel implements TvChannel {
    readonly texture: THREE.CanvasTexture;
    private cv = document.createElement('canvas');
    private g: CanvasRenderingContext2D;
    private demo: SoccerDemo;
    private fixed = new FixedStep();
    private done = 0;
    /** the players' CPU tags show as the game shows them (the countdown, 2 v 2), as on the old TV */
    private view = { w: 0, h: 0, dpr: 1, bg: '#0b0f14', showLabels: undefined };

    constructor(private env: ChannelEnv, private create: Make) {
        this.cv.width = env.w; this.cv.height = env.h;
        this.g = this.cv.getContext('2d')!;
        this.texture = new THREE.CanvasTexture(this.cv);
        this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.generateMipmaps = false; this.texture.minFilter = THREE.LinearFilter;
        this.demo = this.fresh();
    }

    private fresh(): SoccerDemo {
        return this.create({
            size: Math.random() < 0.4 ? 2 : 1, diff: Math.random() < 0.5 ? 'hard' : 'normal', mode: 'classic', field: 'standard',
            seed: (Math.random() * 1e9) | 0, pause: 7 * 60,
        });
    }

    step(dt: number): void {
        const n = this.fixed.advance(dt);
        for (let i = 0; i < n; i++) this.demo.step();
        this.env.tv.stats.steps += n;
        // a match finished and the next one began: a new line-up
        if (this.demo.matches > this.done && this.demo.state.phase !== 'over') { this.done = 0; this.demo = this.fresh(); }
    }

    draw(): void {
        const v = this.view;
        v.w = this.cv.width; v.h = this.cv.height;
        this.demo.draw(this.g, v);
        this.texture.needsUpdate = true;
    }

    resize(w: number, h: number): void {
        if (this.cv.width === w && this.cv.height === h) return;
        this.cv.width = w; this.cv.height = h;
        this.texture.dispose();
    }

    /** the score bug */
    overlay(g: CanvasRenderingContext2D, k: Kit): void {
        const s = this.demo.state, two = this.demo.cfg.size === 2, W = OW, H = OH;
        // the blue-versus-red score pill with the line-up in a white pill in the middle, as in the HUD reference
        const y = H - 92, h = 64, cx = W / 2;
        panel(g, k, cx - 230, y, 230, h, k.blue, h / 2, 4);
        panel(g, k, cx, y, 230, h, k.red, h / 2, 4);
        text(g, k, 'BLUE', cx - 200, y + h / 2 + 1, 24, k.white);
        text(g, k, String(s.score[0]), cx - 92, y + h / 2 + 1, 44, k.white, 'center');
        text(g, k, 'RED', cx + 200, y + h / 2 + 1, 24, k.white, 'right');
        text(g, k, String(s.score[1]), cx + 92, y + h / 2 + 1, 44, k.white, 'center');
        panel(g, k, cx - 60, y + 6, 120, h - 12, k.paper, (h - 12) / 2, 4);
        icon(g, k, ballIcon, cx - 30, y + h / 2, 30);
        text(g, k, two ? '2v2' : '1v1', cx + 18, y + h / 2 + 1, 24, k.ink, 'center', 700, false);
    }

    dispose(): void { this.texture.dispose(); this.cv.width = this.cv.height = 0; }
}
