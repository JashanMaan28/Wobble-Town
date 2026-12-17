// The admin panel's Events tab: town events (title, a few lines about it, when it starts and ends) that the hologram
// over the Community Center shows with a countdown, taking turns with the New Server Fund; and Wobux for everyone:
// paying everyone online, and a Wobux rain (coins falling all over town for the players to grab). The server checks it all
// (world.ts: 'tev', 'payall', 'rain').

import { useEffect, useState, type FormEvent } from 'react';
import { useStore } from 'zustand';
import { EVENT_DESC_MAX, EVENT_TITLE_MAX, PAY_ALL_MAX, RAIN_MAX_SECS, RAIN_MAX_TOTAL, RAIN_MIN_SECS, RAIN_MIN_TOTAL, eventClock, type TownEvent } from '../../../shared/townEvents';
import { Button, Panel, Spinner, Switch, Tag, cx } from '../kit';
import { adminAct, adminStore, loadEvents } from './admin';
import { useApp } from '../app';
import { liveStore } from '../../state/townLive';
import { supportStore } from '../../state/support';
import { FundGoal } from './AdminSupport';
import './events.css';

const pad = (n: number): string => String(n).padStart(2, '0');
/** a day and time for the date and time inputs (this browser's time, like the rest of the panel) */
const dayOf = (ms: number): string => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const timeOf = (ms: number): string => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const msOf = (day: string, time: string): number => (day && time ? new Date(`${day}T${time}:00`).getTime() : NaN);
const when = (ms: number): string => new Date(ms).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function EventForm({ edit, done }: { edit: TownEvent | null; done: () => void }) {
    const now = Date.now();
    const [title, setTitle] = useState(edit?.title ?? '');
    const [desc, setDesc] = useState(edit?.desc ?? '');
    const [endDay, setEndDay] = useState(dayOf(edit?.end ?? now + 86_400_000));
    const [endTime, setEndTime] = useState(edit ? timeOf(edit.end) : '18:00');
    const [later, setLater] = useState(!!edit && edit.start > now);
    const [startDay, setStartDay] = useState(dayOf(edit && edit.start > now ? edit.start : now));
    const [startTime, setStartTime] = useState(edit && edit.start > now ? timeOf(edit.start) : timeOf(now + 3_600_000));
    const end = msOf(endDay, endTime), start = later ? msOf(startDay, startTime) : 0;
    const why = !title.trim() ? 'Give it a title' : !(end > now) ? 'It has to end after now'
        : later && !(start < end) ? 'It has to start before it ends' : '';
    const save = (e: FormEvent) => {
        e.preventDefault();
        if (why) return;
        adminAct('tev', { k: 'save', ...(edit ? { id: edit.id } : {}), title: title.trim(), desc: desc.trim(), end, start: later ? start : (edit && edit.start <= now ? edit.start : 0) });
        if (!edit) { setTitle(''); setDesc(''); }
        done();
    };
    return (
        <form className="admsup__form admev__form" onSubmit={save}>
            <label className="wt-field"><span className="wt-field__label">Title</span>
                <input id="admEvTitle" className="wk-input" maxLength={EVENT_TITLE_MAX} placeholder="e.g. Double Wobux Weekend" value={title} onChange={(e) => setTitle(e.currentTarget.value)} /></label>
            <label className="wt-field"><span className="wt-field__label">Description <small>{desc.length}/{EVENT_DESC_MAX}</small></span>
                <textarea id="admEvDesc" className="wk-input admev__desc" maxLength={EVENT_DESC_MAX} rows={3} placeholder="What's happening, and what players should do" value={desc} onChange={(e) => setDesc(e.currentTarget.value)} /></label>
            <div className="admsup__row">
                <label className="wt-field"><span className="wt-field__label">Ends on</span><input className="wk-input" type="date" value={endDay} min={dayOf(now)} onChange={(e) => setEndDay(e.currentTarget.value)} /></label>
                <label className="wt-field"><span className="wt-field__label">At</span><input className="wk-input" type="time" value={endTime} onChange={(e) => setEndTime(e.currentTarget.value)} /></label>
            </div>
            <div className="admsup__gift"><Switch on={later} onChange={setLater} label="Starts later" /><span>It starts later (until then the hologram counts down to the start)</span></div>
            {later && (
                <div className="admsup__row">
                    <label className="wt-field"><span className="wt-field__label">Starts on</span><input className="wk-input" type="date" value={startDay} min={dayOf(now)} onChange={(e) => setStartDay(e.currentTarget.value)} /></label>
                    <label className="wt-field"><span className="wt-field__label">At</span><input className="wk-input" type="time" value={startTime} onChange={(e) => setStartTime(e.currentTarget.value)} /></label>
                </div>
            )}
            <div className="admev__btns">
                <Button type="submit" tone="grape" icon={edit ? 'check' : 'plus'} disabled={!!why}>{why || (edit ? 'Save changes' : 'Add event')}</Button>
                {edit && <Button tone="paper" onClick={done}>Cancel</Button>}
            </div>
        </form>
    );
}

function EventsPanel({ list }: { list: TownEvent[] }) {
    const [edit, setEdit] = useState<TownEvent | null>(null);
    const [sure, setSure] = useState(0);
    const [, tick] = useState(0);
    useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
    const now = Date.now();
    return (
        <Panel ribbon="Town events" icon="calendar" tone="grape" className="admsec" right={<Tag>{list.length}</Tag>}>
            <p className="wk-muted">The hologram over the Community Center takes turns showing each event (with a countdown) and the New Server Fund. Events go away by themselves once they end.</p>
            <EventForm key={edit?.id ?? 'new'} edit={edit} done={() => setEdit(null)} />
            <div className="admsup__slots">
                {list.length ? list.map((e) => (
                    <div key={e.id} className={cx('admrow wk-card wk-card--static', edit?.id === e.id && 'is-on')}>
                        <div className="admn">
                            <b>{e.title}</b>
                            <span>{now < e.start ? `${when(e.start)} to ${when(e.end)}` : `On now, until ${when(e.end)}`} · {eventClock(e, now)}</span>
                            {e.desc && <span className="admev__about">{e.desc}</span>}
                        </div>
                        <div className="admb">
                            <Button size="sm" tone="paper" icon="edit" onClick={() => setEdit(e)}>Edit</Button>
                            {sure === e.id
                                ? <Button size="sm" tone="berry" icon="trash" onClick={() => { adminAct('tev', { k: 'del', id: e.id }); setSure(0); if (edit?.id === e.id) setEdit(null); }}>Sure?</Button>
                                : <Button size="sm" tone="paper" icon="trash" onClick={() => setSure(e.id)}>Delete</Button>}
                        </div>
                    </div>
                )) : <div className="admnone">No events. Add one and the whole town sees it over the Community Center</div>}
            </div>
        </Panel>
    );
}

function WobuxPanel() {
    const rain = useStore(liveStore, (s) => s.rain);   // the town's own view: it ends by itself
    const { net } = useApp();
    const [each, setEach] = useState('25');
    const [surePay, setSurePay] = useState(false);
    const [total, setTotal] = useState('500');
    const [mins, setMins] = useState('2');
    const [, tick] = useState(0);
    useEffect(() => { if (!rain) return; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [rain]);
    const n = Math.floor(Number(each)), okPay = n >= 1 && n <= PAY_ALL_MAX;
    const online = [...net.players.values()].length + 1;
    const tot = Math.floor(Number(total)), secs = Math.round(Number(mins) * 60);
    const okRain = tot >= RAIN_MIN_TOTAL && tot <= RAIN_MAX_TOTAL && secs >= RAIN_MIN_SECS && secs <= RAIN_MAX_SECS;
    const left = rain ? Math.max(0, Math.ceil((rain.end - net.serverNow()) / 1000)) : 0;
    return (
        <Panel ribbon="Wobux for everyone" icon="gift" tone="sun" className="admsec">
            <form className="admsup__form" onSubmit={(e) => { e.preventDefault(); if (!okPay) return; if (!surePay) { setSurePay(true); return; } adminAct('payall', { n }); setSurePay(false); }}>
                <p className="wk-muted">Pay everyone online who has an account (once each, however many tabs they have open). {online} online now.</p>
                <div className="admsup__row">
                    <label className="wt-field"><span className="wt-field__label">Wobux each</span>
                        <input id="admPayAll" className={cx('wk-input', !okPay && each && 'is-bad')} type="number" min={1} max={PAY_ALL_MAX} value={each} onChange={(e) => { setEach(e.currentTarget.value); setSurePay(false); }} /></label>
                    <Button type="submit" tone={surePay ? 'berry' : 'sun'} icon="gift" disabled={!okPay}>{surePay ? `Sure? Pay ${n.toLocaleString('en-US')} each` : 'Pay everyone online'}</Button>
                </div>
            </form>
            <hr className="admev__rule" />
            {rain ? (
                <div className="admev__rain">
                    <b>It's raining Wobux!</b>
                    <span>{rain.total.toLocaleString('en-US')} Wobux · {Math.floor(left / 60)}:{pad(left % 60)} left</span>
                    <Button tone="berry" icon="close" onClick={() => adminAct('rain', { stop: true })}>Stop the rain</Button>
                </div>
            ) : (
                <form className="admsup__form" onSubmit={(e) => { e.preventDefault(); if (okRain) adminAct('rain', { total: tot, secs }); }}>
                    <p className="wk-muted">Wobux coins fall all over town over the time you pick (some right by each player), and whoever runs into one first keeps it. Coins nobody grabs fade, so it never pays more than the total.</p>
                    <div className="admsup__row">
                        <label className="wt-field"><span className="wt-field__label">Total Wobux</span>
                            <input id="admRainTotal" className={cx('wk-input', !(tot >= RAIN_MIN_TOTAL && tot <= RAIN_MAX_TOTAL) && total && 'is-bad')} type="number" min={RAIN_MIN_TOTAL} max={RAIN_MAX_TOTAL} value={total} onChange={(e) => setTotal(e.currentTarget.value)} /></label>
                        <label className="wt-field"><span className="wt-field__label">How long (minutes)</span>
                            <input id="admRainMins" className="wk-input" type="number" min={RAIN_MIN_SECS / 60} max={RAIN_MAX_SECS / 60} step={0.5} value={mins} onChange={(e) => setMins(e.currentTarget.value)} /></label>
                    </div>
                    <Button type="submit" tone="sun" icon="sparkle" disabled={!okRain}>{okRain ? `Make it rain ${tot.toLocaleString('en-US')} Wobux` : `${RAIN_MIN_TOTAL} to ${RAIN_MAX_TOTAL.toLocaleString('en-US')} Wobux, over ${RAIN_MIN_SECS} seconds to ${RAIN_MAX_SECS / 60} minutes`}</Button>
                </form>
            )}
        </Panel>
    );
}

export function AdminEvents() {
    const list = useStore(adminStore, (s) => s.tev);
    // the hologram takes turns between the events and the New Server Fund: its goal is set here too
    const pub = useStore(supportStore, (s) => s.fund), adm = useStore(adminStore, (s) => s.sup?.fund ?? null);
    const fund = adm ?? pub;
    useEffect(() => { loadEvents(); }, []);
    if (!list) return <div className="admnone"><Spinner /></div>;
    return (
        <div className="admcc admev">
            <EventsPanel list={list} />
            {fund && <FundGoal fund={fund} />}
            <WobuxPanel />
        </div>
    );
}
