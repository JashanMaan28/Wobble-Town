// Supporters, outside React: keeps state/support.ts in step with the World, puts my rank on my own name tag, and turns
// the server's supporter messages into things the town sees: fireworks, join messages, gold lines in chat, and the
// big moments (a new rank, a gift, the New Server Fund reaching a milestone).

import type { App } from '../../app';
import type { Off } from '../../net/types';
import { gameStore } from '../../state/game';
import { toast } from '../../state/hud';
import { pushChat } from '../../state/session';
import { loadSupport, pushMoment, supportStore } from '../../state/support';
import { uiStore } from '../store';
import { badgeOf, fireworkOf, tagNameColor } from '../../town/suptag';
import { PLAZA, SPAWN_AT } from '../../town/layout';
import { FW_GAP_MS, FUND_TITLE, aRank, JOIN_FW_LEVEL, levelOf, shownRank, type SupEvent, type SupTag } from '../../../shared/support';

const inTown = (): boolean => gameStore.getState().phase === 'town';

/** a gold line in chat */
function supLine(text: string, sup?: SupTag | null): void {
    pushChat({ from: null, name: '', text, kind: 'support', ...(sup ? { sup } : {}) });
}

/** what a public moment says, in one line */
export function eventText(e: SupEvent): string {
    const rank = shownRank(e.sup)?.name ?? 'supporter';
    switch (e.k) {
        case 'rank': return `${e.name} became ${aRank(rank)}! Thank you for helping fund the new server`;
        case 'star': return `${e.name} is MVP+! Thank you for keeping the lights on`;
        case 'gift': return `${e.from || 'A kind stranger'} gifted ${rank} to ${e.name}!`;
        case 'fund': return `${e.name || 'Someone'} chipped in to the ${FUND_TITLE}. Thank you!`;
    }
}

/** fireworks going up all round the fountain, a moment apart (a milestone: lots of them) */
function plazaShow(app: App, n: number, cols: readonly string[]): void {
    if (!inTown()) return;
    for (let i = 0; i < n; i++) {
        setTimeout(() => {
            const a = (i / n) * Math.PI * 2 + Math.random() * 0.4, r = 14 + Math.random() * 22;
            app.town.fireworks(PLAZA.x + Math.cos(a) * r, 0, PLAZA.z + Math.sin(a) * r, i % 3 ? cols : ['#ffffff', ...cols], 1, 1.1);
        }, i * 380 + Math.random() * 200);
    }
}

/** my own fireworks (/fw, or the button): where I stand, for everyone in town. Returns why not, or ''. */
export function launchFireworks(app: App): string {
    const s = supportStore.getState(), lv = levelOf(s.mine);
    if (!lv) return 'Fireworks are a supporter perk · see Supporters in the menu';
    if (!inTown()) return 'Fireworks go up in town';
    const pos = app.town.launchSpot();
    if (!pos) return 'Not right now';
    const wait = s.fwAt + FW_GAP_MS[lv] - Date.now();
    if (wait > 0) return `Fireworks are ready again in ${Math.ceil(wait / 1000)}s`;
    supportStore.setState({ fwAt: Date.now() });
    const fw = fireworkOf(s.mine);
    app.town.fireworks(pos.x, pos.y, pos.z, fw.cols, fw.bursts, fw.scale);
    if (app.net.status === 'on') app.net.sup('fw', { x: Math.round(pos.x * 10) / 10, y: Math.round(pos.y * 10) / 10, z: Math.round(pos.z * 10) / 10 });
    return '';
}

export function bindSupport(app: App): Off {
    const { net } = app;
    const offs: Off[] = [];
    const syncMine = () => {
        const mine = net.you?.sup ?? null;
        if (JSON.stringify(mine) !== JSON.stringify(supportStore.getState().mine)) supportStore.setState({ mine });
    };
    // my rank on my own name tag
    const myTag = () => { const t = supportStore.getState().mine; app.town.setMyTag(badgeOf(t), tagNameColor(t)); };
    offs.push(supportStore.subscribe((s, p) => { if (s.mine !== p.mine) myTag(); }));

    offs.push(
        net.on('welcome', () => { syncMine(); myTag(); }),
        net.on('status', (st) => { if (st !== 'on') supportStore.setState({ mine: null, me: null }); }),
        net.on('glock', (m) => { supportStore.setState({ locks: m.l }); }),
        net.on('fund', (m) => {
            supportStore.setState({ fund: m.f });
            if (!m.ms) return;
            const pct = Math.round(m.ms * 100);
            supLine(m.ms >= 1 ? `We did it! The ${FUND_TITLE} reached its goal. Thank you, everyone!` : `The ${FUND_TITLE} just hit ${pct}%! Thank you, everyone`);
            pushMoment({ k: 'ms', ms: m.ms, fund: m.f });
            plazaShow(app, m.ms >= 1 ? 24 : 10, m.ms >= 1 ? ['#ffe680', '#ffd23f', '#ff8ad8', '#5cc8ff'] : ['#ffd23f', '#4fe3a5', '#5cc8ff']);
            app.engine.sound.win();
        }),
        net.on('sup', (m) => {
            syncMine();
            if (m.me) supportStore.setState({ me: m.me });
            if (m.e) toast(m.e, 2600);
            if (m.tk) { toast(m.tk, 4200); void loadSupport(net); }   // one of my tickets was paid or cancelled
            if (m.thx) {
                supportStore.setState({ thanks: m.thx });
                uiStore.setState({ supThanks: true });
                const pos = app.town.launchSpot(), fw = fireworkOf(m.thx.sup);
                if (pos && inTown()) app.town.fireworks(pos.x, pos.y, pos.z, fw.cols, Math.max(3, fw.bursts), 1.2);
                // the Supporters screen shows the new totals next time it's opened
                supportStore.setState({ view: null });
            }
        }),
        net.on('supJoin', (m) => {
            const r = shownRank(m.sup)?.name ?? 'Supporter';
            supLine(`${r} ${m.name} has arrived at the festival!`, m.sup);
            if (m.id !== net.id) pushMoment({ k: 'join', name: m.name, sup: m.sup });
            if (levelOf(m.sup) >= JOIN_FW_LEVEL && inTown()) {
                const fw = fireworkOf(m.sup);
                app.town.fireworks(SPAWN_AT.x, SPAWN_AT.y, SPAWN_AT.z, fw.cols, fw.bursts, fw.scale);
            }
        }),
        net.on('supFw', (m) => {
            if (!inTown()) return;
            const fw = fireworkOf(m.sup);
            app.town.fireworks(m.x, m.y, m.z, fw.cols, fw.bursts, fw.scale);
        }),
        net.on('supEv', (m) => {
            supLine(eventText(m.e), m.e.sup);
            pushMoment({ k: 'ev', e: m.e });
            supportStore.setState({ view: null });
            const fw = fireworkOf(m.e.sup ?? { r: 'sparkler' });
            plazaShow(app, m.e.k === 'fund' ? 3 : 6, fw.cols);
        }),
    );
    syncMine();
    // the World may have said hello before this was listening (a fast load): catch up on what it said
    if (net.status === 'on') {
        syncMine(); myTag();
        if (net.fund) supportStore.setState({ fund: net.fund });
        supportStore.setState({ locks: net.locks });
        if (net.supMe) supportStore.setState({ me: net.supMe });
    }
    return () => { for (const f of offs) f(); };
}
