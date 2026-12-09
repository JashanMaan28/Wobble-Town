// The admin panel's Community tab: read what's in the suggestion box (approve it onto the vote board, or throw it
// away), take ideas off the vote board, and pin ads to the Community Center's notice board.

import { useEffect, useState, type FormEvent } from 'react';
import { useStore } from 'zustand';
import { AD_TONES, MAX_AD_TEXT, MAX_AD_TITLE, MAX_ADS, type AdTone, type SuggestionView } from '../../../shared/api';
import { Button, Icon, Panel, Spinner, Tag, cx } from '../kit';
import { adminAct, adminStore, loadBoard } from './admin';

const ago = (t: number) => { const mn = Math.round(Math.max(0, Date.now() - t) / 60000); return mn < 1 ? 'just now' : mn < 60 ? `${mn} min ago` : mn < 1440 ? `${Math.round(mn / 60)} h ago` : `${Math.round(mn / 1440)} d ago`; };
const TONE_NAME: Record<AdTone, string> = { sun: 'Yellow', sky: 'Blue', leaf: 'Green', berry: 'Pink', grape: 'Purple', tang: 'Orange' };

/** an idea in the box or on the board, with what an admin can do to it */
function IdeaRow({ s, open }: { s: SuggestionView; open: boolean }) {
    const [sure, setSure] = useState(false);
    return (
        <div className="admrow wk-card wk-card--static admidea" data-idea={s.id}>
            <div className="admn">
                <b className="admidea__text">{s.text}</b>
                <span>@{s.u} · {ago(s.at)}{open && <> · <Icon name="like" tone="berry" /> {s.votes}</>}</span>
            </div>
            <div className="admb">
                {sure ? <>
                    <Button size="sm" tone="berry" onClick={() => { adminAct('sno', { id: s.id }); setSure(false); }}>{open ? 'Yes, take it down' : 'Yes, throw it away'}</Button>
                    <Button size="sm" tone="paper" onClick={() => setSure(false)}>No</Button>
                </> : <>
                    {!open && <Button size="sm" tone="leaf" icon="check" onClick={() => adminAct('sok', { id: s.id })}>Approve</Button>}
                    <Button size="sm" tone="paper" icon="trash" onClick={() => setSure(true)}>{open ? 'Take down' : 'Reject'}</Button>
                </>}
            </div>
        </div>
    );
}

export function AdminCommunity() {
    const board = useStore(adminStore, (s) => s.board);
    const [title, setTitle] = useState('');
    const [text, setText] = useState('');
    const [tone, setTone] = useState<AdTone>('sky');
    useEffect(() => { loadBoard(); }, []);
    if (!board) return <div className="admnone"><Spinner /></div>;
    const full = board.ads.length >= MAX_ADS;
    const post = (e: FormEvent) => {
        e.preventDefault();
        if (!title.trim() || full) return;
        adminAct('adpost', { title: title.trim(), text: text.trim(), tone });
        setTitle(''); setText('');
    };
    return (
        <div className="admcc">
            <div className="admgrid">
                <Panel ribbon="Suggestion box" icon="envelope" tone="sun" className="admsec" right={<Tag>{board.pending.length} waiting</Tag>}>
                    <p className="wk-muted">Approve an idea to put it on the vote board in the Community Center. Rejected ideas are deleted.</p>
                    <div id="admBox">
                        {board.pending.length ? board.pending.map((s) => <IdeaRow key={s.id} s={s} open={false} />) : <div className="admnone">The box is empty</div>}
                    </div>
                </Panel>
                <Panel ribbon="Up for a vote" icon="like" tone="berry" className="admsec" right={<Tag>{board.open.length}</Tag>}>
                    <p className="wk-muted">Most votes first. Taking one down deletes it and its votes.</p>
                    <div id="admVotes">
                        {board.open.length ? board.open.map((s) => <IdeaRow key={s.id} s={s} open />) : <div className="admnone">Nothing up for a vote</div>}
                    </div>
                </Panel>
            </div>
            <Panel ribbon="Notice board" icon="megaphone" tone="tang" className="admsec" right={<Tag>{board.ads.length}/{MAX_ADS}</Tag>}>
                <p className="wk-muted">Ads and news for the Community Center's notice board: events, new things in town, shout-outs.</p>
                <form className="admad" onSubmit={post}>
                    <input id="admAdTitle" className="wk-input" maxLength={MAX_AD_TITLE} placeholder="Build contest this Saturday!" value={title} onChange={(e) => setTitle(e.currentTarget.value)} aria-label="Ad title" />
                    <textarea id="admAdText" className="wk-input" rows={2} maxLength={MAX_AD_TEXT} placeholder="Meet at the fountain at 5pm. Best build wins a crown." value={text} onChange={(e) => setText(e.currentTarget.value)} aria-label="Ad text" />
                    <div className="admad__foot">
                        <div className="admad__tones" role="radiogroup" aria-label="Colour">
                            {AD_TONES.map((t) => (
                                <button key={t} type="button" role="radio" aria-checked={tone === t} aria-label={TONE_NAME[t]} title={TONE_NAME[t]}
                                    className={cx('admad__tone', `cc-ad--${t}`, tone === t && 'is-on')} onClick={() => setTone(t)} />
                            ))}
                        </div>
                        <Button type="submit" id="admAdGo" tone="tang" icon="pin" disabled={!title.trim() || full}>{full ? 'Board is full' : 'Pin it'}</Button>
                    </div>
                    {title.trim() && (
                        <ul className="cc-ads admad__preview" aria-label="Preview">
                            <li className={cx('cc-ad', `cc-ad--${tone}`)}>
                                <span className="cc-ad__pin" aria-hidden="true" />
                                <b className="cc-ad__title">{title.trim()}</b>
                                {text.trim() && <p className="cc-ad__text">{text.trim()}</p>}
                                <small className="cc-ad__when">Preview</small>
                            </li>
                        </ul>
                    )}
                </form>
                <div id="admAds">
                    {board.ads.length ? board.ads.map((a) => (
                        <div key={a.id} className="admrow wk-card wk-card--static" data-ad={a.id}>
                            <span className={cx('admad__dot', `cc-ad--${a.tone}`)} aria-hidden="true" />
                            <div className="admn"><b>{a.title}</b><span>{a.text ? a.text + ' · ' : ''}{ago(a.at)}</span></div>
                            <div className="admb"><Button size="sm" tone="paper" icon="trash" onClick={() => adminAct('addel', { id: a.id })}>Take down</Button></div>
                        </div>
                    )) : <div className="admnone">No ads pinned</div>}
                </div>
            </Panel>
        </div>
    );
}
