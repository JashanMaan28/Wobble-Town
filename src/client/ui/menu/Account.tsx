// Account: for a guest, why an account is worth it and the sign-up form; logged in, your stats, log out,
// change password and the recovery Gmail.

import { useState, type FormEvent } from 'react';
import { useStore } from 'zustand';
import { accountStore } from '../../state/account';
import { sessionStore } from '../../state/session';
import { NAME_MSG } from '../../../shared/rules';
import { GAME_IDS, GAMES, hasWins } from '../../../shared/games';
import { gumCoinsOfScore } from '../../../shared/api';
import { gameDef } from '../../games/registry';
import { useApp } from '../app';
import { AuthForm, GUEST_RULES, MsgLine, type Msg } from '../account/AuthForm';
import { GoogleButton, useGoogleId } from '../account/google';
import type { IconName } from '../../icons/core';
import { levelOf } from '../common/level';
import { gameIcon } from '../games/meta';
import { Bar, Button, Field, Icon, Panel, Tag } from '../kit';
import { SubScreen } from './SubScreen';

export const STAT_NAMES: Record<string, string> = {
    wobux: 'Wobux', wins: 'Wins', kills: 'Kills', beds: 'Beds broken', mins: 'Time played',
    ...Object.fromEntries(GAME_IDS.map((g) => ['w_' + g, GAMES[g].name])),
    gum_eggs: 'Gum: eggs opened', gum_coins: 'Gum: total coins', gum_rebirth: 'Gum: highest rebirth',
};
/** 1234567 as 1.23M (Wobble Gum's coins get that big and more) */
function shortNum(n: number): string {
    if (n < 10000) return Math.floor(n).toLocaleString('en-US');
    const u = ['K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
    let i = -1, v = n;
    while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; }
    const t = v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2);
    return (t.includes('.') ? t.replace(/\.?0+$/, '') : t) + u[i]!;
}
export const fmtStat = (k: string, v: number): string => (k === 'mins' ? (v >= 60 ? `${Math.floor(v / 60)}h ${v % 60}m` : `${v}m`)
    : k === 'gum_coins' ? shortNum(gumCoinsOfScore(v)) : v.toLocaleString('en-US'));

const STAT_ICON: Record<string, [IconName, 'sun' | 'berry' | 'tang' | 'sky']> = { wins: ['trophy', 'sun'], kills: ['fist', 'berry'], beds: ['bed', 'tang'], mins: ['clock', 'sky'] };

function Password() {
    const { net } = useApp();
    const [m, setM] = useState<Msg>({ t: '' });
    const submit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const form = e.currentTarget, f = new FormData(form);
        const old = String(f.get('old') ?? ''), p = String(f.get('p') ?? '');
        if (p.length < 6) { setM({ t: 'Passwords need at least 6 characters' }); return; }
        const r = await net.accounts.call('password', { tok: net.accounts.token, old, p });
        if (!r.ok) { setM({ t: r.e }); return; }
        form.reset();
        setM({ t: 'Password changed', ok: true });
    };
    return (
        <form className="wk-col" onSubmit={submit}>
            <input type="text" name="username" autoComplete="username" hidden readOnly value={net.accounts.current?.u ?? ''} />
            <Field label="Current password" name="old" type="password" maxLength={72} autoComplete="current-password" />
            <Field label="New password" name="p" type="password" maxLength={72} autoComplete="new-password" placeholder="at least 6 characters" />
            <Button type="submit" tone="sky">Change password</Button>
            <MsgLine m={m} />
        </form>
    );
}

/** the recovery Gmail: only when Google sign-in is set up on this server */
function Gmail({ google }: { google: string }) {
    const { net } = useApp();
    const acct = useStore(accountStore, (s) => s.acct)!;
    const [m, setM] = useState<Msg>({ t: '' });
    const call = async (body: { em?: string; cred?: string }, ok: string) => {
        setM({ t: 'Checking…', ok: true });
        const r = await net.accounts.call('email', { tok: net.accounts.token, ...body });
        if (!r.ok) { setM({ t: r.e }); return; }
        // the next login or refresh brings the new account view; show it now
        accountStore.setState({ acct: r.acct });
        setM({ t: ok, ok: true });
    };
    return (
        <Panel ribbon="Recovery Gmail" icon="envelope" tone="leaf">
            <p className="wk-muted">Forget your password? Continue with this Google account to set a new one. Gmail only, never shown to anyone.</p>
            <p className="acem">{acct.em ? <><b>{acct.em}</b> {acct.emv ? <Tag tone="leaf"><Icon name="check" />verified</Tag> : <Tag tone="tang">not verified yet</Tag>}</> : <span className="wk-muted">No Gmail on this account</span>}</p>
            <div className="wk-row wk-row--wrap">
                <GoogleButton clientId={google} onCred={(cred) => void call({ cred }, 'Your Gmail is verified')} />
                {acct.em && <Button size="sm" tone="paper" onClick={() => void call({}, 'Gmail removed')}>Remove</Button>}
            </div>
            <MsgLine m={m} />
        </Panel>
    );
}

function Guest() {
    return (
        <div className="acgrid">
            <Panel className="acguest" ribbon="You're playing as a guest" icon="lock" tone="sun">
                <p>{GUEST_RULES}, and aren't on the leaderboards.</p>
                <ul className="acperks">
                    <li><Icon name="chat" tone="sky" /> Chat with everyone</li>
                    <li><Icon name="friends" tone="berry" /> Add friends and make parties</li>
                    <li><Icon name="locker" tone="leaf" /> Keep your look and pick your name</li>
                    <li><Icon name="trophy" tone="sun" /> Climb the leaderboards</li>
                </ul>
                <p className="wk-muted">It's free, and works on any computer.</p>
            </Panel>
            <Panel className="accard" ribbon="Make your account" icon="sparkle" tone="sky"><AuthForm start="signup" /></Panel>
        </div>
    );
}

export function AccountScreen() {
    const { net } = useApp();
    const acct = useStore(accountStore, (s) => s.acct);
    const google = useGoogleId();
    // still waiting for an admin: the server shows me as a Wobbler until my username is approved (then it renames me)
    const meUser = useStore(sessionStore, (s) => s.me.user);
    if (!acct) return <SubScreen tab="account"><Guest /></SubScreen>;
    const s = acct.stats ?? {};
    const lv = levelOf(s);
    // games that are on and have winners (not Wobble Gum, Wobble Wilds, the casino tables or shelved games)
    const games = GAME_IDS.filter((g) => hasWins(g) && !!gameDef(g));
    return (
        <SubScreen tab="account">
            <div className="acgrid">
                <Panel className="accard" ribbon={<h3>@{acct.u}</h3>} icon="account" tone="sky"
                    right={<Button id="acOut" size="sm" tone="berry" icon="logout" onClick={() => void net.accounts.logout()}>Log out</Button>}>
                    <p className="wk-muted">Since {acct.created ? new Date(acct.created).toLocaleDateString() : '-'} · your progress saves by itself</p>
                    {acct.review && meUser !== acct.u && <p className="wk-note wk-note--sun" role="status"><Icon name="hourglass" tone="tang" className="wk-note__icon" />{NAME_MSG.waiting}</p>}
                    <div className="aclv"><span className="wk-num wk-num--sun">LV {lv.level}</span><Bar value={lv.frac} label={`Level ${lv.level}`} /><small>{lv.xp} xp</small></div>
                    <div className="acstats">{['wins', 'kills', 'beds', 'mins'].map((k) => (
                        <div key={k}><Icon name={STAT_ICON[k]![0]} tone={STAT_ICON[k]![1]} className="acstats__i" /><b>{fmtStat(k, s[k] ?? 0)}</b><span>{STAT_NAMES[k]}</span></div>
                    ))}</div>
                    <div className="wk-rule">Wins by game</div>
                    <div className="acgames">{games.map((g) => (
                        <div key={g}><Icon raw={gameIcon(g)} /><span>{GAMES[g].name}</span><b>{s['w_' + g] ?? 0}</b></div>
                    ))}</div>
                </Panel>
                <div className="wk-col">
                    <Panel ribbon="Change password" icon="key" tone="tang"><Password /></Panel>
                    {google && <Gmail google={google} />}
                </div>
            </div>
        </SubScreen>
    );
}
