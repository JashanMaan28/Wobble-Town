// The admin login and panel. Six tabs: Powers (AdminPowers.tsx: fly, noclip, teleports, the free camera, world events,
// Wobux, rooms and the match's cheats), Analytics (AdminAnalytics.tsx), Community (AdminCommunity.tsx: the suggestion
// box, the vote board and the Community Center's ads), Names (AdminNames.tsx: new usernames waiting for a yes or no) and Manage: announce, message of the day, players (go to, bring,
// freeze, launch, respawn, Wobux, a private message, mute, rename, kick, ban), bans, clearing chat, account info and password resets.

import { useState, type FormEvent } from 'react';
import { useStore } from 'zustand';
import { GAMES } from '../../../shared/games';
import type { AdminState } from '../../../shared/protocol';
import { toast } from '../../state/hud';
import { useApp } from '../app';
import { Button, Dialog, Head, Icon, Panel, Screen, Seg, Tag } from '../kit';
import { hopTo } from '../flow';
import { playerPos } from '../social/actions';
import { adminAct, adminLogin, adminStore, closeAdmin, loadBoard, loadNames, loadEvents, loadStats, loadSupport } from './admin';
import { AdminNames } from './AdminNames';
import { AdminAnalytics } from './AdminAnalytics';
import { AdminCommunity } from './AdminCommunity';
import { AdminSupport } from './AdminSupport';
import { AdminEvents } from './AdminEvents';
import { AdminPowers } from './AdminPowers';

type AdminTab = 'powers' | 'manage' | 'names' | 'stats' | 'community' | 'support' | 'events';
/** the tab you were on last time (the panel opens there again) */
let lastTab: AdminTab = 'powers';

const ago = (t: number) => { const mn = Math.round(Math.max(0, Date.now() - t) / 60000); return mn < 1 ? 'just now' : mn < 60 ? `${mn} min ago` : mn < 1440 ? `${Math.round(mn / 60)} h ago` : `${Math.round(mn / 1440)} d ago`; };
const left = (t: number) => { if (!t) return 'for good'; const mn = Math.max(1, Math.round((t - Date.now()) / 60000)); return mn < 60 ? `${mn} min left` : mn < 1440 ? `${Math.round(mn / 60)} h left` : `${Math.round(mn / 1440)} d left`; };
const zone = (z: string) => (z === 'town' ? 'in town' : 'playing ' + (GAMES[z as keyof typeof GAMES]?.name ?? z));

export function AdminLogin() {
    const { msg, busy } = useStore(adminStore, (s) => s);
    const submit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); adminLogin(String(new FormData(e.currentTarget).get('pw') ?? '')); };
    return (
        <Dialog className="admlogin" label="Admin login" title="Admin" icon="shield" tone="grape" onClose={closeAdmin}>
            <p className="wk-muted">Enter the admin password. The server checks it; 5 wrong tries lock it for 10 minutes.</p>
            <form className="wk-col" onSubmit={submit}>
                <input type="text" name="username" autoComplete="username" hidden readOnly value="admin" />
                <input id="admPw" className="wk-input" name="pw" type="password" maxLength={200} autoComplete="current-password" placeholder="Password" autoFocus aria-label="Admin password" />
                <div id="admLoginMsg" className={msg && msg !== 'Checking…' ? 'acmsg err' : 'acmsg'} role="status">{msg}</div>
                <div className="wk-row wk-row--wrap adm-foot">
                    <Button tone="paper" keyHint="Esc" onClick={closeAdmin}>Cancel</Button>
                    <Button type="submit" id="admGo" tone="grape" keyHint="Enter" disabled={busy}>Log in</Button>
                </div>
            </form>
        </Dialog>
    );
}

type P = AdminState['players'][number];

function PlayerRow({ p, opts }: { p: P; opts: { reason: string; muteMins: number; banMins: number; net: boolean } }) {
    const app = useApp();
    const [sure, setSure] = useState<'kick' | 'ban' | null>(null);
    const [renaming, setRenaming] = useState(false);
    const [asking, setAsking] = useState<'wobux' | 'whisper' | 'user' | null>(null);
    const mine = p.id === app.net.id, muted = p.muted > Date.now();
    const goTo = () => {
        const at = p.zone === 'town' ? playerPos(app, p.id) : null;
        if (!at) { toast(`${p.name} is ${zone(p.zone)} right now`); return; }
        closeAdmin(); hopTo(app, at.x + 3, at.y, at.z);
    };
    const bring = () => {
        const me = app.town.me;
        adminAct('bring', { id: p.id, x: me.x, y: me.y + 0.2, z: me.z + 3 });
    };
    return (
        <div className={'admrow wk-card wk-card--static' + (mine ? ' me' : '')} data-player={p.id}>
            <Head av={app.net.avatarOf(p.id)} size={64} />
            <div className="admn">
                <b>{p.name}{mine ? ' (you)' : ''}{p.admin && <Icon name="shield" tone="grape" />}</b>
                <span>@{p.pend ? p.acct : p.user}{p.acct ? '' : ' · guest'} · {zone(p.zone)} {p.pend && <Tag tone="sun"><Icon name="hourglass" />username waiting</Tag>} {muted && <Tag tone="tang"><Icon name="mute" />muted · {left(p.muted)}</Tag>} {p.frozen && <Tag tone="sky"><Icon name="snow" />frozen</Tag>}</span>
            </div>
            {!mine && (asking ? (
                <form className="admb" onSubmit={(e) => {
                    e.preventDefault();
                    const v = String(new FormData(e.currentTarget).get('v') ?? '').trim();
                    if (asking === 'wobux') { const n = Math.trunc(Number(v)); if (n) adminAct('wobux', { id: p.id, n }); else { toast('Type how many (a minus takes them away)'); return; } }
                    else if (asking === 'user') { if (v) adminAct('urename', { u: p.acct, nu: v.slice(0, 16) }); }
                    else if (v) adminAct('whisper', { id: p.id, text: v.slice(0, 200) });
                    setAsking(null);
                }}>
                    <input name="v" className="wk-input" maxLength={asking === 'wobux' ? 10 : asking === 'user' ? 16 : 200} placeholder={asking === 'wobux' ? 'Wobux (like 500 or -100)' : asking === 'user' ? 'New username (locked)' : 'A message only they see'} autoFocus aria-label={asking === 'wobux' ? `Wobux for ${p.name}` : asking === 'user' ? `New username for ${p.acct}` : `Message to ${p.name}`} />
                    <Button type="submit" size="sm" tone="leaf">{asking === 'wobux' ? 'Give' : asking === 'user' ? 'Change' : 'Send'}</Button><Button size="sm" tone="paper" onClick={() => setAsking(null)}>Cancel</Button>
                </form>
            ) : renaming ? (
                <form className="admb" onSubmit={(e) => { e.preventDefault(); const n = String(new FormData(e.currentTarget).get('n') ?? '').trim(); if (n) adminAct('rename', { id: p.id, name: n.slice(0, 20) }); setRenaming(false); }}>
                    <input name="n" className="wk-input" maxLength={20} placeholder="New name" autoFocus aria-label={`New name for ${p.name}`} />
                    <Button type="submit" size="sm" tone="leaf">Save</Button><Button size="sm" tone="paper" onClick={() => setRenaming(false)}>Cancel</Button>
                </form>
            ) : sure ? (
                <div className="admb">
                    <span className="sure">{sure === 'kick' ? `Kick ${p.name}?` : `Ban ${p.name} ${opts.banMins ? '' : 'for good'}${opts.net ? ' and their network' : ''}?`}</span>
                    <Button size="sm" tone="berry" onClick={() => { if (sure === 'kick') adminAct('kick', { id: p.id, reason: opts.reason }); else adminAct('ban', { id: p.id, mins: opts.banMins, net: opts.net, reason: opts.reason }); setSure(null); }}>Yes, {sure}</Button>
                    <Button size="sm" tone="paper" onClick={() => setSure(null)}>No</Button>
                </div>
            ) : (
                <div className="admb">
                    <Button size="sm" tone="sky" onClick={goTo} title="Hop over to them">Go to</Button>
                    <Button size="sm" onClick={bring} title="Bring them to you (town only)">Bring</Button>
                    {muted ? <Button size="sm" tone="leaf" onClick={() => adminAct('unmute', { id: p.id })}>Unmute</Button> : <Button size="sm" tone="tang" onClick={() => adminAct('mute', { id: p.id, mins: opts.muteMins })} title="Mute for the time picked above">Mute</Button>}
                    {p.frozen ? <Button size="sm" tone="leaf" icon="fire" onClick={() => adminAct('freeze', { id: p.id, on: false })}>Unfreeze</Button> : <Button size="sm" tone="sky" icon="snow" onClick={() => adminAct('freeze', { id: p.id, on: true })} title="They can't move until you unfreeze them">Freeze</Button>}
                    <Button size="sm" icon="rocket" onClick={() => adminAct('launch', { id: p.id })} title="Throw them into the air (town only)">Launch</Button>
                    <Button size="sm" icon="reset" onClick={() => adminAct('slay', { id: p.id })} title="Make them fall apart and respawn (town only)">Respawn</Button>
                    {p.acct && <Button size="sm" tone="leaf" icon="coins" onClick={() => setAsking('wobux')}>Wobux</Button>}
                    <Button size="sm" icon="envelope" onClick={() => setAsking('whisper')} title="A message that pops up only on their screen">Message</Button>
                    <Button size="sm" onClick={() => setRenaming(true)} title={p.acct ? 'Change the name over their head (locked, so they can\'t change it back)' : 'Change their name for this visit'}>Rename</Button>
                    {p.acct && <Button size="sm" tone="sky" icon="idCard" onClick={() => setAsking('user')} title="Give them a new username (locked, so they can't change it back)">Username</Button>}
                    <Button size="sm" tone="berry" onClick={() => setSure('kick')}>Kick</Button>
                    <Button size="sm" tone="berry" onClick={() => setSure('ban')}>Ban</Button>
                </div>
            ))}
        </div>
    );
}

export function AdminPanel() {
    const S = useStore(adminStore, (s) => s.state);
    const note = useStore(adminStore, (s) => s.note);
    const waiting = useStore(adminStore, (s) => s.names?.length ?? 0);
    const tickets = useStore(adminStore, (s) => s.sup?.tickets.filter((t) => t.status === 'open').length ?? 0);
    const [ann, setAnn] = useState('');
    const [secs, setSecs] = useState(8);
    const [motd, setMotd] = useState<string | null>(null);
    const [reason, setReason] = useState('');
    const [muteMins, setMuteMins] = useState(10);
    const [banMins, setBanMins] = useState(1440);
    const [banNet, setBanNet] = useState(false);
    const [acU, setAcU] = useState('');
    const [acP, setAcP] = useState('');
    const [clearSure, setClearSure] = useState(false);
    const [tab, setTabNow] = useState<AdminTab>(lastTab);
    const setTab = (t: AdminTab) => { lastTab = t; setTabNow(t); };
    const motdText = motd ?? S?.motd ?? '';
    const opts = { reason: reason.trim().slice(0, 120), muteMins, banMins, net: banNet };
    const foot = (
        <>
            {clearSure ? <>
                <Button tone="berry" onClick={() => { adminAct('clear'); setClearSure(false); }}>Yes, clear everyone's chat</Button>
                <Button tone="paper" onClick={() => setClearSure(false)}>No</Button>
            </> : <Button tone="paper" icon="broom" onClick={() => setClearSure(true)}>Clear everyone's chat</Button>}
            <Button tone="sky" icon="refresh" onClick={() => (tab === 'stats' ? loadStats() : tab === 'community' ? loadBoard() : tab === 'names' ? loadNames() : tab === 'support' ? loadSupport() : tab === 'events' ? loadEvents() : adminAct('state'))}>Refresh</Button>
            <Button id="admOut" tone="berry" icon="logout" onClick={() => adminAct('logout')}>Log out</Button>
        </>
    );
    return (
        <Screen className="admpanel" label="Admin panel" title="Admin" icon="shield" onBack={closeAdmin} backLabel="Close" foot={foot}>
            <div className="admtabs">
                <Seg label="Admin section" value={tab} onChange={setTab} options={[{ value: 'powers', label: <><Icon name="bolt" /> Powers</> }, { value: 'manage', label: <><Icon name="shield" /> Manage</> }, { value: 'names', label: <><Icon name="idCard" /> Names{waiting ? ` (${waiting})` : ''}</> }, { value: 'community', label: <><Icon name="house" /> Community</> }, { value: 'support', label: <><Icon name="handHeart" /> Supporters{tickets ? ` (${tickets})` : ''}</> }, { value: 'events', label: <><Icon name="calendar" /> Events</> }, { value: 'stats', label: <><Icon name="ranking" /> Analytics</> }]} />
            </div>
            {note && tab === 'powers' && <p className="admnote wk-note wk-note--grape" role="status"><Icon name="shield" tone="grape" />{note}</p>}
            {tab === 'powers' ? <AdminPowers /> : tab === 'names' ? <AdminNames /> : tab === 'stats' ? <AdminAnalytics /> : tab === 'community' ? <AdminCommunity /> : tab === 'support' ? <AdminSupport /> : tab === 'events' ? <AdminEvents /> : <>
            {note && <p className="admnote wk-note wk-note--grape" role="status"><Icon name="shield" tone="grape" />{note}</p>}
            <div className="admgrid">
                <Panel ribbon="Announcement" icon="megaphone" tone="grape" className="admsec">
                    <p className="wk-muted">A big banner on everyone's screen, and a line in chat.</p>
                    <form className="admline" onSubmit={(e) => { e.preventDefault(); if (ann.trim()) { adminAct('announce', { text: ann.trim(), secs }); setAnn(''); } }}>
                        <input id="admAnn" className="wk-input" maxLength={240} placeholder="Server restarting in 5 minutes!" value={ann} onChange={(e) => setAnn(e.currentTarget.value)} aria-label="Announcement" />
                        <select className="wk-input admsel" value={secs} onChange={(e) => setSecs(Number(e.currentTarget.value))} aria-label="How long">{[5, 8, 15, 30].map((s) => <option key={s} value={s}>{s} s</option>)}</select>
                        <Button type="submit" id="admAnnGo" tone="grape">Send</Button>
                    </form>
                </Panel>
                <Panel ribbon="Message of the day" icon="pin" tone="sun" className="admsec">
                    <p className="wk-muted">Shown to everyone when they connect.</p>
                    <form className="admline" onSubmit={(e) => { e.preventDefault(); adminAct('motd', { text: motdText.trim() }); setMotd(null); }}>
                        <input id="admMotd" className="wk-input" maxLength={240} placeholder="Welcome to Wobble Town! Be nice :)" value={motdText} onChange={(e) => setMotd(e.currentTarget.value)} aria-label="Message of the day" />
                        <Button type="submit" tone="sun">Save</Button>
                        <Button tone="paper" onClick={() => { setMotd(null); adminAct('motd', { text: '' }); }}>Clear</Button>
                    </form>
                </Panel>
            </div>
            <Panel ribbon="Players" icon="people" tone="sky" className="admsec" right={S ? <span className="wk-tag">{S.players.length} online</span> : undefined}>
                <div className="admline admopts">
                    <input className="wk-input" maxLength={120} placeholder="Reason (shown to them when kicked or banned)" value={reason} onChange={(e) => setReason(e.currentTarget.value)} aria-label="Reason" />
                    <label>Mute <select className="wk-input admsel" value={muteMins} onChange={(e) => setMuteMins(Number(e.currentTarget.value))}>{[[5, '5 min'], [10, '10 min'], [30, '30 min'], [120, '2 h'], [1440, '1 day']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
                    <label>Ban <select className="wk-input admsel" value={banMins} onChange={(e) => setBanMins(Number(e.currentTarget.value))}>{[[60, '1 hour'], [1440, '1 day'], [10080, '1 week'], [0, 'Forever']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
                    <label className="admcheck" title="Also blocks everyone else on the same internet connection, like a whole school"><input type="checkbox" checked={banNet} onChange={(e) => setBanNet(e.currentTarget.checked)} /> ban the network too</label>
                </div>
                <div id="admPlayers">{S?.players.length ? S.players.map((p) => <PlayerRow key={p.id} p={p} opts={opts} />) : <div className="admnone">Nobody is online</div>}</div>
            </Panel>
            <div className="admgrid">
                <Panel ribbon="Bans" icon="ban" tone="berry" className="admsec">
                    <div id="admBans">
                        {S?.bans.filter((b) => !b.kick).map((b) => (
                            <div key={b.k} className="admrow wk-card wk-card--static">
                                <div className="admn"><b>{b.name || 'Player'}</b><span>{left(b.until)} · banned {ago(b.at)}{b.net ? ' · whole network' : ''}{b.reason ? ' · ' + b.reason : ''}</span></div>
                                <div className="admb"><Button size="sm" tone="leaf" onClick={() => adminAct('unban', { k: b.k })}>Unban</Button></div>
                            </div>
                        ))}
                        {!S?.bans.some((b) => !b.kick) && <div className="admnone">No bans</div>}
                    </div>
                </Panel>
                <Panel ribbon="Accounts" icon="key" tone="tang" className="admsec">
                    <p className="wk-muted">Look one up, or set a new password for someone who's locked out.</p>
                    <div className="admline">
                        <input className="wk-input" maxLength={16} placeholder="Username" value={acU} onChange={(e) => setAcU(e.currentTarget.value)} aria-label="Username" autoComplete="off" />
                        <input className="wk-input" type="password" maxLength={72} placeholder="New password (6+)" value={acP} onChange={(e) => setAcP(e.currentTarget.value)} aria-label="New password" autoComplete="new-password" />
                        <Button tone="paper" onClick={() => { if (acU.trim()) adminAct('ainfo', { u: acU.trim() }); }}>Info</Button>
                        <Button tone="tang" onClick={() => { if (!acU.trim() || acP.length < 6) { toast('Username, and a password of 6+ characters'); return; } adminAct('apw', { u: acU.trim(), p: acP }); setAcP(''); }}>Set password</Button>
                    </div>
                </Panel>
            </div>
            </>}
        </Screen>
    );
}
