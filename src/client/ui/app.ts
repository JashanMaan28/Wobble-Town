// The App object for components: the engine's commands, the town, the network and the game runner.

import { createContext, useContext } from 'react';
import type { App } from '../app';

export const AppContext = createContext<App | null>(null);

export function useApp(): App {
    const app = useContext(AppContext);
    if (!app) throw new Error('useApp outside <AppContext>');
    return app;
}

/** a few things the UI needs from outside React (key handlers, net listeners): set once at mount */
let current: App | null = null;
export const setCurrentApp = (a: App): void => { current = a; };
export function theApp(): App {
    if (!current) throw new Error('the UI is not mounted');
    return current;
}
