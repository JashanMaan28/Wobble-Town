// The Community Center screen (press E at the building in the plaza's north-west garden). Three parts:
//   News: the ads admins pin to the board, and the games we just published (from the changelog).
//   Vote: the ideas admins approved, most votes first; one vote each, and you can take it back.
//   Suggest: the suggestion box. An idea waits for an admin to read it before it goes up for a vote.

import { useEffect, useState, type FormEvent } from 'react';
import { useStore } from 'zustand';
import { accountStore } from '../../state/account';
import { gameStore, openLobby } from '../../state/game';
import { GAMES, isGameId } from '../../../shared/games';
import { MAX_PENDING_PER_ACCOUNT, MAX_SUGGESTION, MIN_SUGGESTION, type AdView, type SuggestionView } from '../../../shared/api';
import { gameDef } from '../../games/registry';
import type { CommunitySection } from '../../town/community';
import { useApp } from '../app';
import { ui } from '../store';
import { Button, GameCard, Icon, Note, Panel, Seg, Spinner, Tag, cx } from '../kit';
import { SubScreen } from '../menu/SubScreen';
import { gameArt, gameIcon, gameShort, gameTone } from '../games/meta';
import { fmtDay, newGames } from '../common/changelog';
import { plural } from '../common/text';
import { castVote, communityStore, loadBoard, sendSuggestion } from './board';

/** "Dec 8", in the player's own time zone */
export const fmtWhen = (ms: number): string => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** for guests: what an account gets you here */
function GuestNote({ what }: { what: string }) {
    return (
        <Note icon="lock" tone="sun" className="cc-guest">
            {what} <Button size="sm" tone="sun" onClick={() => ui.go('account')}>Make an account</Button>
        </Note>
    );
}

function Ad({ ad }: { ad: AdView }) {
    return (
        <li className={cx('cc-ad', `cc-ad--${ad.tone}`)}>
            <span className="cc-ad__pin" aria-hidden="true" />
            <b className="cc-ad__title">{ad.title}</b>
            {ad.text && <p className="cc-ad__text">{ad.text}</p>}
            <small className="cc-ad__when">{fmtWhen(ad.at)}</small>
        </li>
    );
}

function News() {
    const board = useStore(communityStore, (s) => s.board);
    const phase = useStore(gameStore, (s) => s.phase);
    const games = newGames(4).filter(({ g }) => isGameId(g));
    const play = (g: string) => { if (!isGameId(g) || !gameDef(g) || phase !== 'town') return; ui.closeMenu(); openLobby(g); };
    return (
        <div className="cc-news">
            <Panel className="cc-board" ribbon="Notice Board" icon="megaphone" tone="tang">
                {!board ? <Loading /> : board.ads.length === 0
                    ? <p className="cc-empty"><Icon name="pin" tone="tang" />Nothing pinned yet · check back soon!</p>
                    : <ul className="cc-ads">{board.ads.map((a) => <Ad key={a.id} ad={a} />)}</ul>}
            </Panel>
            <Panel className="cc-games" ribbon="New Games" icon="sparkle" tone="berry">
                <div className="cc-games__grid">
                    {games.map(({ g, date }) => {
                        if (!isGameId(g)) return null;
                        const ok = !!gameDef(g) && phase === 'town';
                        return (
                            <div key={g} className="cc-game" data-game={g}>
                                <GameCard name={gameShort(g, GAMES[g].name)} art={gameArt(g)} tone={gameTone(g)} aria-label={`Play ${GAMES[g].name}`}
                                    off={!ok} disabled={!ok} onClick={() => play(g)}>
                                    {!gameDef(g)?.art && <span className="cc-game__icon" aria-hidden="true"><Icon raw={gameIcon(g)} /></span>}
                                    <Tag tone="berry" className="cc-game__new">New · {fmtDay(date)}</Tag>
                                </GameCard>
                            </div>
                        );
                    })}
                </div>
            </Panel>
        </div>
    );
}

function Idea({ s, rank, mine, busy, canVote, onVote }: { s: SuggestionView; rank: number; mine: boolean; busy: boolean; canVote: boolean; onVote: (on: boolean) => void }) {
    return (
        <li className={cx('cc-idea', rank <= 3 && `cc-idea--top cc-idea--${rank}`, mine && 'is-voted')}>
            <span className="cc-idea__rank" aria-label={`Number ${rank}`}>{rank}</span>
            <div className="cc-idea__body">
                <p className="cc-idea__text">{s.text}</p>
                <small className="cc-idea__by">by {s.u} · {fmtWhen(s.at)}</small>
            </div>
            <Button size="sm" tone={mine ? 'berry' : 'paper'} icon="like" className="cc-idea__vote" disabled={!canVote || busy} aria-pressed={mine}
                title={!canVote ? 'Make an account to vote' : mine ? 'Take your vote back' : 'Vote for this idea'} onClick={() => onVote(!mine)}>
                {s.votes}
            </Button>
        </li>
    );
}

function Vote({ go }: { go: (s: CommunitySection) => void }) {
    const { net } = useApp();
    const acct = useStore(accountStore, (s) => s.acct);
    const board = useStore(communityStore, (s) => s.board);
    const busy = useStore(communityStore, (s) => s.busy);
    const [err, setErr] = useState<string | null>(null);
    if (!board) return <Loading />;
    const vote = (id: number, on: boolean) => { setErr(null); void castVote(net, id, on).then((e) => { if (e) setErr(e); }); };
    return (
        <Panel className="cc-vote" ribbon="Vote on ideas" icon="like" tone="berry" right={board.open.length > 0 ? <Tag>{plural(board.open.length, 'idea')}</Tag> : undefined}>
            <p className="cc-lead">Ideas from players, read and approved by an admin. Vote for the ones you want most: the top ideas are the ones we look at first.</p>
            {!acct && <GuestNote what="Guests can read the ideas, but only accounts can vote." />}
            {err && <Note icon="warning" tone="berry">{err}</Note>}
            {board.open.length === 0 ? (
                <div className="cc-empty cc-empty--big">
                    <Icon name="bulb" tone="sun" size="lg" />
                    <p>No ideas up for a vote yet.</p>
                    <Button tone="sun" icon="envelope" onClick={() => go('suggest')}>Drop one in the suggestion box</Button>
                </div>
            ) : (
                <ol className="cc-ideas">
                    {board.open.map((s, i) => <Idea key={s.id} s={s} rank={i + 1} mine={board.voted.includes(s.id)} busy={busy.includes(s.id)} canVote={!!acct} onVote={(on) => vote(s.id, on)} />)}
                </ol>
            )}
        </Panel>
    );
}

function Suggest() {
    const { net } = useApp();
    const acct = useStore(accountStore, (s) => s.acct);
    const pending = useStore(communityStore, (s) => s.board?.pending ?? 0);
    const [text, setText] = useState('');
    const [sending, setSending] = useState(false);
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
    const full = pending >= MAX_PENDING_PER_ACCOUNT;
    const n = text.trim().length;
    const submit = (e: FormEvent) => {
        e.preventDefault();
        if (sending || !acct) return;
        setSending(true); setMsg(null);
        void sendSuggestion(net, text).then((err) => {
            setSending(false);
            if (err) { setMsg({ ok: false, text: err }); return; }
            setText('');
            setMsg({ ok: true, text: 'Thanks! Your idea is in the box. Once an admin reads it, it goes up for a vote.' });
        });
    };
    return (
        <div className="cc-suggest">
            <Panel className="cc-box" ribbon="Suggestion Box" icon="envelope" tone="sun">
                <p className="cc-lead">Got an idea for Wobble Town? A new game, a place in town, something to fix? Drop it in the box. An admin reads every idea, and the good ones go up on the board for everyone to vote on.</p>
                {!acct ? <GuestNote what="Make an account to drop ideas in the suggestion box." /> : (
                    <form className="cc-form" onSubmit={submit}>
                        <label className="cc-form__label" htmlFor="ccIdea">Your idea</label>
                        <textarea id="ccIdea" className="wk-input cc-form__text" rows={3} maxLength={MAX_SUGGESTION} value={text} disabled={full}
                            placeholder={full ? 'Wait until an admin reads your ideas' : 'A water park next to the beach!'} onChange={(e) => { setText(e.currentTarget.value); setMsg(null); }} />
                        <div className="cc-form__foot">
                            <span className={cx('cc-form__count', n > MAX_SUGGESTION - 20 && 'is-near')}>{text.length}/{MAX_SUGGESTION}</span>
                            <span className="cc-form__pending">{pending > 0 ? `${plural(pending, 'idea')} waiting for an admin (${MAX_PENDING_PER_ACCOUNT} at most)` : 'Nothing waiting for an admin'}</span>
                            <Button type="submit" tone="sun" icon="send" disabled={sending || full || n < MIN_SUGGESTION}>{sending ? 'Sending…' : 'Drop it in'}</Button>
                        </div>
                    </form>
                )}
                {msg && <Note icon={msg.ok ? 'check' : 'warning'} tone={msg.ok ? 'leaf' : 'berry'}>{msg.text}</Note>}
                <ul className="cc-rules">
                    <li><Icon name="heart" tone="berry" />Be kind, and keep it about Wobble Town.</li>
                    <li><Icon name="lock" tone="grape" />Never put your real name, address or passwords in an idea.</li>
                    <li><Icon name="like" tone="sky" />Your username shows next to your idea on the vote board.</li>
                </ul>
            </Panel>
        </div>
    );
}

function Loading() {
    const err = useStore(communityStore, (s) => s.err);
    const { net } = useApp();
    const acct = useStore(accountStore, (s) => s.acct);
    if (err) return <Note icon="warning" tone="berry">{err} <Button size="sm" tone="paper" icon="refresh" onClick={() => void loadBoard(net, acct?.u ?? '', true)}>Try again</Button></Note>;
    return <div className="cc-loading"><Spinner /></div>;
}

export function Community() {
    const { net } = useApp();
    const acct = useStore(accountStore, (s) => s.acct);
    const section = useStore(communityStore, (s) => s.section);
    const loading = useStore(communityStore, (s) => s.loading);
    const open = useStore(communityStore, (s) => s.board?.open.length ?? 0);
    const who = acct?.u ?? '';
    useEffect(() => { void loadBoard(net, who); }, [net, who, section]);
    const go = (s: CommunitySection) => communityStore.setState({ section: s });
    return (
        <SubScreen tab="community" right={<Button size="sm" tone="paper" icon="refresh" disabled={loading} onClick={() => void loadBoard(net, who, true)} aria-label="Refresh" title="Refresh" />}>
            <div className="cc-tabs">
                <Seg label="Community Center" value={section} onChange={go} options={[
                    { value: 'news', label: <><Icon name="megaphone" /><span className="cc-tl">News & Games</span><span className="cc-ts">News</span></> },
                    { value: 'vote', label: <><Icon name="like" /><span className="cc-tl">Vote on ideas</span><span className="cc-ts">Vote</span>{open > 0 && <Tag tone="berry">{open}</Tag>}</> },
                    { value: 'suggest', label: <><Icon name="envelope" /><span className="cc-tl">Suggestion Box</span><span className="cc-ts">Ideas</span></> },
                ]} />
            </div>
            {section === 'news' ? <News /> : section === 'vote' ? <Vote go={go} /> : <Suggest />}
        </SubScreen>
    );
}
