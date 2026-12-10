// Log in, sign up, or get back in with Google: the main menu and the Account screen both use this.

import { useState, type FormEvent } from 'react';
import { useApp } from '../app';
import { USER_RE } from '../../../shared/api';
import { nameIsBad } from '../../../shared/filter';
import { NAME_MSG, RULES, RULES_AGREE, RULES_INTRO, RULES_WARNING } from '../../../shared/rules';
import { GoogleButton, useGoogleId } from './google';
import { Button, Field, Icon, cx } from '../kit';

export type AuthMode = 'login' | 'signup' | 'forgot';
const GMAIL = /^[a-z0-9][a-z0-9.+_-]{0,63}@(gmail|googlemail)\.com$/;

/** what a guest can't do, in one line */
export const GUEST_RULES = 'Guests are Wobbler and a number, can\'t chat or add friends, and don\'t save';

export interface Msg { t: string; ok?: boolean }

/** the community rules, the warning about bans, and the box to tick: shown before making an account */
function Rules() {
    return (
        <div className="authrules" role="group" aria-labelledby="authRulesHead">
            <b id="authRulesHead" className="authrules__head"><Icon name="shield" tone="sky" />Community rules</b>
            <p>{RULES_INTRO}</p>
            <ul>{RULES.map((r) => <li key={r}>{r}</li>)}</ul>
            <p className="authrules__warn"><Icon name="warning" tone="tang" />{RULES_WARNING}</p>
            <label className="authrules__agree"><input type="checkbox" name="agree" value="1" required />{RULES_AGREE}</label>
        </div>
    );
}

/** a line that says how it went: green for good news, red for a problem */
export function MsgLine({ m }: { m: Msg }) {
    return <div className={cx('acmsg', m.t && (m.ok ? 'ok' : 'err'))} role="status">{m.t && <Icon name={m.ok ? 'check' : 'warning'} tone={m.ok ? 'leaf' : 'berry'} />}{m.t}</div>;
}

export function AuthForm({ start = 'login', onDone }: { start?: AuthMode; onDone?: () => void }) {
    const { net } = useApp();
    const google = useGoogleId();
    const [mode, setMode] = useState<AuthMode>(start);
    const [msg, setMsg] = useState<Msg>({ t: '' });
    const [busy, setBusy] = useState(false);
    const [cred, setCred] = useState('');
    const [found, setFound] = useState('');

    const submit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (busy) return;
        const f = new FormData(e.currentTarget);
        const u = String(f.get('u') ?? '').trim(), p = String(f.get('p') ?? '');
        if (!u || !p) { setMsg({ t: 'Fill in your username and password' }); return; }
        if (mode === 'signup') {
            if (!USER_RE.test(u)) { setMsg({ t: 'Usernames are 3-16 letters, numbers or _' }); return; }
            if (nameIsBad(u)) { setMsg({ t: 'That username isn\'t allowed' }); return; }
            if (p.length < 6) { setMsg({ t: 'Passwords need at least 6 characters' }); return; }
            if (p !== String(f.get('p2') ?? '')) { setMsg({ t: 'The two passwords don\'t match' }); return; }
            const em = String(f.get('em') ?? '').trim().toLowerCase();
            if (em && !GMAIL.test(em)) { setMsg({ t: 'Only Gmail addresses (@gmail.com) work' }); return; }
            if (!f.get('agree')) { setMsg({ t: NAME_MSG.mustAgree }); return; }
            setBusy(true); setMsg({ t: 'Creating your account…', ok: true });
            const err = await net.accounts.signup(u, p, em || undefined, true);
            setBusy(false);
            if (err) { setMsg({ t: err }); return; }
            setMsg({ t: net.accounts.current?.review ? `Welcome, ${u}! Your progress saves from now on. ${NAME_MSG.waiting}` : `Welcome, ${u}! Your progress saves from now on`, ok: true });
            onDone?.();
            return;
        }
        setBusy(true); setMsg({ t: 'Logging in…', ok: true });
        const err = await net.accounts.login(u, p);
        setBusy(false);
        if (err) { setMsg({ t: err }); return; }
        setMsg({ t: 'Welcome back!', ok: true });
        onDone?.();
    };

    const recover = async (p?: string) => {
        setMsg({ t: p ? 'Saving…' : 'Checking…', ok: true });
        const r = await net.accounts.call('recover', p ? { cred, p } : { cred });
        if (!r.ok) { setMsg({ t: r.e }); return; }
        if (!p) { setFound(r.u ?? ''); setMsg({ t: '' }); return; }
        // with a new password the server logs you in: log in normally so the game picks up the account
        const err = r.u || found ? await net.accounts.login(r.u || found, p) : 'That didn\'t work';
        if (err) { setMsg({ t: err }); return; }
        setMsg({ t: 'Password changed · welcome back!', ok: true });
        onDone?.();
    };

    const to = (m: AuthMode) => { setMode(m); setMsg({ t: '' }); };
    const tabs = (
        <div className="wk-tabs actabs" role="tablist">
            <button type="button" role="tab" aria-selected={mode === 'login'} className={cx('wk-tab', mode === 'login' && 'is-on')} onClick={() => to('login')}><Icon name="key" />Log in</button>
            <button type="button" role="tab" aria-selected={mode === 'signup'} className={cx('wk-tab', mode === 'signup' && 'is-on')} onClick={() => to('signup')}><Icon name="sparkle" />Sign up</button>
        </div>
    );

    if (mode === 'forgot') {
        return (
            <div className="authform">
                <p className="wk-muted">Forgot your password? If your account has a Gmail on it, continue with that Google account and pick a new password.</p>
                {!found && google && <GoogleButton clientId={google} onCred={(c) => { setCred(c); void (async () => { setMsg({ t: 'Checking…', ok: true }); const r = await net.accounts.call('recover', { cred: c }); if (!r.ok) setMsg({ t: r.e }); else { setFound(r.u ?? ''); setMsg({ t: '' }); } })(); }} />}
                {found && (
                    <form className="wk-col" onSubmit={(e) => { e.preventDefault(); const p = String(new FormData(e.currentTarget).get('np') ?? ''); if (p.length < 6) { setMsg({ t: 'Passwords need at least 6 characters' }); return; } void recover(p); }}>
                        <p>Found your account: <b>@{found}</b></p>
                        <Field label="New password" name="np" type="password" maxLength={72} autoComplete="new-password" placeholder="at least 6 characters" />
                        <Button type="submit" tone="sun" size="lg" wide>Save and log in</Button>
                    </form>
                )}
                <MsgLine m={msg} />
                <button type="button" className="mm-link" onClick={() => { to('login'); setFound(''); }}><Icon name="caretLeft" tone="flat" />Back to log in</button>
            </div>
        );
    }
    return (
        <form className="authform" onSubmit={submit} key={mode}>
            {tabs}
            {mode === 'login' ? (
                <>
                    <Field label="Username" name="u" maxLength={16} autoComplete="username" placeholder="your username" autoCapitalize="off" spellCheck={false} />
                    <Field label="Password" name="p" type="password" maxLength={72} autoComplete="current-password" placeholder="password" />
                    <Button type="submit" tone="sun" size="lg" wide disabled={busy}>Log in</Button>
                    {google && <button type="button" className="mm-link" onClick={() => to('forgot')}>Forgot your password?</button>}
                </>
            ) : (
                <>
                    <Field label="Username" hint="· it's your name in town, for good, and an admin checks it first" name="u" maxLength={16} autoComplete="username" placeholder="3-16 letters, numbers or _" autoCapitalize="off" spellCheck={false} />
                    <div className="authform__two">
                        <Field label="Password" name="p" type="password" maxLength={72} autoComplete="new-password" placeholder="6+ characters" />
                        <Field label="Again" name="p2" type="password" maxLength={72} autoComplete="new-password" placeholder="same again" />
                    </div>
                    {google && <Field label="Gmail" hint="· optional, to get back in if you forget" name="em" type="email" maxLength={80} placeholder="you@gmail.com" />}
                    <Rules />
                    <Button type="submit" tone="sun" size="lg" wide disabled={busy}>Create account</Button>
                </>
            )}
            <MsgLine m={msg} />
        </form>
    );
}
