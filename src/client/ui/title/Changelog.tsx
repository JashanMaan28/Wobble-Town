// What's New: every update, newest first (common/changelog.ts). The main menu shows only the latest as a small stub
// (NewsStub) that opens the whole list in a dialog; `bare` draws only the list (inside that dialog).

import { Icon, Panel, Tag, cx } from '../kit';
import { CHANGELOG, fmtDay } from '../common/changelog';

function List() {
    return (
        <ol className="cl-list">
            {CHANGELOG.map((e, i) => (
                <li key={e.date + e.title} className={cx('cl-entry', i === 0 && 'is-latest', e.big && 'is-big')}>
                    <div className="cl-entry__head">
                        <Tag tone={i === 0 ? 'berry' : undefined} className="cl-entry__date">{i === 0 ? 'New · ' : ''}{fmtDay(e.date)}</Tag>
                        {e.big && <span className="cl-entry__big"><Icon name="sparkle" tone="flat" />Big update</span>}
                        <b className="cl-entry__title">{e.title}</b>
                    </div>
                    <ul className="cl-entry__items">{e.items.map((t) => <li key={t}>{t}</li>)}</ul>
                    {e.parts?.map((p) => (
                        <section key={p.head} className="cl-part">
                            <h4 className="cl-part__head">{p.head}</h4>
                            <ul className="cl-entry__items">{p.items.map((t) => <li key={t}>{t}</li>)}</ul>
                        </section>
                    ))}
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

/** the latest update in one line (its date, its name); pressing it opens the whole list */
export function NewsStub({ id, onOpen }: { id?: string; onOpen: () => void }) {
    const e = CHANGELOG[0];
    if (!e) return null;
    return (
        <button type="button" id={id} className="aa-news" onClick={onOpen} aria-label={`What's new: ${e.title}. Read every update`}>
            <span className="aa-news__tag">New</span>
            <span className="aa-news__text">
                <small className="aa-news__date">{fmtDay(e.date)}</small>
                <b className="aa-news__title">{e.title}</b>
            </span>
            <Icon name="caretRight" tone="flat" className="aa-news__go" />
        </button>
    );
}
