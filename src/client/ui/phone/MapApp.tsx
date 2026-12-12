// The phone's Map app: the whole island from above (north up) with the places you can go, you as an arrow and everyone
// else in town as dots. Tap a place on the map (or in the list under it) to hop there.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../app';
import type { App } from '../../app';
import { COAST, ISLAND_BOX, PLAZA, RING, RUNWAY } from '../../town/layout';
import { COMMUNITY_ARRIVAL } from '../../town/community';
import { CASINO, DOORS } from '../../town/casino/layout';
import { gameList } from '../../games/registry';
import { CASINO_TABLES, GAMES, type GameId } from '../../../shared/games';
import { gameSpot, hopTo } from '../flow';
import { Button, Icon } from '../kit';

const W = 264, H = Math.round(W * (ISLAND_BOX.z1 - ISLAND_BOX.z0 + 40) / (ISLAND_BOX.x1 - ISLAND_BOX.x0 + 40));
const PAD = 20;
const mx = (x: number) => (x - ISLAND_BOX.x0 + PAD) / (ISLAND_BOX.x1 - ISLAND_BOX.x0 + 2 * PAD) * W;
const my = (z: number) => (z - ISLAND_BOX.z0 + PAD) / (ISLAND_BOX.z1 - ISLAND_BOX.z0 + 2 * PAD) * H;

interface Place { id: string; name: string; x: number; y: number; z: number; col: string }

const COL = ['#ffc928', '#35b4ff', '#58d93f', '#ff4f8b', '#a45cff', '#ff8a2b'];

/** every place worth going to: each game's spot in town, the casino, the Community Center, the obby */
function places(app: App): Place[] {
    const out: Place[] = [];
    let i = 0;
    for (const def of gameList()) {
        const g = def.info.id as GameId;
        if ((CASINO_TABLES as readonly GameId[]).includes(g)) continue;
        const s = gameSpot(app, g);
        if (s) out.push({ id: g, name: GAMES[g].name, ...s, col: COL[i++ % COL.length]! });
    }
    out.push({ id: 'casino', name: 'Wobble Casino', x: DOORS.x, y: CASINO.floor, z: CASINO.z1 - 6, col: '#ff4f8b' });
    out.push({ id: 'community', name: 'Community Center', ...COMMUNITY_ARRIVAL, col: '#35b4ff' });
    const cp = app.town.layout?.checkpoints.obby;
    if (cp) out.push({ id: 'obby', name: 'The Obby', x: cp.x, y: cp.y, z: cp.z, col: '#58d93f' });
    out.push({ id: 'airfield', name: 'Airfield', x: RUNWAY.parkX - 14, y: 0.5, z: RUNWAY.parkZ, col: '#ffc928' });
    out.push({ id: 'plaza', name: 'The Plaza', x: PLAZA.x + 40, y: 0.5, z: PLAZA.z, col: '#fff7e3' });
    return out;
}

/** the island, drawn once: sea, sand, grass, the ring road, the runway and the casino */
function drawBase(g: CanvasRenderingContext2D): void {
    g.fillStyle = '#3aa6e0'; g.fillRect(0, 0, W, H);
    const pts = COAST.map(([x, z]) => [mx(x), my(z)] as const);
    const path = () => {
        g.beginPath();
        const n = pts.length, mid = (a: readonly [number, number], b: readonly [number, number]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
        const s = mid(pts[n - 1]!, pts[0]!);
        g.moveTo(s[0], s[1]);
        for (let i = 0; i < n; i++) { const p = pts[i]!, q = mid(p, pts[(i + 1) % n]!); g.quadraticCurveTo(p[0], p[1], q[0], q[1]); }
        g.closePath();
    };
    path(); g.fillStyle = '#f3dfa0'; g.fill();
    g.save(); g.translate(W / 2, H / 2); g.scale(0.965, 0.965); g.translate(-W / 2, -H / 2); path(); g.fillStyle = '#86cf5e'; g.fill(); g.restore();
    const k = W / (ISLAND_BOX.x1 - ISLAND_BOX.x0 + 2 * PAD);
    // the ring road and the plaza
    g.beginPath(); g.arc(mx(PLAZA.x), my(PLAZA.z), ((RING.inner + RING.outer) / 2) * k, 0, Math.PI * 2);
    g.strokeStyle = '#5b6079'; g.lineWidth = (RING.outer - RING.inner) * k; g.stroke();
    g.beginPath(); g.arc(mx(PLAZA.x), my(PLAZA.z), RING.plaza * k, 0, Math.PI * 2); g.fillStyle = '#f1e6cf'; g.fill();
    g.beginPath(); g.arc(mx(PLAZA.x), my(PLAZA.z), 9 * k, 0, Math.PI * 2); g.fillStyle = '#5fc8ff'; g.fill();
    // the runway, the casino and the shop row
    g.fillStyle = '#6fae4a'; g.fillRect(mx(RUNWAY.x - RUNWAY.half), my(RUNWAY.z0), RUNWAY.half * 2 * k, (RUNWAY.z1 - RUNWAY.z0) * k);
    g.fillStyle = '#d93a7a'; g.fillRect(mx(CASINO.x0), my(CASINO.z0), (CASINO.x1 - CASINO.x0) * k, (CASINO.z1 - CASINO.z0) * k);
    g.fillStyle = '#c98bd6'; g.fillRect(mx(-150), my(-80), 270 * k, 56 * k);
}

export function MapApp() {
    const app = useApp();
    const list = useMemo(() => places(app), [app]);
    const [pick, setPick] = useState<string | null>(null);
    const cv = useRef<HTMLCanvasElement>(null);
    const pickRef = useRef(pick); pickRef.current = pick;

    useEffect(() => {
        const c = cv.current; if (!c) return;
        const g = c.getContext('2d')!;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        c.width = W * dpr; c.height = H * dpr;
        // the island once, into its own canvas; every frame copies it and draws what moves on top
        const base = document.createElement('canvas'); base.width = W * dpr; base.height = H * dpr;
        const bg = base.getContext('2d')!; bg.scale(dpr, dpr); drawBase(bg);
        let raf = 0, last = 0;
        const frame = (now: number) => {
            raf = requestAnimationFrame(frame);
            if (now - last < 120) return;   // about 8 times a second is plenty for a map
            last = now;
            g.setTransform(1, 0, 0, 1, 0, 0);
            g.drawImage(base, 0, 0);
            g.scale(dpr, dpr);
            for (const p of list) {
                const on = pickRef.current === p.id, r = on ? 7 : 5;
                g.beginPath(); g.arc(mx(p.x), my(p.z), r, 0, Math.PI * 2);
                g.fillStyle = p.col; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#1d2350'; g.stroke();
            }
            // everyone else in town
            g.fillStyle = '#ffffff';
            for (const r of app.town.remotes.list.values()) {
                if (r.ch.hidden) continue;
                g.beginPath(); g.arc(mx(r.ch.x), my(r.ch.z), 2.6, 0, Math.PI * 2); g.fill();
            }
            // me: an arrow pointing where I face (yaw 0 faces +z, which is down on the map)
            const me = app.town.me;
            if (me) {
                g.save(); g.translate(mx(me.x), my(me.z));
                g.beginPath(); g.arc(0, 0, 13, 0, Math.PI * 2); g.fillStyle = 'rgba(255, 255, 255, 0.45)'; g.fill();
                g.rotate(-me.yaw);
                g.beginPath(); g.moveTo(0, 11); g.lineTo(7.5, -7); g.lineTo(0, -3); g.lineTo(-7.5, -7); g.closePath();
                g.fillStyle = '#ffc928'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#1d2350'; g.stroke();
                g.restore();
            }
        };
        raf = requestAnimationFrame(frame);
        return () => cancelAnimationFrame(raf);
    }, [app, list]);

    const tap = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const b = e.currentTarget.getBoundingClientRect(), x = (e.clientX - b.left) / b.width * W, y = (e.clientY - b.top) / b.height * H;
        let best: Place | null = null, bd = 16;
        for (const p of list) { const d = Math.hypot(mx(p.x) - x, my(p.z) - y); if (d < bd) { bd = d; best = p; } }
        setPick(best?.id ?? null);
    };
    const go = (p: Place) => hopTo(app, p.x, p.y, p.z, p.name);
    const sel = list.find((p) => p.id === pick) ?? null;
    return (
        <div className="ph-map">
            <canvas ref={cv} className="ph-map__cv" style={{ aspectRatio: `${W} / ${H}` }} onPointerDown={tap} aria-label="Map of Wobble Town" />
            {sel ? (
                <div className="ph-map__sel">
                    <i style={{ background: sel.col }} />
                    <b>{sel.name}</b>
                    <Button size="sm" tone="sun" onClick={() => go(sel)}>Go</Button>
                </div>
            ) : <p className="ph-map__hint">Tap a dot to see what's there · you're the yellow arrow</p>}
            <ul className="ph-map__list">
                {list.map((p) => (
                    <li key={p.id}>
                        <button type="button" className={pick === p.id ? 'on' : ''} onClick={() => setPick(p.id)}>
                            <i style={{ background: p.col }} />{p.name}
                        </button>
                        <button type="button" className="ph-map__go" onClick={() => go(p)} aria-label={`Go to ${p.name}`} title="Go there"><Icon name="pin" /></button>
                    </li>
                ))}
            </ul>
        </div>
    );
}
