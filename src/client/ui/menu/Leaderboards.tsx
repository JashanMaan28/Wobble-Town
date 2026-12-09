// Leaderboards: pick a board, the top three on a podium, then the rest of the top 50, with my rank pinned below.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { accountStore } from '../../state/account';
import { LB_KEYS } from '../../../shared/api';
import { useApp } from '../app';
import { ui } from '../store';
import { Button, Chips, Icon, Note, Panel, Spinner, cx } from '../kit';
import { STAT_NAMES, fmtStat } from './Account';
import { SubScreen } from './SubScreen';
import { WobuxIcon } from '../common/Wobux';

type Board = { list: [string, number][]; mine: { u: string; v: number; rank: number } | null } | { e: string };
const cache = new Map<string, { at: number; d: Board }>();
let lastKey = 'wins';

/** a score: Wobux get the gem in front */
function Val({ k, v }: { k: string; v: number }) {
    return k === 'wobux' ? <span className="lbwbx"><WobuxIcon sparkle={false} />{fmtStat(k, v)}</span> : <>{fmtStat(k, v)}</>;
}

function Podium({ list, k, me }: { list: [string, number][]; k: string; me: string }) {
    // second on the left, first in the middle (tallest), third on the right
    const order = [1, 0, 2].filter((i) => i < list.length);
    return (
        <div className="lbpod" aria-label="Top three">
            {order.map((i) => {
                const [u, v] = list[i]!;
                return (
                    <div key={u} className={cx('lbpod__spot', `lbpod__spot--${i + 1}`, u.toLowerCase() === me && 'me')}>
                        <span className="lbpod__medal" aria-hidden="true">{i === 0 ? <Icon name="crown" tone="sun" /> : <Icon name="medal" className={i === 1 ? 'silver' : 'bronze'} />}</span>
                        <b className="lbpod__name">{u}</b>
                        <span className="lbpod__v"><Val k={k} v={v} /></span>
                        <div className="lbpod__block"><span className="wk-num">{i + 1}</span></div>
                    </div>
                );
            })}
        </div>
    );
}

function Body() {
    const { net } = useApp();
    const acct = useStore(accountStore, (s) => s.acct);
    const [k, setK] = useState(lastKey);
    const [d, setD] = useState<Board | null>(() => cache.get(k)?.d ?? null);
    useEffect(() => {
        lastKey = k;
        const hit = cache.get(k);
        setD(hit?.d ?? null);
        if (hit && Date.now() - hit.at < 30000) return;
        let alive = true;
        void net.accounts.call('lb', { k, ...(net.accounts.token ? { tok: net.accounts.token } : {}) }).then((r) => {
            const b: Board = r.ok ? { list: r.list, mine: r.mine } : { e: r.e };
            cache.set(k, { at: Date.now(), d: b });
            if (alive) setD(b);
        });
        return () => { alive = false; };
    }, [k, net]);
    const unit = k.startsWith('w_') ? 'Wins' : STAT_NAMES[k];
    const me = acct?.u.toLowerCase() ?? '';
    const list = d && !('e' in d) ? d.list : [];
    return (
        <>
            <div className="lbcats">
                <Chips label="Leaderboard" value={k} onChange={setK} options={LB_KEYS.map((x) => ({ value: x, label: STAT_NAMES[x] ?? x }))} />
            </div>
            <div className="lbwrap">
                {!d ? <div className="lbnote"><Spinner /></div>
                    : 'e' in d ? <Note icon="warning" tone="berry">{d.e}</Note>
                    : list.length === 0 ? <Note icon="trophy" tone="sun">Nobody yet · be the first!</Note>
                    : <Podium list={list} k={k} me={me} />}
                <Panel className="lblist" flat>
                    <div className="lbhead"><span>#</span><span>Player</span><span>{unit}</span></div>
                    {list.slice(3).map(([u, v], i) => (
                        <div key={u} className={cx('lbrow', u.toLowerCase() === me && 'me')}>
                            <b>{i + 4}</b><span>{u}</span><em><Val k={k} v={v} /></em>
                        </div>
                    ))}
                    {list.length > 0 && list.length <= 3 && <div className="lbrow lbrow--empty"><span>Room for more on the board!</span></div>}
                </Panel>
            </div>
            <div className="lbme">
                {acct ? (d && !('e' in d) && d.mine ? <><Icon name="star" tone="sun" /> You: <b>{d.mine.rank ? '#' + d.mine.rank : 'not in the top 50 yet'}</b> · <Val k={k} v={d.mine.v} /></> : <><Icon name="star" tone="sun" /> You: no score here yet</>)
                    : <><Icon name="lock" tone="sun" /> Guests aren't on the leaderboards · <Button size="sm" tone="sun" onClick={() => ui.go('account')}>Make an account</Button></>}
            </div>
        </>
    );
}

export function Leaderboards() {
    return <SubScreen tab="lb"><Body /></SubScreen>;
}
