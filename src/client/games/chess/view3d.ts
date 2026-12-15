// The 3D board: a chunky wooden board on a round garden table, the toy pieces, square highlights (the selected
// piece, where it can go, the last move, a king in check) and short hop animations when a piece moves.
// It only draws what the match tells it; the rules live in rules.ts.
//
// Square sq sits at x = file - 3.5, z = 3.5 - rank: White's back rank is at +z, Black's at -z. The board's top is y = 0.

import * as THREE from 'three';
import { BLACK_BIT, F_CASTLE_K, F_CASTLE_Q, F_EP, KING, KNIGHT, type Move } from './rules';
import { makePieceSet, type PieceSet } from './pieces3d';

const LIGHT = new THREE.Color('#fbe6b8'), DARK = new THREE.Color('#5fae6e');
const SEL = new THREE.Color('#ffd23f'), LAST = new THREE.Color('#ffe066'), CHECK = new THREE.Color('#ff5a5a');
export const MOVE_S = 0.32;

export const squareX = (sq: number): number => (sq & 7) - 3.5;
export const squareZ = (sq: number): number => 3.5 - (sq >> 3);

interface Tween { mesh: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number; hop: number; gone?: boolean }

export interface Marks { selected: number; targets: number[]; last: [number, number] | null; check: number; board: number[] }

export class Board3D {
    readonly group = new THREE.Group();
    private set: PieceSet = makePieceSet();
    private own: { dispose(): void }[] = [];
    private tiles: THREE.InstancedMesh;
    private meshes: (THREE.Mesh | null)[] = new Array(64).fill(null);
    private kinds: number[] = new Array(64).fill(0);
    private tweens: Tween[] = [];
    private dots: THREE.Mesh[] = [];
    private rings: THREE.Mesh[] = [];
    private ray = new THREE.Raycaster();
    private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    private hit = new THREE.Vector3();
    private col = new THREE.Color();

    constructor(low: boolean) {
        const own = <T extends { dispose(): void }>(x: T): T => { this.own.push(x); return x; };
        const mat = (c: string, rough = 0.8) => own(new THREE.MeshStandardMaterial({ color: c, roughness: rough }));
        const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, shadow = true) => {
            const mesh = new THREE.Mesh(own(g), m);
            mesh.position.set(x, y, z);
            mesh.receiveShadow = shadow; mesh.castShadow = shadow;
            this.group.add(mesh);
            return mesh;
        };
        // the squares: one instanced box each, coloured per square so highlights are only a colour change
        this.tiles = new THREE.InstancedMesh(own(new THREE.BoxGeometry(1, 0.24, 1)), own(new THREE.MeshStandardMaterial({ roughness: 0.7 })), 64);
        const m4 = new THREE.Matrix4();
        for (let sq = 0; sq < 64; sq++) {
            m4.makeTranslation(squareX(sq), -0.12, squareZ(sq));
            this.tiles.setMatrixAt(sq, m4);
            this.tiles.setColorAt(sq, this.base(sq));
        }
        this.tiles.receiveShadow = true;
        this.group.add(this.tiles);
        // the wooden frame round the squares, and the board's thick body under it
        const wood = mat('#c9773f', 0.6), woodDark = mat('#8f4f2a', 0.7);
        add(new THREE.BoxGeometry(9.4, 0.5, 9.4), woodDark, 0, -0.45, 0);
        for (const [w, d, x, z] of [[9.4, 0.7, 0, 4.35], [9.4, 0.7, 0, -4.35], [0.7, 8, 4.35, 0], [0.7, 8, -4.35, 0]] as const) add(new THREE.BoxGeometry(w, 0.36, d), wood, x, -0.08, z);
        // little corner studs, like a toy
        const stud = own(new THREE.CylinderGeometry(0.22, 0.26, 0.16, 8)), gold = mat('#ffcf33', 0.4);
        for (const [x, z] of [[4.35, 4.35], [-4.35, 4.35], [4.35, -4.35], [-4.35, -4.35]] as const) {
            const s = new THREE.Mesh(stud, gold);
            s.position.set(x, 0.17, z);
            this.group.add(s);
        }
        // the stone garden table it sits on, and the grass round it
        const stone = mat('#b9b4ac', 0.9), stoneDark = mat('#8d8880', 0.95);
        add(new THREE.CylinderGeometry(8.2, 8.4, 0.7, low ? 12 : 20), stone, 0, -1.05, 0);
        add(new THREE.CylinderGeometry(1.6, 2.2, 5, 10), stoneDark, 0, -3.9, 0);
        add(new THREE.CylinderGeometry(3.4, 3.6, 0.5, 10), stoneDark, 0, -6.2, 0);
        const grass = add(new THREE.CylinderGeometry(60, 60, 0.4, low ? 16 : 32), mat('#7cd36a', 1), 0, -6.65, 0, false);
        grass.receiveShadow = true;
        if (!low) {
            // a few chunky bushes and flowers round the table
            const bush = own(new THREE.IcosahedronGeometry(1.6, 0)), leaf = mat('#4fb45a', 0.9), flower = own(new THREE.BoxGeometry(0.5, 0.5, 0.5));
            const petals = ['#ff7eb6', '#ffd23f', '#9fe0ff', '#ffffff'].map((c) => mat(c, 0.7));
            for (let i = 0; i < 10; i++) {
                const a = i / 10 * Math.PI * 2 + 0.3, r = 15 + (i % 3) * 3;
                const b = new THREE.Mesh(bush, leaf);
                b.position.set(Math.cos(a) * r, -5.4, Math.sin(a) * r);
                b.scale.setScalar(0.8 + (i % 4) * 0.25);
                b.castShadow = true;
                this.group.add(b);
                const f = new THREE.Mesh(flower, petals[i % petals.length]!);
                f.position.set(Math.cos(a + 0.18) * (r - 2.5), -6.2, Math.sin(a + 0.18) * (r - 2.5));
                f.rotation.y = a;
                this.group.add(f);
            }
        }
        // where the selected piece can go: a dot on an empty square, a ring round a piece it can take
        const dotG = own(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 12)), ringG = own(new THREE.TorusGeometry(0.4, 0.06, 6, 20));
        const dotM = own(new THREE.MeshBasicMaterial({ color: '#1d2350', transparent: true, opacity: 0.35, depthWrite: false }));
        const ringM = own(new THREE.MeshBasicMaterial({ color: '#ff4f8b' }));
        ringG.rotateX(Math.PI / 2);
        for (let i = 0; i < 28; i++) {
            const d = new THREE.Mesh(dotG, dotM); d.visible = false; d.renderOrder = 1; this.group.add(d); this.dots.push(d);
            const r = new THREE.Mesh(ringG, ringM); r.visible = false; this.group.add(r); this.rings.push(r);
        }
    }

    private base(sq: number): THREE.Color { return ((sq & 7) + (sq >> 3)) % 2 ? LIGHT : DARK; }

    private makePiece(p: number, sq: number): THREE.Mesh {
        const mesh = new THREE.Mesh(this.set.geo[p & 7]!, p & BLACK_BIT ? this.set.black : this.set.white);
        mesh.castShadow = true;
        mesh.position.set(squareX(sq), 0, squareZ(sq));
        // knights look across the board at the other side
        if ((p & 7) === KNIGHT && p & BLACK_BIT) mesh.rotation.y = Math.PI;
        this.group.add(mesh);
        return mesh;
    }

    /** put every piece where the board says, at once (and fix anything an animation got wrong) */
    sync(board: number[]): void {
        for (let sq = 0; sq < 64; sq++) {
            const want = board[sq]!;
            if (this.kinds[sq] === want && (want === 0) === !this.meshes[sq]) continue;
            const old = this.meshes[sq];
            if (old) { this.tweens = this.tweens.filter((t) => t.mesh !== old); this.group.remove(old); }
            this.meshes[sq] = want ? this.makePiece(want, sq) : null;
            this.kinds[sq] = want;
        }
    }

    /** show a move being played: the piece hops across, a taken piece shrinks away, castling moves the rook too */
    animate(m: Move, after: number[]): void {
        const take = m.flag === F_EP ? m.to + (m.piece & BLACK_BIT ? 8 : -8) : m.to;
        const gone = this.meshes[take];
        if (gone && take !== m.from) {
            this.meshes[take] = null; this.kinds[take] = 0;
            this.tweens.push({ mesh: gone, from: gone.position.clone(), to: gone.position.clone().setY(-0.9), t: 0, dur: MOVE_S * 1.2, hop: 0, gone: true });
        }
        const slide = (from: number, to: number, hop: number) => {
            const mesh = this.meshes[from];
            if (!mesh) return;
            this.meshes[from] = null; this.meshes[to] = mesh;
            this.kinds[to] = this.kinds[from]!; this.kinds[from] = 0;
            this.tweens = this.tweens.filter((t) => t.mesh !== mesh);
            this.tweens.push({ mesh, from: mesh.position.clone(), to: new THREE.Vector3(squareX(to), 0, squareZ(to)), t: 0, dur: MOVE_S, hop });
        };
        slide(m.from, m.to, (m.piece & 7) === KNIGHT ? 0.9 : (m.piece & 7) === KING && m.flag ? 0.5 : 0.35);
        if (m.flag === F_CASTLE_K) slide(m.from + 3, m.from + 1, 0.5);
        if (m.flag === F_CASTLE_Q) slide(m.from - 4, m.from - 1, 0.5);
        if (m.promo) {
            const mesh = this.meshes[m.to];
            if (mesh) {
                mesh.geometry = this.set.geo[m.promo]!;
                mesh.rotation.y = m.promo === KNIGHT && m.piece & BLACK_BIT ? Math.PI : 0;
                this.kinds[m.to] = m.promo | (m.piece & BLACK_BIT);
            }
        }
        this.sync(after);
    }

    /** colour the squares and place the move markers */
    mark(s: Marks): void {
        for (let sq = 0; sq < 64; sq++) {
            const c = this.col.copy(this.base(sq));
            if (s.last && (sq === s.last[0] || sq === s.last[1])) c.lerp(LAST, 0.55);
            if (sq === s.selected) c.lerp(SEL, 0.8);
            if (sq === s.check) c.lerp(CHECK, 0.75);
            this.tiles.setColorAt(sq, c);
        }
        if (this.tiles.instanceColor) this.tiles.instanceColor.needsUpdate = true;
        let d = 0, r = 0;
        for (const t of s.targets) {
            if (s.board[t]) { const ring = this.rings[r++]; if (ring) { ring.position.set(squareX(t), 0.06, squareZ(t)); ring.visible = true; } }
            else { const dot = this.dots[d++]; if (dot) { dot.position.set(squareX(t), 0.03, squareZ(t)); dot.visible = true; } }
        }
        for (; d < this.dots.length; d++) this.dots[d]!.visible = false;
        for (; r < this.rings.length; r++) this.rings[r]!.visible = false;
    }

    /** the square under a screen point (x, y from -1 to 1), or -1 */
    pick(ndc: THREE.Vector2, cam: THREE.Camera): number {
        this.ray.setFromCamera(ndc, cam);
        const pieces = this.meshes.filter((m): m is THREE.Mesh => !!m);
        const hits = this.ray.intersectObjects(pieces, false);
        if (hits.length) {
            const sq = this.meshes.indexOf(hits[0]!.object as THREE.Mesh);
            if (sq >= 0) return sq;
        }
        if (!this.ray.ray.intersectPlane(this.plane, this.hit)) return -1;
        const f = Math.floor(this.hit.x + 4), r = Math.floor(4 - this.hit.z);
        return f >= 0 && f < 8 && r >= 0 && r < 8 ? r * 8 + f : -1;
    }

    get moving(): boolean { return this.tweens.length > 0; }

    update(dt: number): void {
        if (!this.tweens.length) return;
        for (const tw of this.tweens) {
            tw.t = Math.min(1, tw.t + dt / tw.dur);
            const k = tw.t < 0.5 ? 2 * tw.t * tw.t : 1 - (-2 * tw.t + 2) ** 2 / 2;   // ease in and out
            tw.mesh.position.lerpVectors(tw.from, tw.to, k);
            if (tw.gone) tw.mesh.scale.setScalar(Math.max(0.01, 1 - tw.t));
            else tw.mesh.position.y += Math.sin(Math.PI * tw.t) * tw.hop;
        }
        for (const tw of this.tweens) if (tw.t >= 1 && tw.gone) this.group.remove(tw.mesh);
        this.tweens = this.tweens.filter((t) => t.t < 1);
    }

    dispose(): void {
        this.group.removeFromParent();
        this.set.dispose();
        for (const x of this.own) x.dispose();
        this.own = [];
        this.tiles.dispose();
    }
}
