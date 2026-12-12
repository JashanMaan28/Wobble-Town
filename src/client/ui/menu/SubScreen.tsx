// The frame every menu screen sits in: Back, the screen's icon and name at the top, a body that scrolls, big buttons at
// the foot. Every screen gets the same header (the icon in its colour, then the name), so `sparks` is accepted for the
// callers that still pass it and ignored. It carries the hooks the tests use: #menu, #menuBack, .pane-<name>.

import type { ReactNode } from 'react';
import { ui, type Tab } from '../store';
import { Screen } from '../kit';
import { SCREENS } from './screens';

export function SubScreen({ tab, title, children, foot, right, onBack }: { tab: Tab; title?: string; sparks?: boolean; children: ReactNode; foot?: ReactNode; right?: ReactNode; onBack?: () => void }) {
    const { name, icon } = SCREENS[tab];
    return (
        <Screen id="menu" className={'scr scr-' + tab} title={title ?? name} label={title ?? name} icon={icon} onBack={onBack ?? ui.back} backId="menuBack"
            bodyClass={'pane pane-' + tab} foot={foot} right={right}>
            {children}
        </Screen>
    );
}
