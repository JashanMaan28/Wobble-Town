---
name: wobble-defense-unit
description: Create or change a Wobble Defense unit (src/client/games/defense) end to end: design it with the user, write its content file, add or reuse mechanics (stash, summon, sleep, or a new one), balance it with the power report, test it with duel, model it in Blender (art/blender/units, Blender MCP or headless), and check it in the unit viewer. Use whenever someone asks for a new defense unit or tower, a character "inspired by" someone, a unit that does something unusual (naps, summons, harvests, transforms), or a change to an existing unit's look, behaviour or balance.
---

# Making a Wobble Defense unit

The game is in `src/client/games/defense/`. Read `docs/adding-a-unit.md` first; it is the reference this skill
follows. A unit is one data file. Anything unusual it does is a **mechanic** (`core/mechanics/`) that the unit
turns on with a level field. The rest of the game (sim, co-op, card, HUD, power, bot, viewer) picks up both
without changes. If you find yourself writing unit-specific logic in `sim.ts`, `match.ts`, `hud.tsx` or `net/`,
stop and write a mechanic instead (`docs/adding-a-mechanic.md`). The known exceptions are small and generic: a
sound or effect for a new action name (`match.ts`, `onEvents`), and a new button colour or icon. Hooks that don't
exist yet (multipliers, on-kill, leaks, enemy effects) are core changes: agree them with the user first.

## 1. Design it with the user, before any code

Ask (one round, AskUserQuestion) whatever the request leaves open:

- **Rarity** (rare / epic / legendary / mythic) and **role**: damage, control, support, farm, or a mix.
- **How it attacks**: range, shape (single, circle, cone, line, full), speed, ground or hill, flyers.
- **What's unusual about it**, and whether an existing mechanic covers it:
  - `stash`: income goes into a tree that's harvested by hand, and hits add a share of it;
  - `summon`: only fights while a fighter is out, called from the card;
  - `sleep`: naps after attacks.
  
  Mechanics combine (Harry is `stash` + `summon`).
- **What upgrades do**: more damage, or something else (Ajit's only cut his naps). And whether it awakens; any unit
  may, priced at the next rarity's budget.
- **Looks**: boxes (colours plus a weapon) or a Blender model, and how the look changes with level.

A `stash` unit must also be `kind: 'stash'` with a `fruit` name per level (the farm rules and payback test key on it).

Don't pick these for them when they matter to the user; do pick sensible defaults for the rest and say so.

## 2. Mechanics

Reuse an existing mechanic when it fits, with its spec in the level where it starts. For something new, write
`core/mechanics/<name>.ts` by the template and checklist in `docs/adding-a-mechanic.md`:

- one line in `MECHANICS` (`core/mechanics/index.ts`);
- a view in `view/mechanics.ts` only if it needs stand-ins or extras;
- a `pose` on every state;
- `power` hooks;
- a `bot` hook for each action.

Mechanic rules must be deterministic: use `roll()`, never `Math.random`.

## 3. The content file

Copy the closest unit in `content/units/`, then fill in the fields (`docs/adding-a-unit.md` §2):

- exactly 7 levels, with rising upgrade costs;
- each level lists only what changes;
- a `note` on levels that add something;
- `look` colours even for modelled units, because they draw boxes until the file loads.

Put a comment at the top saying what the unit is and how it's priced.

## 4. Balance

```bash
npm run power -- <id>
npx vitest run -c vitest.unit.config.ts src/client/games/defense/content
```

The top level, and the awakened level against the next rarity, must be within 1 ± 0.1. Tune `damage` (scale by
1 ÷ ratio: the report's ratio is already rating ÷ budget) or the mechanic's numbers. Show the user the curve when the design has a deliberate shape (strong
early, weak early).

## 5. Test

Add a `duel` test for anything the unit does that others don't (`sim/testkit.ts`):

```ts
const d = duel('<id>', { level: 6, seconds: 120 });
expect(d.acts.sleep).toBeGreaterThan(0);
```

Run the defense tests: `npx vitest run src/client/games/defense`. The balance suite takes about a minute.

## 6. A Blender model (if modelled)

Read `art/blender/units/README.md`. Make `art/blender/units/<folder>/`:

- the character with `body()` from `r6.py`;
- level looks named with `level_name(base, a, b)`;
- `export.py` with `OUT` and `export_unit(path)`, whose clips are named for the game.

The clips are:
- `idle`, `place`, `upgrade` and `attack` for every unit;
- plus whatever its mechanics declare: `summon` / `summoned` / `dismiss`, `harvest`, `doze` / `asleep` / `wake`.

Build it:

- **Headless:** `blender -b --factory-startup --python art/blender/units/run.py -- <folder> -export`.
- **Through Blender MCP:** set `sys.argv` and `exec` `run.py` (README). It removes what it made from the open file.
  Never save the user's open file, and test changes to `run.py` or `rig.py` headless first.

Then set `look.model`. Keep each level under about 20k triangles on screen.

## 7. Look at it, and show the user

```bash
npm run harness     # /e2e/harness/anim-viewer.html?unit=<id>
```

Use the browser pane to check:

- every clip;
- every mechanic state (Posed);
- every level, awakened included;
- Live mode (it attacks, its mechanics fire, and its buttons work).

The HUD portrait is rendered from the model automatically. Take a screenshot for the user.

## 8. Finish

- `npx tsc -p tsconfig.client.json --noEmit` and the defense tests pass.
- Add the unit to the table in `docs/adding-a-unit.md`, and a new mechanic to its mechanics table.
- Write down anything about the workflow that fought you, as a ticket in `docs/unit-workflow-tickets.md`.
- Commit or push only when the user asks.

## Windows notes

- `npm ci --ignore-scripts` if esbuild's install script fails.
- `npm run dev` may fail with `SQLITE_CANTOPEN` in deep folders; `npm run harness` doesn't need the Worker.
