// The statues by Paint & Seek's door get their paint skin from here, so the skin code isn't in the main bundle.
import * as THREE from 'three';
import type { AvatarMesh } from '../../engine/avatar';
import { ACC, NC, RB } from './constants';
import { PaintSkin } from './skin';

/** a white mannequin, or one painted to match the stripes behind it (x0 = where the stripes start) */
export function paintStatue(av: AvatarMesh, painted: boolean, x0: number): void {
    const paint = new Array<string>(NC).fill('#ffffff');
    const skin = new PaintSkin(av, paint, 8);
    if (!painted) return;
    av.root.updateMatrixWorld(true);
    const P = new THREE.Vector3(), N = new THREE.Vector3();
    for (let i = 0; i < ACC; i++) { skin.cellWorld(i, P, N); paint[i] = RB[Math.min(12, Math.max(0, Math.floor((P.x - x0) / 2))) % 8]!; }
    paint[ACC] = RB[Math.floor((av.root.position.x - x0) / 2) % 8]!;
    skin.draw(paint);
}
