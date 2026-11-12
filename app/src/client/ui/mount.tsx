// The UI's own chunk: main.tsx imports this after the town is drawing, so React's DOM renderer and every
// screen load in parallel with the first frames.

import { createRoot } from 'react-dom/client';
import type { App } from '../app';
import { AppContext, setCurrentApp } from './app';
import { Root } from './Root';
import { wire } from './wiring';
import { uiStore } from './store';
import { bindUiSounds } from './kit';
import '../styles/ui.css';

export function mountUi(app: App, el: HTMLElement, opts: { autoplay: boolean }): void {
    setCurrentApp(app);
    wire(app, opts);
    bindUiSounds(el, app.engine.sound);
    createRoot(el).render(<AppContext.Provider value={app}><Root /></AppContext.Provider>);
}

export { uiStore };
