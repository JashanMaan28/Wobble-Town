// Godot's Label3D as the main page uses it (HomeStyle.Text): Cinzel Bold with a dark rim drawn into a canvas a little
// larger than it shows on screen (Godot's MSDF text stays crisp at any zoom), on a quad `size` world units per em. Alpha-blended, so it lives on the OVERLAY layer and draws after the ink
// pass, crisp and never outlined or hatched. UI text ignores depth (it is always on top of the page).

import * as THREE from 'three';
import { OVERLAY } from '../view/look';
import { CINZEL, css, type Rgb } from './style';

const EMBOLDEN = 0.035;      // a fill-coloured stroke, in ems
const OUTLINE = 0.11;        // the rim's stroke width, in ems (Godot's outline_size 18 at 96 px, as its MSDF font draws it)
const OUTLINE_COLOR: Rgb = [0.03, 0.03, 0.04];

export type Align = 'left' | 'center' | 'right';

export interface TextOptions {
    /** screen-fixed UI text: no depth test, drawn over everything */
    ui?: boolean;
    align?: Align;
    weight?: 400 | 700;
}

let measure: CanvasRenderingContext2D | null = null;
function ctx2d(): CanvasRenderingContext2D {
    measure ??= document.createElement('canvas').getContext('2d')!;
    return measure;
}

export class Text3D extends THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
    /** canvas pixels per world unit for text made from now on (set from the screen size before building a page) */
    static pixelsPerUnit = 96 / 0.42;

    private _text: string;
    private _color: Rgb;
    private _alpha = 1;
    private readonly size: number;
    private readonly align: Align;
    private readonly weight: number;
    private canvas = document.createElement('canvas');
    private texture: THREE.CanvasTexture;

    constructor(text: string, size: number, color: Rgb, o: TextOptions = {}) {
        const texture = new THREE.CanvasTexture(document.createElement('canvas'));
        super(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
            transparent: true, depthWrite: false, depthTest: !o.ui, toneMapped: false, side: THREE.FrontSide,
        }));
        this.texture = texture;
        this.texture.colorSpace = THREE.SRGBColorSpace;
        this.texture.minFilter = THREE.LinearMipmapLinearFilter;
        this.texture.magFilter = THREE.LinearFilter;
        this.material.map = this.texture;
        this._text = text;
        this._color = color;
        this.size = size;
        this.align = o.align ?? 'center';
        this.weight = o.weight ?? 700;
        this.layers.set(OVERLAY);
        this.castShadow = false;
        this.receiveShadow = false;
        if (o.ui) this.renderOrder = 10;
        this.draw();
    }

    get text(): string { return this._text; }
    set text(v: string) { if (v !== this._text) { this._text = v; this.draw(); } }

    get color(): Rgb { return this._color; }
    set color(c: Rgb) { this._color = c; this.draw(); }

    /** HomeStyle.SetAlpha: the fill and its rim fade together */
    get alpha(): number { return this._alpha; }
    set alpha(a: number) {
        this._alpha = a;
        this.material.opacity = a;
        this.visible = a > 0.001 && this._text !== '';
    }

    private draw(): void {
        const em = Math.min(160, Math.max(16, Math.round(this.size * Text3D.pixelsPerUnit)));
        const font = `${this.weight} ${em}px '${CINZEL}'`;
        const m = ctx2d();
        m.font = font;
        const lines = this._text.split('\n');
        const probe = m.measureText('Hg');
        const ascent = probe.fontBoundingBoxAscent ?? em * 0.8;
        const descent = probe.fontBoundingBoxDescent ?? em * 0.25;
        const lineH = ascent + descent;
        const widths = lines.map((l) => m.measureText(l).width);
        const blockW = Math.max(1, ...widths);
        const blockH = lineH * lines.length;
        const outline = OUTLINE * em;
        const pad = Math.ceil(outline) + 2;
        const cw = Math.ceil(blockW + pad * 2), ch = Math.ceil(blockH + pad * 2);

        // a fresh canvas each time: the texture's size may change
        const c = document.createElement('canvas');
        c.width = cw;
        c.height = ch;
        const g = c.getContext('2d')!;
        g.font = font;
        g.textBaseline = 'alphabetic';
        g.lineJoin = 'round';
        g.miterLimit = 2;
        g.lineWidth = outline;
        g.strokeStyle = css(OUTLINE_COLOR, 0.9);
        g.fillStyle = css(this._color);
        lines.forEach((line, i) => {
            const w = widths[i];
            const x = pad + (this.align === 'left' ? 0 : this.align === 'center' ? (blockW - w) / 2 : blockW - w);
            const y = pad + i * lineH + ascent;
            g.strokeText(line, x, y);
        });
        g.strokeStyle = g.fillStyle;
        g.lineWidth = EMBOLDEN * em;
        lines.forEach((line, i) => {
            const w = widths[i];
            const x = pad + (this.align === 'left' ? 0 : this.align === 'center' ? (blockW - w) / 2 : blockW - w);
            const y = pad + i * lineH + ascent;
            g.fillText(line, x, y);
            g.strokeText(line, x, y); // Godot's MSDF glyphs come out a touch heavier than the browser's
        });
        this.canvas = c;
        this.texture.image = c;
        this.texture.dispose(); // the GPU copy is remade at the new size
        this.texture.needsUpdate = true;

        // the quad: one canvas pixel = size / em world units; the block sits on the origin by its alignment
        const px = this.size / em;
        const left = this.align === 'left' ? 0 : this.align === 'center' ? -blockW / 2 : -blockW;
        const cx = (left - pad + cw / 2) * px;
        const geo = new THREE.PlaneGeometry(cw * px, ch * px);
        geo.translate(cx, 0, 0);
        this.geometry.dispose();
        this.geometry = geo;
        this.visible = this._alpha > 0.001 && this._text !== '';
    }

    override dispose(): void {
        this.geometry.dispose();
        this.material.dispose();
        this.texture.dispose();
        super.dispose();
    }
}
