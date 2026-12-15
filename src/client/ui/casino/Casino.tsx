// The casino machine screens (lazy: loaded the first time you press E at a machine or the cashier).

import { useStore } from 'zustand';
import { casinoStore } from '../../state/casino';
import { Slots } from './Slots';
import { Plinko } from './Plinko';
import { Mines } from './Mines';
import { Cashier, SignupNeeded } from './Cashier';
import './casino-ui.css';

export default function CasinoLayer() {
    const p = useStore(casinoStore, (s) => s.panel);
    if (!p) return null;
    if (p.k === 'slots') return <Slots key={p.i} i={p.i} />;
    if (p.k === 'plinko') return <Plinko key={p.i} i={p.i} />;
    if (p.k === 'mines') return <Mines key={p.i} i={p.i} />;
    if (p.k === 'signup') return <SignupNeeded />;
    return <Cashier />;
}
