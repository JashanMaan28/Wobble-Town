# Beau Games

Browser games. Each game is a single HTML file: download it and open it, or play the hosted copy.

## The games

| File | What it is |
|---|---|
| `wobble-town.html` | **Wobble Town**: a blocky town to explore, with minigames: Wobble Brawl (platform fighter), Wobble Kart (racing), Wobble Strike (tactical team shooter) and Wobbly Soccer in the arcade, plus Wobbly Smash (arena badminton, on the little court at the west end of Main Street), Prop Hunt (hide as a prop), Paint & Seek (paint yourself to blend in) and Wobble Bluff (a bluffing card game at the Bluff Café table). Online multiplayer through the server in `server/`. |
| `wobbly-soccer.html` | Wobbly Soccer |
| `wobbly-volleyball.html` | Wobbly Volleyball |
| `wobbly-rooftops.html` | Wobbly Rooftops |
| `wobble-clash.html` | Wobble Clash |
| `wobble-world-3d.html` | Wobble World 3D |
| `wobbly-smash.html` | **Wobbly Smash** on its own (it's also a minigame in Wobble Town): 3D arena badminton against bots (1v1, 2v2, 3v3). Swing, charge smashes, set, dash, jump, a power and an ultimate. Built from `build/smash_template.html` by `build/build_smash.py`. |
| `wobbly-hub.html` | Wobbly Hub: a shared world in front of the games (uses Supabase Realtime, see `supabase/`) |

**Play online:** https://wobble-town-server.beaurossyan7.workers.dev/ always has the newest Wobble Town. Downloaded copies update themselves.

## Folders

- **`server/`:** the Cloudflare Worker + Durable Object for Wobble Town multiplayer. It also hosts the game and its update info. See [`server/README.md`](server/README.md) for deploying.
- **`build/`:** the sources and scripts that produce the HTML files. Wobble Town is built by patching a base template (`town_template.before-brawl.html`) with each feature's patch script; the Wobble Strike code is in `build/tac/`. Riding in cars is `build/patch_town_cars.py`; friends and parties are `build/social_js.txt` (wired in by `build/patch_town_social.py`). Newer minigames plug in through the minigame registry, `build/games_js.txt` (wired in by `build/patch_town_games.py`): each one is `build/<id>_js.txt` / `_css.txt` / `_html.txt` plus `build/patch_town_game_<id>.py`, which `rebuild.sh` picks up automatically (`prop` = Prop Hunt, `camo` = Paint & Seek, `cards` = Wobble Bluff, `smash` = Wobbly Smash). Party chat, the Games menu (`G`), announcements and the admin panel are `build/extras_js.txt` and `build/admin_js.txt` (wired in by `build/patch_town_extras.py`). The word filter is `server/src/filter.js`, shared by the server and the game. Watching matches is `build/watch_*` (Brawl/Kart and Strike) plus each newer game's `watch` hook; the performance settings (auto quality, adaptive resolution) are `build/perf_js.txt` + `build/patch_town_perf.py`, which runs last.
- **`supabase/`:** database policies for the Wobbly Hub.
- **`WOBBLY_STYLE.md`:** the shared look-and-feel guide for the games.

## Building Wobble Town

You need Python 3 and Node.js 18+.

```bash
cd build && npm install
```

Test build (writes `.wt-test.html`, with a test hook for automated checks):

```bash
cd build && ./rebuild.sh --test
```

Release build (writes `wobble-town.html`):

```bash
cd build && ./rebuild.sh --server wss://wobble-town-server.beaurossyan7.workers.dev
```

## Publishing an update

```bash
cd build && ./publish.sh "what changed"
```

```bash
cd server && npx wrangler deploy
```

`publish.sh` builds with a new build number, copies the game into `server/public/` and writes `version.json`. Deploying the server makes every copy of the game offer the update.
