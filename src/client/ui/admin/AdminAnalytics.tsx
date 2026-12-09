// The admin panel's Analytics tab: who's on now, today, all-time totals (visits, players, records), the last
// days, where players come from and on what, games, the free-plan budget, TURN and accounts. The server sends
// everything in one message (AdminStats); this only draws it.
//
// Charts are plain HTML bars in one hue (every chart has one series, so no legend): each bar shows
// its value on hover or keyboard focus, and reads it out to screen readers.

import { useEffect, useMemo, useState } from 'react';
import { useStore } from 'zustand';
import { GAMES } from '../../../shared/games';
import type { AdminStats, DayStats } from '../../../shared/protocol';
import { Bar, Chips, Note, Panel, Seg, Spinner, Tag } from '../kit';
import { adminStore, loadStats } from './admin';

/** Cloudflare's free plan: requests a day for Durable Objects (20 WebSocket messages count as one) */
const FREE_REQUESTS = 100_000;
/** refresh while the tab is open */
const EVERY_MS = 30_000;

const fmt = (n: number) => n.toLocaleString();
const dayLabel = (day: string) => new Date(day + 'T00:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const ago = (t: number, now: number) => { const mn = Math.round(Math.max(0, now - t) / 60000); return mn < 1 ? 'just now' : mn < 60 ? `${mn} min ago` : `${Math.round(mn / 60)} h ago`; };
const gameName = (g: string) => (g === 'town' ? 'Town' : GAMES[g as keyof typeof GAMES]?.name ?? g);
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
const dateLabel = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
/** a length of time, short: 45 s, 12 min, 3.5 h */
const dur = (secs: number) => (secs < 60 ? `${Math.round(secs)} s` : secs < 3600 ? `${Math.round(secs / 60)} min` : `${Math.round(secs / 360) / 10} h`);
/** visits per player, written out: 1 visit, 2.5 visits */
const each = (n: number) => { const r = Math.round(n * 10) / 10; return `${r} visit${r === 1 ? '' : 's'}`; };
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '–');
const hours = (secs: number) => Math.round(secs / 360) / 10;
let regions: Intl.DisplayNames | null | undefined;
/** a country's name from its two-letter code */
const countryName = (cc: string): string => {
    if (!cc) return 'Unknown';
    if (regions === undefined) { try { regions = new Intl.DisplayNames(undefined, { type: 'region' }); } catch { regions = null; } }
    try { return regions?.of(cc) ?? cc; } catch { return cc; }
};
/** what Cloudflare counts as Durable Object requests: messages / 20, plus each connection */
const requests = (d: DayStats) => Math.ceil(d.msgs / 20) + d.joins;

interface Point { label: string; tip: string; v: number }

/** vertical bars, one per point, with sparse labels under them */
function Columns({ points, name }: { points: Point[]; name: string }) {
    const [hot, setHot] = useState<number | null>(null);
    const max = Math.max(1, ...points.map((p) => p.v));
    // labels under some bars only: about 7 on a wide screen, about 4 on a phone (the rest are hidden there)
    const every = Math.max(1, Math.ceil(points.length / 7)), few = Math.max(1, Math.ceil(points.length / 4));
    return (
        <figure className="admchart" aria-label={name}>
            <div className="admchart__max" aria-hidden="true">{fmt(max)}</div>
            <div className="admchart__plot" onMouseLeave={() => setHot(null)}>
                {points.map((p, i) => (
                    <div key={i} className={'admchart__col' + (hot === i ? ' is-hot' : '')} tabIndex={0} role="img" aria-label={`${p.tip}: ${fmt(p.v)}`}
                        onMouseEnter={() => setHot(i)} onFocus={() => setHot(i)} onBlur={() => setHot(null)}>
                        <i style={{ height: `${(p.v / max) * 100}%` }} className={p.v ? '' : 'is-zero'} />
                    </div>
                ))}
                {hot !== null && points[hot] && (
                    <div className="admchart__tip" style={{ left: `${((hot + 0.5) / points.length) * 100}%` }} aria-hidden="true">
                        <b>{fmt(points[hot].v)}</b><span>{points[hot].tip}</span>
                    </div>
                )}
            </div>
            <div className="admchart__x" aria-hidden="true">
                {points.map((p, i) => {
                    const last = i === points.length - 1, show = i % every === 0 || last;
                    return <span key={i} className={show && !last && (i % few !== 0 || points.length - 1 - i < few) ? 'is-minor' : undefined}>{show && <em>{p.label}</em>}</span>;
                })}
            </div>
        </figure>
    );
}

/** horizontal bars with the name and value written out */
function Rows({ rows, empty }: { rows: { name: string; v: number; text?: string; note?: string }[]; empty: string }) {
    const max = Math.max(1, ...rows.map((r) => r.v));
    if (!rows.some((r) => r.v > 0)) return <div className="admnone">{empty}</div>;
    return (
        <div className="admrows">
            {rows.map((r) => (
                <div key={r.name} className="admrows__row">
                    <span className="admrows__name">{r.name}</span>
                    <span className="admrows__track" aria-hidden="true"><i style={{ width: `${(r.v / max) * 100}%` }} /></span>
                    <span className="admrows__v">{r.text ?? fmt(r.v)}{r.note && <small> · {r.note}</small>}</span>
                </div>
            ))}
        </div>
    );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
    return <div className="admtile wk-card wk-card--static"><span>{label}</span><b>{value}</b>{sub && <small>{sub}</small>}</div>;
}

type Metric = 'visits' | 'players' | 'newPlayers' | 'peak' | 'time' | 'matches' | 'chat' | 'requests' | 'signups';

function Days({ S }: { S: AdminStats }) {
    const [metric, setMetric] = useState<Metric>('visits');
    const [range, setRange] = useState<7 | 14 | 30>(14);
    const points = useMemo<Point[]>(() => {
        if (metric === 'signups') {
            const list = S.accounts?.newByDay ?? [];
            return list.slice(-Math.min(range, list.length)).map((d) => ({ label: dayLabel(d.day), tip: `New accounts, ${dayLabel(d.day)}`, v: d.n }));
        }
        const what = {
            visits: 'Visits', players: 'Different players', newPlayers: 'New players', peak: 'Most online at once', time: 'Hours played',
            matches: 'Matches started', chat: 'Chat messages', requests: 'Requests (estimate)',
        }[metric];
        const value = (s: DayStats): number => {
            switch (metric) {
                case 'visits': return s.visits;
                case 'players': return s.players;
                case 'newPlayers': return s.newPlayers;
                case 'peak': return s.peak;
                case 'time': return hours(s.playSecs);
                case 'matches': return sum(s.matches);
                case 'chat': return s.chat;
                default: return requests(s);
            }
        };
        return S.days.slice(-range).map(({ day, s }) => ({ label: dayLabel(day), tip: `${what}, ${dayLabel(day)}`, v: value(s) }));
    }, [S, metric, range]);
    return (
        <Panel ribbon="Day by day" icon="ranking" tone="sky" className="admsec">
            <div className="admline">
                <Seg label="How many days" value={range} onChange={setRange} options={[{ value: 7, label: '7 d' }, { value: 14, label: '14 d' }, { value: 30, label: '30 d' }]} />
            </div>
            <Chips label="What to show" value={metric} onChange={setMetric} options={[
                { value: 'visits', label: 'Visits' }, { value: 'players', label: 'Players' }, { value: 'newPlayers', label: 'New players' },
                { value: 'peak', label: 'Most online' }, { value: 'time', label: 'Hours played' }, { value: 'matches', label: 'Matches' },
                { value: 'chat', label: 'Chat' }, { value: 'signups', label: 'New accounts', title: 'At most 14 days' }, { value: 'requests', label: 'Requests' },
            ]} />
            <Columns points={points} name="Day by day" />
            <p className="wk-muted admsmall">
                Days are UTC. A visit starts when someone connects who wasn't on in the last 30 minutes. Players are counted once a day per device
                or account. Visits, new players, hours played and chat were added on {dayLabel(S.all.exactFrom)}, so earlier days show none.
            </p>
        </Panel>
    );
}

function Hours({ S }: { S: AdminStats }) {
    const points = useMemo<Point[]>(() => {
        const byDay = new Map(S.days.map((d) => [d.day, d.s]));
        const out: Point[] = [];
        for (let i = 23; i >= 0; i--) {
            const t = S.now - i * 3_600_000, d = new Date(t);
            const v = byDay.get(d.toISOString().slice(0, 10))?.hours[d.getUTCHours()] ?? 0;
            const label = d.toLocaleTimeString(undefined, { hour: 'numeric' });
            out.push({ label, tip: `Most online, ${label}${i === 0 ? ' (this hour)' : ''}`, v });
        }
        return out;
    }, [S]);
    return (
        <Panel ribbon="Last 24 hours" icon="clock" tone="grape" className="admsec">
            <Columns points={points} name="Most players online in each hour, last 24 hours" />
            <p className="wk-muted admsmall">The most players online at once in each hour, in your time.</p>
        </Panel>
    );
}

function AllTime({ S }: { S: AdminStats }) {
    const A = S.all, V = S.visitors, estimated = A.since < A.exactFrom;
    return (
        <Panel ribbon="All time" icon="crown" tone="sun" className="admsec">
            <div className="admtiles admtiles--sm">
                <Tile label="Total visits" value={fmt(A.visits)} sub={`since ${dayLabel(A.since)}`} />
                <Tile label="Different players" value={V ? fmt(V.total) : '–'} sub={V?.total ? `${each(V.visits / V.total)} each` : 'devices that visited'} />
                <Tile label="Returning players" value={V ? fmt(V.returning) : '–'} sub="came on 2+ different days" />
                <Tile label="Record online" value={fmt(A.peak)} sub={A.peakAt ? dateLabel(A.peakAt) : undefined} />
                <Tile label="Matches played" value={fmt(A.matches)} />
                <Tile label="Hours played" value={fmt(hours(A.playSecs))} />
                <Tile label="Average visit" value={V?.visits ? dur(V.secs / V.visits) : '–'} sub="time connected" />
                <Tile label="Chat messages" value={fmt(A.chat)} />
            </div>
            <p className="wk-muted admsmall">
                {estimated
                    ? `Before ${dayLabel(A.exactFrom)}, visits are estimated as one per player per day. Different and returning players, hours and chat are counted from then on.`
                    : `Counting since ${dayLabel(A.since)}.`}
                {!V && ' The players database didn\'t answer, so player totals are missing.'}
            </p>
        </Panel>
    );
}

/** where players come from and what they play on, over the days shown in the chart's longest range */
function Players({ S }: { S: AdminStats }) {
    const days = S.days.slice(-30), V = S.visitors;
    const visits = days.reduce((n, d) => n + d.s.visits, 0), mobile = days.reduce((n, d) => n + d.s.mobile, 0);
    const countries: Record<string, number> = {};
    for (const d of days) for (const [c, n] of Object.entries(d.s.countries)) countries[c] = (countries[c] ?? 0) + n;
    const top = Object.entries(countries).sort((a, b) => b[1] - a[1]);
    const shown = top.slice(0, 8), rest = top.slice(8).reduce((n, [, v]) => n + v, 0);
    const countryRows = shown.map(([c, v]) => ({ name: countryName(c), v, note: pct(v, visits) }));
    if (rest) countryRows.push({ name: 'Everywhere else', v: rest, note: pct(rest, visits) });
    return (
        <Panel ribbon="Players" icon="friends" tone="leaf" className="admsec">
            {V && (
                <div className="admtiles admtiles--sm admtiles--2">
                    <Tile label="Today" value={fmt(V.active1d)} sub="played in the last 24 h" />
                    <Tile label="This week" value={fmt(V.active7d)} />
                    <Tile label="This month" value={fmt(V.active30d)} />
                    <Tile label="Came back" value={pct(V.cameBack, V.newRecent)} sub={`of ${fmt(V.newRecent)} new in the last 30 days`} />
                </div>
            )}
            <h4 className="admh">Devices, last 30 days</h4>
            <Rows rows={[
                { name: 'Computer', v: visits - mobile, note: pct(visits - mobile, visits) },
                { name: 'Phone or tablet', v: mobile, note: pct(mobile, visits) },
            ]} empty="No visits yet" />
            <h4 className="admh">Countries, last 30 days</h4>
            <Rows rows={countryRows} empty="No visits yet" />
        </Panel>
    );
}

type Span = 1 | 7 | 30 | 'all';

/** where players' time goes: walking around town, waiting in game lobbies, playing matches, watching them */
function Time({ S }: { S: AdminStats }) {
    const [span, setSpan] = useState<Span>(7);
    const where = useMemo(() => {
        if (span === 'all') return S.all.where;
        const out: Record<string, number> = {};
        for (const d of S.days.slice(-span)) for (const [k, v] of Object.entries(d.s.where)) out[k] = (out[k] ?? 0) + v;
        return out;
    }, [S, span]);
    const kinds = { town: 0, lobby: 0, play: 0, watch: 0 }, games: Record<string, { lobby: number; play: number; watch: number }> = {};
    for (const [k, v] of Object.entries(where)) {
        if (k === 'town') { kinds.town += v; continue; }
        const [kind, g] = k.split(':') as ['lobby' | 'play' | 'watch', string];
        if (!(kind in kinds) || !g) continue;
        kinds[kind] += v;
        const t = (games[g] ??= { lobby: 0, play: 0, watch: 0 }); t[kind] += v;
    }
    const total = kinds.town + kinds.lobby + kinds.play + kinds.watch;
    const row = (name: string, v: number) => ({ name, v, text: dur(v), note: pct(v, total) });
    const byGame = Object.entries(games).map(([g, t]) => {
        const all = t.lobby + t.play + t.watch;
        const parts = [`${dur(t.play)} playing`, `${dur(t.lobby)} in the lobby`, ...(t.watch ? [`${dur(t.watch)} watching`] : [])];
        return { name: gameName(g), v: all, text: dur(all), note: parts.join(' · ') };
    }).sort((a, b) => b.v - a.v);
    return (
        <Panel ribbon="Where time goes" icon="clock" tone="sky" className="admsec">
            <div className="admline">
                <Seg label="When" value={span} onChange={setSpan} options={[{ value: 1, label: 'Today' }, { value: 7, label: '7 d' }, { value: 30, label: '30 d' }, { value: 'all', label: 'All time' }]} />
            </div>
            <h4 className="admh">{total ? `${dur(total)} in all` : 'Time spent'}</h4>
            <Rows rows={[row('In town', kinds.town), row('In game lobbies', kinds.lobby), row('In matches', kinds.play), row('Watching', kinds.watch)]} empty="Nothing counted yet" />
            <h4 className="admh">By game (lobby, matches and watching)</h4>
            <Rows rows={byGame} empty="Nobody has played a game yet" />
            <p className="wk-muted admsmall">Time is counted when someone moves on or leaves, and for everyone online when this tab refreshes. Counting started on {dayLabel(S.all.exactFrom)}.</p>
        </Panel>
    );
}

function Games({ S, range }: { S: AdminStats; range: number }) {
    const days = S.days.slice(-range), ids = Object.keys(GAMES);
    const rows = ids.map((g) => ({ name: gameName(g), v: days.reduce((n, d) => n + (d.s.matches[g] ?? 0), 0), note: S.zones[g] ? `${S.zones[g]} playing now` : undefined }))
        .sort((a, b) => b.v - a.v);
    const wins = S.accounts ? ids.map((g) => ({ name: gameName(g), v: S.accounts!.winsByGame[g] ?? 0 })).sort((a, b) => b.v - a.v) : [];
    return (
        <Panel ribbon="Games" icon="games" tone="tang" className="admsec">
            <h4 className="admh">Matches started, last {range} days</h4>
            <Rows rows={rows} empty="No matches yet" />
            {S.accounts && <>
                <h4 className="admh">Wins by players with accounts, all time</h4>
                <Rows rows={wins} empty="No wins yet" />
            </>}
        </Panel>
    );
}

function Budget({ S }: { S: AdminStats }) {
    const today = S.days.at(-1)!.s, used = requests(today), share = used / FREE_REQUESTS;
    return (
        <Panel ribbon="Free-plan budget today" icon="bolt" tone="sun" className="admsec">
            <div className="admmeter">
                <Bar value={share} tone={share > 0.8 ? 'berry' : share > 0.5 ? 'tang' : 'sky'} label="Requests used today" />
                <b>{fmt(used)} of {fmt(FREE_REQUESTS)} requests ({Math.round(share * 1000) / 10}%)</b>
            </div>
            <p className="wk-muted admsmall">
                {fmt(today.msgs)} messages from players (Cloudflare counts 20 as one request) and {fmt(today.joins)} connections.
                {today.relay > 0 && ` ${fmt(today.relay)} match messages went through the server because two players couldn't connect directly.`}
                {' '}Account requests (logins, saves, leaderboards) aren't counted here. Resets at 00:00 UTC.
            </p>
        </Panel>
    );
}

function Turn({ S }: { S: AdminStats }) {
    const T = S.turn;
    const usage = T.gb !== null && T.limit ? (
        <div className="admmeter">
            <Bar value={T.gb / T.limit} tone={T.gb >= T.limit ? 'berry' : T.gb / T.limit > 0.8 ? 'tang' : 'sky'} label="TURN used this month" />
            <b>{Math.round(T.gb * 100) / 100} GB of {fmt(T.limit)} GB this month</b>
            <small className="wk-muted">read {ago(T.at, S.now)}</small>
        </div>
    ) : null;
    return (
        <Panel ribbon="TURN relay" icon="globe" tone="leaf" className="admsec"
            right={<Tag tone={T.on ? 'leaf' : T.key ? 'berry' : 'sun'}>{T.on ? 'On' : T.key ? 'Off' : 'Not set up'}</Tag>}>
            {T.missing.length > 0 && (
                <Note icon="warning" tone="sun">
                    Missing secret{T.missing.length > 1 ? 's' : ''}: {T.missing.map((m, i) => <span key={m}>{i ? ', ' : ''}<code>{m}</code></span>)}.
                    {!T.key && ' Without the TURN key, players whose networks block direct links go through the server instead.'}
                    {T.key && !T.counting && ' Without these, the monthly limit is off and usage isn\'t shown.'}
                </Note>
            )}
            {T.error && <Note icon="warning" tone="berry">{T.error}</Note>}
            {usage ?? (T.counting && !T.error ? <p className="wk-muted">No reading yet.</p> : null)}
            {T.counting && T.gb !== null && T.limit && T.gb >= T.limit && <p className="wk-muted admsmall">TURN is off until next month so it stays free.</p>}
        </Panel>
    );
}

function Accounts({ S }: { S: AdminStats }) {
    const A = S.accounts;
    if (!A) return <Panel ribbon="Accounts" icon="account" tone="berry" className="admsec"><Note icon="warning" tone="berry">The accounts database didn't answer.</Note></Panel>;
    return (
        <Panel ribbon="Accounts" icon="account" tone="berry" className="admsec">
            <div className="admtiles admtiles--sm">
                <Tile label="Accounts" value={fmt(A.total)} />
                <Tile label="New this week" value={fmt(A.newByDay.slice(-7).reduce((n, d) => n + d.n, 0))} />
                <Tile label="Seen today" value={fmt(A.active1d)} />
                <Tile label="Seen this week" value={fmt(A.active7d)} />
                <Tile label="Seen in 30 days" value={fmt(A.active30d)} />
                <Tile label="Logged in" value={fmt(A.logins)} sub="logins that still work" />
                <Tile label="Hours played" value={fmt(A.hours)} sub="by players with accounts" />
            </div>
            <h4 className="admh">Most hours played</h4>
            <Rows rows={A.top.map((t) => ({ name: t.u, v: t.hours }))} empty="Nobody yet" />
        </Panel>
    );
}

export function AdminAnalytics() {
    const S = useStore(adminStore, (s) => s.stats);
    useEffect(() => { loadStats(); const t = setInterval(loadStats, EVERY_MS); return () => clearInterval(t); }, []);
    if (!S) return <div className="admload"><Spinner /> Loading the numbers…</div>;
    const today = S.days.at(-1)!.s, week = S.days.slice(-7);
    const weekVisits = week.reduce((n, d) => n + d.s.visits, 0);
    const where = Object.entries(S.zones).sort((a, b) => b[1] - a[1]).map(([z, n]) => `${n} ${z === 'town' ? 'in town' : 'in ' + gameName(z)}`).join(' · ');
    return (
        <div className="admstats">
            <div className="admtiles">
                <Tile label="Online now" value={fmt(S.online)} sub={where || 'nobody'} />
                <Tile label="Most online today" value={fmt(today.peak)} />
                <Tile label="Visits today" value={fmt(today.visits)} sub={`${fmt(today.newPlayers)} new · ${fmt(weekVisits)} this week`} />
                <Tile label="Players today" value={fmt(today.players)} sub={`${fmt(today.accounts)} with accounts`} />
                <Tile label="Average visit" value={today.visits ? dur(today.playSecs / today.visits) : '–'} sub={`${dur(today.playSecs)} played today`} />
                <Tile label="Matches today" value={fmt(sum(today.matches))} sub={`${fmt(week.reduce((n, d) => n + sum(d.s.matches), 0))} this week`} />
            </div>
            <AllTime S={S} />
            <Days S={S} />
            <div className="admgrid">
                <Time S={S} />
                <Games S={S} range={30} />
            </div>
            <div className="admgrid">
                <Players S={S} />
                <Hours S={S} />
            </div>
            <div className="admgrid">
                <Budget S={S} />
                <Turn S={S} />
            </div>
            <Accounts S={S} />
            <p className="wk-muted admsmall">Updated {ago(S.now, Date.now())} · refreshes every 30 seconds while this tab is open.</p>
        </div>
    );
}
