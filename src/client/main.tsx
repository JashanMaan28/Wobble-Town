// The page: a full-window canvas and the game behind it, drawing at once. The React UI (title, menus, chat,
// lobbies) is its own chunk, imported right after, so React's DOM renderer stays out of the first paint.
//
// ?autoplay skips the title screen (and the town tour): the browser tests use it to drive the game straight away.

import { createApp } from './app';
import { initAnalytics, uiLoaded, watchUi } from './analytics';
import { loadAvatarModels } from './engine/avatar/models';
import { GAME_DEFS } from './games/registry';
import { loadTownModels } from './town/models';
import './styles/global.css';

const autoplay = new URLSearchParams(location.search).has('autoplay');

// the town's modelled props (public/town/): the town draws with simple shapes at once and swaps these in when they land
void loadTownModels();

const canvas = document.createElement('canvas');
canvas.className = 'wt-view';
canvas.tabIndex = 0;
document.body.prepend(canvas);

const app = createApp(canvas);
const { engine, town } = app;
initAnalytics(app);
// the title screen comes up over the town: until then nothing walks
if (!autoplay) { engine.input.enabled = false; engine.input.touch.show(false); }

const handle: Record<string, unknown> = { app, engine, town, net: app.net, games: app.games, get me() { return town.me; } };
// the registry the running game uses (a test can add a game to it)
if (import.meta.env.DEV) handle.gameDefs = GAME_DEFS;
if (import.meta.env.DEV) {
    // a handle for the browser tests
    (window as unknown as { __wt: unknown }).__wt = handle;
}

// the Blender-made hair, hats and back items (a few hundred KB): the menus wait for them so item pictures have them
// (but never for long: avatars put them on whenever they arrive)
const models = Promise.race([loadAvatarModels(), new Promise((r) => setTimeout(r, 5000))]);

void Promise.all([import('./ui/mount'), models]).then(([m]) => {
    m.mountUi(app, document.getElementById('root')!, { autoplay });
    uiLoaded(); watchUi(m.uiStore);
    if (import.meta.env.DEV) handle.ui = m.uiStore;
});
