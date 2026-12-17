// What happens to a line typed in the chat box: commands, party chat, town chat.

import type { App } from '../../app';
import { pushChat, sessionStore, systemLine } from '../../state/session';
import { uiStore, ui, type Chan } from '../store';
import { openAdmin } from '../admin/admin';
import { MAX_CHAT } from '../../../shared/games';
import { toast } from '../../state/hud';
import { launchFireworks } from '../support/bind';

export const GUEST_CHAT = 'Guests can\'t chat · make a free account in Pause → Account';

export const inParty = (): boolean => {
    const s = sessionStore.getState();
    return s.status === 'on' && !!s.party && s.party.members.length > 1;
};

export function setChan(c: Chan): void {
    if (c === 'party' && !inParty()) { systemLine('Party chat needs a party · invite friends from Pause → Friends & Party'); c = 'all'; }
    uiStore.setState({ chan: c });
}

function partySay(app: App, text: string): void {
    text = text.trim().slice(0, MAX_CHAT);
    if (!text) return;
    if (!inParty()) { systemLine('You\'re not in a party · invite friends from Pause → Friends & Party'); uiStore.setState({ chan: 'all' }); return; }
    if (app.net.you?.guest ?? true) { systemLine(GUEST_CHAT); return; }
    app.net.partyChat(text);
    // the server doesn't send my own lines back
    const sup = app.net.you?.sup;
    pushChat({ from: app.net.id, name: sessionStore.getState().me.name, text, kind: 'party', ...(sup ? { sup } : {}) });
}

function townSay(app: App, text: string): void {
    // guests can't chat: say why here instead of a bubble nobody else sees
    if (app.net.status === 'on' && (app.net.you?.guest ?? true)) { systemLine(GUEST_CHAT); return; }
    app.town.say(text);
}

/** handle one line from the chat box */
export function sendChat(app: App, raw: string): void {
    const text = raw.trim();
    if (!text) return;
    let m: RegExpMatchArray | null;
    if ((m = text.match(/^\/(?:p|party)\s+([\s\S]+)/i))) { partySay(app, m[1]!); return; }
    if (/^\/(?:p|party)$/i.test(text)) { setChan(uiStore.getState().chan === 'party' ? 'all' : 'party'); return; }
    if ((m = text.match(/^\/(?:a|all)\s+([\s\S]+)/i))) { townSay(app, m[1]!); return; }
    if (/^\/admin$/i.test(text)) { ui.closeChat(); openAdmin(); return; }
    if (/^\/games?$/i.test(text)) { ui.openMenu('games'); return; }
    if (/^\/(?:fw|fireworks?)$/i.test(text)) { const why = launchFireworks(app); if (why) toast(why, 2400); return; }
    if (/^\/(?:support|supporters?|donate)$/i.test(text)) { ui.closeChat(); ui.openMenu('support'); return; }
    if (/^\/(e|emote)\s/i.test(text) || text === '/help' || text === '/?') { app.town.say(text.replace(/^\/emote/i, '/e')); if (text === '/help' || text === '/?') systemLine('More: /p message (party) · /a message (everyone) · /games · /fw (supporters) · /support · /admin'); return; }
    if (text.startsWith('/')) { systemLine('Commands: /e wave · /p message · /a message · /games · /fw · /support · /help'); return; }
    if (uiStore.getState().chan === 'party') { partySay(app, text); return; }
    townSay(app, text);
}
