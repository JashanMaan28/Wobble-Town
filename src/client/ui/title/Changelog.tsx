// What's New: every update, newest first (common/changelog.ts). The main menu shows only the latest as a small stub
// (NewsStub) that opens the whole list in a dialog; `bare` draws only the list (inside that dialog).

import { Icon, Panel, Tag, cx } from '../kit';
import { CHANGELOG, fmtDay } from '../common/changelog';

function List() {
    return (
        <ol className="cl-list">
            {CHANGELOG.map((e, i) => (
                <li key={e.date + e.title} className={cx('cl-entry', i === 0 && 'is-latest')}>
                    <div className="cl-entry__head">
                        <Tag tone={i === 0 ? 'berry' : undefined} className="cl-entry__date">{i === 0 ? 'New · ' : ''}{fmtDay(e.date)}</Tag>
                        <b className="cl-entry__title">{e.title}</b>
                    </div>
                    <ul className="cl-entry__items">{e.items.map((t) => <li key={t}>{t}</li>)}</ul>
                </li>
            ))}
        </ol>
    );
}

export function Changelog({ id, className, bare }: { id?: string; className?: string; bare?: boolean }) {
    if (bare) return <div className="cl cl--bare"><List /></div>;
    return (
        <Panel id={id} className={cx('cl', className)} ribbon="What's New" icon="megaphone" tone="sky">
            <div className="cl-scroll" tabIndex={0} aria-label="What's new in Wobble Town">
                <List />
            </div>
        </Panel>
    );
}

/** the latest update's date and name, torn off like a ticket stub; pressing it opens the whole list */
export function NewsStub({ id, onOpen }: { id?: string; onOpen: () => void }) {
    const e = CHANGELOG[0];
    if (!e) return null;
    return (
        <button type="button" id={id} className="fx-news" onClick={onOpen} aria-label={`What's new: ${e.title}. Read every update`}>
            <span className="fx-news__tag">New · {fmtDay(e.date)}</span>
            <b className="fx-news__title">{e.title}</b>
            <span className="fx-news__more" aria-hidden="true">Read<Icon name="caretRight" tone="flat" /></span>
        </button>
    );
}
