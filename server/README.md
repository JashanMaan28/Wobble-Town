# Wobble Town multiplayer server

This is the online backend for `wobble-town.html`. It runs as one Cloudflare Worker plus one Durable Object, which is the shared world everyone joins. The game itself stays a single HTML file that you can download and open. It connects to this server over a WebSocket.

When you're connected:

- **Town:** you see other real players walking around, with their avatars, names, emotes and chat bubbles. Cars are shared, so whoever is driving a car moves it for everyone. Cars you spawn show up for everyone too, and anyone can hop in as a passenger (3 seats per car).
- **Friends and parties:** add people as friends (Esc → Friends). Your friend list is saved in your browser. Friends get a green ★ name tag, and they're highlighted in every lobby. Invite people to a party (up to 8). When the party leader opens a minigame lobby, the rest of the party follows them in. In team games (Brawl 2v2/3v3, Wobble Strike), the party plays on the same team when it fits.
- **Wobble Brawl, Wobble Kart and Wobble Strike:** each one gets an online lobby. The first person in the lobby is the host. The host picks the settings and starts the match, and bots fill the empty spots. Everyone else picks their own champion, kart colour or agent.
- **Offline:** if the server can't be reached, the game keeps working fully offline.
- **Party chat:** party members can talk privately: type `/p hello`, or press `Tab` in the chat box to switch between everyone and your party.
- **Word filter:** chat, party chat and names go through a word filter (`src/filter.js`, which the game also uses). Bad words in chat become `####`; a bad name is swapped for a `Wobbler123`-style one.
- **Admin:** the owner can log in to an admin panel (see below) to send announcements, set a message of the day, and mute, rename, kick or ban players.
- **Watching:** anyone can watch a match that's on (Games menu → 👁 Watch, or Esc → People → Watch). Watchers get the match's messages but can't send any; the host sends a late watcher a snapshot. Every game supports it: Brawl, Kart, Strike, Prop Hunt, Paint & Seek, and Wobble Bluff (from the café).
- **Ready up:** in an online lobby, press `R` or click Ready. When everyone is ready the game starts by itself.
- **Away:** after 3 minutes without input you're marked 💤 for everyone and taken out of lobbies that haven't started.
- **Where everyone is:** the player list, Esc → People and the Games menu show who's in town, in a lobby, playing, waiting or watching, with Go to / Join / Watch / Ask to join.

## Deploy it (about 5 minutes)

You need [Node.js](https://nodejs.org) 18 or newer and a free [Cloudflare account](https://dash.cloudflare.com/sign-up).

1. Install the tools. Open a terminal in this `server` folder and run:

   ```bash
   npm install
   ```

2. Log in to Cloudflare. A browser window opens for you to sign in:

   ```bash
   npx wrangler login
   ```

3. Deploy:

   ```bash
   npx wrangler deploy
   ```

   At the end, Wrangler prints your server's address, something like `https://wobble-town-server.YOUR-NAME.workers.dev`.

4. Check that it's up by opening `/status` on that address (for example `https://wobble-town-server.YOUR-NAME.workers.dev/status`). You should see something like `{"ok":true,"server":"wobble-town","online":0,...}`.

## Admin panel

The admin login uses a password that only lives on Cloudflare, as a Worker secret. It's never in the game file or this repository.

1. Set your password (pick a long one; you'll be asked to type it):

   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   ```

   Run it again any time to change the password. Until it's set, the admin login says it isn't set up.

2. In the game, connect to the server, open chat, and type `/admin`. Enter the password. The server checks it, and 5 wrong tries from the same address lock the login for 10 minutes.

3. Once you're in, a 🛡️ **Admin** button appears at the top. The panel has:
   - **Announcement:** a big banner on everyone's screen, and a line in chat.
   - **Message of the day:** shown to everyone when they connect. It stays until you clear it.
   - **Players:** for each player online, **Go to** (teleport to them), **Bring** (pull them to you), **Mute** (for the time you pick), **Rename**, **Kick** (they can come back after 2 minutes) and **Ban** (1 hour, 1 day, 1 week or forever). Kick and ban reasons are shown to the player.
   - **Bans:** the list, with **Unban**.
   - **Clear everyone's chat**, and **Log out**.

Bans and mutes are tied to the player's device (a random id saved in their browser), so clearing their browser data gets around them. **Ban the network too** also blocks their internet address. Be careful with it: everyone at a school or on the same home wifi shares that address.

For local testing with `wrangler dev`, put `ADMIN_PASSWORD=something` in a `.dev.vars` file in this folder. Git already ignores that file.

## Connect the game

There are two ways to connect:

- **Each player sets it once:** open `wobble-town.html`, press `Esc`, go to **Settings**, paste the address into **Multiplayer server**, and click **Connect**. The game remembers it in that browser. The chip at the top left shows `● 3 online` when it's working.
- **Bake it into the file so friends don't have to do anything:** open `wobble-town.html` in a text editor and search for:

  ```js
  const MP_DEFAULT = '/*MP_SERVER*/';
  ```

  Replace it with your address and save:

  ```js
  const MP_DEFAULT = 'wss://wobble-town-server.YOUR-NAME.workers.dev';
  ```

  Share that copy of the file. Anyone who opens it connects automatically. They can still change it, or turn **Play online** off, in Settings.

`https://`, `wss://` and a bare `name.workers.dev` all work in either place.

## Try it locally first (optional)

```bash
npx wrangler dev
```

This runs the server on your own computer at `http://localhost:8787`. Put `localhost:8787` in the game's **Multiplayer server** setting, and open the HTML file in two browser windows to play against yourself.

## Costs

This fits Cloudflare's **free plan**. SQLite-backed Durable Objects are included, with 100,000 requests a day. Incoming WebSocket messages are billed at 20 messages to 1 request.

- **In town:** a player sends about 10 updates a second, and only while moving. That's about 1,800 requests an hour.
- **In a minigame:** a player sends about 35 updates a second, roughly 6,300 requests an hour.

A small group of friends playing for a few hours a day stays well inside the limit. If you go over, new messages are refused until the daily reset (00:00 UTC). The game then shows "reconnecting…" and keeps working offline.

To change anything, edit `src/index.js` and run `npx wrangler deploy` again.

## How it works

- **Server (`src/index.js`):**
  - **World:** one `World` Durable Object holds everyone's connection using the WebSocket Hibernation API, so an idle world costs nothing.
  - **Players:** it tracks who's online and where they are in town.
  - **Lobbies:** it runs one lobby per minigame: members, host, settings, picks, and start and end.
  - **Relay:** it passes in-match messages between the players in that match.
  - **Parties:** it keeps who's in which party and who leads it, and tells the party to follow when the leader joins a lobby. It also passes friend requests between two players.
  - **Rules it enforces:** only the host can change settings or start, and it limits message sizes and rates.
  - **Host handover:** if the host leaves, the next player in the lobby takes over, including the bots.
- **Clients:** each player's game simulates their own character and sends its state about 20 times a second. The host's game also runs the bots.
  - **Brawl and Wobble Strike:** a hit on another player is sent to that player's game, which applies the damage (and knockback, or shields), so it feels right for the person being hit.
  - **Wobble Strike rounds:** the host's game decides the rounds, the Core (plant, defuse, explosion) and the score, and tells everyone. Each player's game handles their own credits and buying. Abilities are cast by their owner and rebuilt on every screen.
  - **Kart:** other karts are predicted forward from their last speed, so they don't lag behind at 150 mph.
  - **Prop Hunt and Paint & Seek:** the host's game runs the bots, the phases, the timer, health and the score. Each player sends their own position and prop or paint.
  - **Wobble Bluff:** the host's game deals and keeps every hand, and sends each player only their own cards. Plays and bluff calls go to the host, which checks them and tells everyone the result.

**Trust:** the server trusts the players' games, which is fine for friends but not cheat-proof. Server-side checks would be the next step if you open it to strangers.

## Limits

- **Players:** up to 40 can be online at once (change `MAX_PLAYERS` in `src/index.js`).
- **Matches:** Brawl takes up to 6 humans, Kart up to 8, Wobble Strike up to 10 (5 v 5), Prop Hunt and Paint & Seek up to 10, and Wobble Bluff 4 (one per chair). Extra players in a lobby join the next match.
- **One match at a time:** each minigame runs one match at a time. If one is in progress, people who open that lobby wait for the next round.

## Updates

The server also hosts the game, so every copy updates itself:

- **Play in a browser:** open `https://wobble-town-server.YOUR-NAME.workers.dev/`. You always get the newest version.
- **`/version.json`:** says which build is newest, and `/wobble-town` is that build.
- **Downloaded copies:**
  - A downloaded `wobble-town.html` checks `/version.json` a few seconds after starting, and again every 20 minutes.
  - When there's a newer build, it downloads it in the background, saves it in the browser, and shows **🆕 update ready · Restart now · Save new file**.
  - After that, the old file always starts the saved newer build, even offline.
  - **Save new file** replaces the file on disk, if you want the actual file updated too.
- **Settings → Version:** shows which build you're running and has a **Check for updates** button.
- **Escape hatch:** open the file with `?noupdate` at the end of its address to run exactly that file and skip any saved update.

### Publishing a new version

```bash
cd build && ./publish.sh "what changed"
```
```bash
cd server && npx wrangler deploy
```

`publish.sh` builds the game with a new build number (the date and time) and puts it in `server/public/`, together with `version.json`. The note you give becomes the text on the update banner. `wrangler deploy` uploads the server with the game bundled inside it.
