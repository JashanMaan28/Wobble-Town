// The admin panel's Names tab: new usernames wait here until an admin reads them (src/server/names.ts).
// Approve one and everyone sees that player by their username. Reject one and the account is logged out for
// good, with an apology; "Reject and ban" also bans the device it played on. Any older username can be
// rejected by typing it.

import { useEffect, useState, type FormEvent } from 'react';
import { useStore } from 'zustand';
import type { NameWaiting } from '../../../shared/protocol';
import { Button, Icon, Panel, Spinner, Tag } from '../kit';
import { adminAct, adminStore, loadNames } from './admin';

const ago = (t: number) => { const mn = Math.round(Math.max(0, Date.now() - t) / 60000); return mn < 1 ? 'just now' : mn < 60 ? `${mn} min ago` : mn < 1440 ? `${Math.round(mn / 60)} h ago` : `${Math.round(mn / 1440)} d ago`; };
const BAN_LENGTHS: [number, string][] = [[1440, '1 day'], [10080, '1 week'], [43200, '30 days'], [0, 'Forever']];

function NameRow({ n, online, banMins }: { n: NameWaiting; online: boolean; banMins: number }) {
    const [sure, setSure] = useState<'no' | 'ban' | null>(null);
    return (
        <div className="admrow wk-card wk-card--static" data-name={n.u}>
            <div className="admn">
                <b>@{n.u}</b>
                <span>signed up {ago(n.t)} {online && <Tag tone="leaf"><Icon name="signal" />online</Tag>}</span>
            </div>
            <div className="admb">
                {sure ? <>
                    <span className="sure">{sure === 'ban' ? `Reject @${n.u} and ban their device ${banMins ? '' : 'for good'}?` : `Reject @${n.u}?`}</span>
                    <Button size="sm" tone="berry" onClick={() => { adminAct('nno', { u: n.u, ban: sure === 'ban', mins: banMins }); setSure(null); }}>Yes, reject</Button>
                    <Button size="sm" tone="paper" onClick={() => setSure(null)}>No</Button>
                </> : <>
                    <Button size="sm" tone="leaf" icon="check" onClick={() => adminAct('nok', { u: n.u })}>Approve</Button>
                    <Button size="sm" tone="paper" icon="close" onClick={() => setSure('no')}>Reject</Button>
                    <Button size="sm" tone="berry" icon="ban" onClick={() => setSure('ban')}>Reject and ban</Button>
                </>}
            </div>
        </div>
    );
}

export function AdminNames() {
    const names = useStore(adminStore, (s) => s.names);
    const players = useStore(adminStore, (s) => s.state?.players);
    const [banMins, setBanMins] = useState(10080);
    const [old, setOld] = useState('');
    const [oldSure, setOldSure] = useState(false);
    useEffect(() => { loadNames(); }, []);
    if (!names) return <div className="admnone"><Spinner /></div>;
    const onlineU = new Set((players ?? []).map((p) => p.acct.toLowerCase()));
    const rejectOld = (e: FormEvent) => {
        e.preventDefault();
        if (!old.trim()) return;
        if (!oldSure) { setOldSure(true); return; }
        adminAct('nno', { u: old.trim(), ban: false });
        setOld(''); setOldSure(false);
    };
    return (
        <div className="admnames">
            <Panel ribbon="New usernames" icon="idCard" tone="sky" className="admsec" right={<Tag>{names.length} waiting</Tag>}>
                <p className="wk-muted">
                    Until you approve a username, that player shows up as a Wobbler, stays off the leaderboards and can't send ideas or friend requests.
                    Rejecting logs the account out for good and tells them, kindly, to make a new one. A ban also blocks the device they played on.
                </p>
                <div className="admline admopts">
                    <label>Ban for <select className="wk-input admsel" value={banMins} onChange={(e) => setBanMins(Number(e.currentTarget.value))}>{BAN_LENGTHS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
                </div>
                <div id="admNames">
                    {names.length ? names.map((n) => <NameRow key={n.u} n={n} online={onlineU.has(n.u.toLowerCase())} banMins={banMins} />) : <div className="admnone">No usernames waiting</div>}
                </div>
            </Panel>
            <Panel ribbon="Older usernames" icon="ban" tone="berry" className="admsec">
                <p className="wk-muted">An account from before review started with a username that breaks the rules: reject it here. They're logged out and can't log back in.</p>
                <form className="admline" onSubmit={rejectOld}>
                    <input className="wk-input" maxLength={16} placeholder="Username" value={old} onChange={(e) => { setOld(e.currentTarget.value); setOldSure(false); }} aria-label="Username to reject" autoComplete="off" />
                    <Button type="submit" tone="berry">{oldSure ? `Yes, reject @${old.trim()}` : 'Reject'}</Button>
                    {oldSure && <Button tone="paper" onClick={() => setOldSure(false)}>No</Button>}
                </form>
            </Panel>
        </div>
    );
}
