// What a Wobble TV channel is to the screen: a picture (a texture it keeps up to date), its own simulation, and its
// part of the broadcast graphics. Each channel is its own chunk (./soccer, ./brawl, ./kart, ./live), fetched the
// first time it's shown and freed when it's switched away from or the TV switches off.

import type * as THREE from 'three';
import type { WobbleTv } from './index';

/** the kit's colours and fonts, read once from styles/kit.css (a canvas can't read CSS variables) */
export interface Kit {
    ink: string; ink2: string; white: string; plate: string; plate2: string; onPlate2: string;
    sun: string; sky: string; leaf: string; berry: string; grape: string; tang: string; blue: string; red: string;
    paper: string;
    /** the sentence typeface and the heavy one for names, numbers and banners */
    font: string; fontD: string;
}

export interface ChannelEnv {
    renderer: THREE.WebGLRenderer;
    /** the picture's size, multisampling and redraws a second (they follow the quality tier, and up close) */
    w: number; h: number; samples: number;
    low: boolean;
    tv: WobbleTv;
    /** up close (the live board shows which match is picked) */
    view: { zoomed: boolean; sel: number };
}

/** the broadcast graphics are drawn in a 1024 × 576 frame, whatever the canvas size */
export const OW = 1024, OH = 576;

export interface TvChannel {
    /** the picture on the screen (null: a plain dark screen) */
    readonly texture: THREE.Texture | null;
    /** move the match on by dt seconds (counts its steps in tv.stats.steps) */
    step(dt: number): void;
    /** draw the next picture into the texture */
    draw(): void;
    resize(w: number, h: number, samples: number): void;
    /** the channel's own graphics (score bug, standings...) over the picture */
    overlay(g: CanvasRenderingContext2D, k: Kit, t: number): void;
    dispose(): void;
}

export type MakeChannel = (env: ChannelEnv) => TvChannel | Promise<TvChannel>;
