# Beau Games: Wobble Town

A blocky town to walk around with friends, with ten minigames, playable in a browser on desktops,
Chromebooks and phones. Online play runs on Cloudflare's free plan; matches run peer-to-peer.

Everything lives in [`app/`](app/):

- [`app/README.md`](app/README.md): run it, check it, deploy it.
- [`app/ARCHITECTURE.md`](app/ARCHITECTURE.md): how it is put together and why.

```bash
cd app
npm install
npm run dev
```

## The old version

Before this rewrite the game was single HTML files assembled by patch scripts (Wobble Town plus
standalone Soccer, Volleyball, Rooftops, Clash, World 3D, Smash and the Wobbly Hub), with its own
server. All of that is still in git history: see the `main` branch before the rewrite was merged
(commit `8f037af`). Comments in the code that mention `build/...` files or `wobble-town.html` refer
to that version.
