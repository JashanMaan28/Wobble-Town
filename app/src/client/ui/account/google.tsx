// Google sign-in, used only to prove you own the Gmail on your account (password recovery).
// It's shown only when the server says Google is set up (/api/config).

import { useEffect, useRef, useState } from 'react';
import { theApp } from '../app';

let config: Promise<string> | null = null;
/** the Google client id, or '' when recovery is off on this server */
export function googleId(): Promise<string> {
    if (!config) config = theApp().net.accounts.call('config', {}).then((r) => (r.ok ? r.google : '')).catch(() => '');
    const p = config;
    void p.then((id) => { if (!id) config = null; });   // ask again next time if it was off or failed
    return p;
}

export function useGoogleId(): string | null {
    const [id, setId] = useState<string | null>(null);
    useEffect(() => { let alive = true; void googleId().then((v) => { if (alive) setId(v); }); return () => { alive = false; }; }, []);
    return id;
}

interface Gsi { accounts: { id: { initialize(o: object): void; renderButton(el: HTMLElement, o: object): void } } }
let script: Promise<void> | null = null;
function loadGsi(): Promise<void> {
    if ((window as unknown as { google?: Gsi }).google?.accounts) return Promise.resolve();
    if (!script) {
        script = new Promise((res, rej) => {
            const s = document.createElement('script');
            s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = () => res(); s.onerror = () => { script = null; rej(new Error('gsi')); };
            document.head.appendChild(s);
        });
    }
    return script;
}

/** Google's own "Continue with Google" button; onCred gets the sign-in token */
export function GoogleButton({ clientId, onCred }: { clientId: string; onCred: (cred: string) => void }) {
    const box = useRef<HTMLDivElement>(null);
    const [err, setErr] = useState('');
    const cb = useRef(onCred);
    cb.current = onCred;
    useEffect(() => {
        let alive = true;
        loadGsi().then(() => {
            const g = (window as unknown as { google: Gsi }).google, el = box.current;
            if (!alive || !el) return;
            g.accounts.id.initialize({ client_id: clientId, callback: (r: { credential: string }) => cb.current(r.credential), ux_mode: 'popup', auto_select: false });
            el.innerHTML = '';
            g.accounts.id.renderButton(el, { theme: 'filled_black', size: 'large', text: 'continue_with', shape: 'pill' });
        }, () => { if (alive) setErr('Couldn\'t load Google sign-in'); });
        return () => { alive = false; };
    }, [clientId]);
    return <div className="acgbox" ref={box}>{err ? <span className="acmsg err">{err}</span> : <span className="wk-muted">Loading Google…</span>}</div>;
}
