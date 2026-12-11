// The casino machine screens (lazy: loaded the first time you press E at a machine or the cashier).

import { useStore } from 'zustand';
import { casinoStore } from '../../state/casino';
import { Slots } from './Slots';
import { Plinko } from './Plinko';
import { Cashier, SignupNeeded } from './Cashier';
import { ArenaPanel } from './Arena';
import './casino-ui.css';

export default function CasinoLayer() {
    const p = useStore(casinoStore, (s) => s.panel);
    if (!p) return null;
    if (p.k === 'slots') return <Slots key={p.i} i={p.i} />;
    if (p.k === 'plinko') return <Plinko key={p.i} i={p.i} />;
    if (p.k === 'signup') return <SignupNeeded />;
    if (p.k === 'arena') return <ArenaPanel />;
    return <Cashier />;
}
