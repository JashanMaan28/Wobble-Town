// What's New: every update, newest first (common/changelog.ts). On the main menu it's a panel down the right
// side; `bare` draws only the list (inside the narrow screens' What's New dialog).

import { Panel, Tag, cx } from '../kit';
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
