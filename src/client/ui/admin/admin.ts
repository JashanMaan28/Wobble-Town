// Admin: type /admin in chat. The server checks the password and every action; this is only the panel's
// state. The password stays in memory for this tab (to log back in after a reconnect), never saved.

import { createStore } from 'zustand/vanilla';
import type { AdminMsg, NetClient, Off } from '../../net/types';
import type { AdminBoard, AdminState, AdminStats, NameWaiting } from '../../../shared/protocol';
import type { AdminSupport } from '../../../shared/support';
import type { RainView, TownEvent } from '../../../shared/townEvents';
import { systemLine } from '../../state/session';
import { toast } from '../../state/hud';
import { uiStore } from '../store';
import { NO_POWERS, powersStore } from '../../state/powers';

export interface Admin {
    on: boolean;
    state: AdminState | null;
    /** the login screen's message */
    msg: string;
    busy: boolean;
    /** the server's answer to the last action */
    note: string;
    /** the analytics tab's numbers, as last fetched */
    stats: AdminStats | null;
    /** the community tab: the suggestion box, the ideas up for a vote and the ads, as last fetched */
    board: AdminBoard | null;
    /** the names tab: new usernames waiting for an admin, as last fetched */
    names: NameWaiting[] | null;
    /** the supporters tab: the New Server Fund and the gifts recorded, as last fetched */
    sup: AdminSupport | null;
    /** the events tab: the town events, as last fetched, and a Wobux rain that's falling */
    tev: TownEvent[] | null;
    rain: RainView | null;
}

export const adminStore = createStore<Admin>(() => ({ on: false, state: null, msg: '', busy: false, note: '', stats: null, board: null, names: null, sup: null, tev: null, rain: null }));

let pw: string | null = null;
let trying: string | null = null;
let net: NetClient | null = null;
let autoSaid = false;

export function openAdmin(): void {
    if (!net || net.status !== 'on') { systemLine('Admin: you need to be online first'); return; }
    if (document.pointerLockElement) document.exitPointerLock();
    if (adminStore.getState().on) { uiStore.setState({ admin: 'panel' }); net.adminAct('state'); return; }
    adminStore.setState({ msg: '' });
    uiStore.setState({ admin: 'login' });
}

export function adminLogin(password: string): void {
    if (!password || !net || adminStore.getState().busy) return;
    trying = password;
    adminStore.setState({ busy: true, msg: 'Checking…' });
    net.adminLogin(password);
    setTimeout(() => adminStore.setState({ busy: false }), 1600);
}

export function adminAct(a: string, args: Record<string, string | number | boolean> = {}): void { net?.adminAct(a, args); }

/** ask the server for the analytics */
export function loadStats(): void { net?.adminAct('stats'); }

/** ask the server for the community boards (the suggestion box, the ideas up for a vote, the ads) */
export function loadBoard(): void { net?.adminAct('board'); }

/** ask the server for the usernames waiting for an admin */
export function loadNames(): void { net?.adminAct('names'); }

/** ask the server for the supporters tab (the fund and the recent gifts) */
export function loadSupport(): void { net?.adminAct('sup', { k: 'list' }); }

/** ask the server for the events tab (the town events, and whether a Wobux rain is falling) */
export function loadEvents(): void { net?.adminAct('tev', { k: 'list' }); }

export function closeAdmin(): void { uiStore.setState({ admin: null }); }

export function bindAdmin(n: NetClient): Off {
    net = n;
    const onAdmin = (m: AdminMsg): void => {
        if (m.ok) {
            const first = !adminStore.getState().on;
            if (trying) { pw = trying; trying = null; }
            if (!powersStore.getState().on) powersStore.setState({ on: true });
            adminStore.setState({ on: true, busy: false, msg: '', ...(m.state ? { state: m.state } : {}), ...(m.stats ? { stats: m.stats } : {}), ...(m.board ? { board: m.board } : {}), ...(m.names ? { names: m.names } : {}), ...(m.sup ? { sup: m.sup } : {}), ...(m.tev ? { tev: m.tev } : {}), ...(m.rain !== undefined ? { rain: m.rain } : {}) });
            if (first && uiStore.getState().admin === 'login') { uiStore.setState({ admin: 'panel' }); toast('Logged in as admin', 2000); }
            // an admin account: the server made us admin as we logged in (said once a page, not on every reconnect)
            else if (first && m.auto && !autoSaid) { autoSaid = true; toast('Signed in as admin · press ` or type /admin for the panel', 3200); }
            if (first) { n.adminAct('names'); n.adminAct('sup', { k: 'list' }); }   // so the Names and Supporters tabs show how many are waiting
            if (m.note) { adminStore.setState({ note: m.note }); toast(m.note, 2200); }
            return;
        }
        if (m.out) {
            pw = null;
            powersStore.setState({ ...NO_POWERS, on: false });
            adminStore.setState({ on: false, state: null, stats: null, board: null, names: null });
            if (uiStore.getState().admin) closeAdmin();
            toast('Logged out of admin');
            return;
        }
        trying = null;
        if (pw && !adminStore.getState().on) { pw = null; powersStore.setState({ ...NO_POWERS, on: false }); systemLine('Admin: couldn\'t log back in · ' + (m.e ?? '')); return; }
        adminStore.setState({ msg: m.e || 'Wrong password', busy: false });
    };
    const offs = [
        n.on('admin', onAdmin),
        // logged in before the connection dropped: log back in
        n.on('welcome', () => { if (pw) { trying = pw; n.adminLogin(pw); } }),
        n.on('status', (s) => {
            if (s === 'on' || !adminStore.getState().on) return;
            adminStore.setState({ on: false });
            if (uiStore.getState().admin) closeAdmin();
        }),
    ];
    // already signed in on an admin account: the World made this connection admin right after the welcome, which can come
    // before the UI is wired (the page connects first, then loads the UI), so start from what the connection kept
    if (n.admin && n.status === 'on' && !adminStore.getState().on) onAdmin(n.admin);
    return () => { for (const f of offs) f(); net = null; };
}
