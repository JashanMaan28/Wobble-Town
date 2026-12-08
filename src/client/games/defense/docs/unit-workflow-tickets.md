# Unit creation workflow: tickets for the rebuild

These are problems found while adding **Ajit** (`content/units/ajit.ts`, `art/blender/units/ajit/`), the first unit
after Harry & AJ to bring both a new mechanic (sleep) and a modelled look that changes with level. Each ticket says
what went wrong, where it lives, what Ajit did to get round it, and what a fix should do. The workarounds are already
merged into the code; a rebuild should replace them with the general version, then delete the hack.

Paths are from the repository root. Line numbers are as of the Ajit change and will drift.

**Status.** The unit framework (branch `defense/unit-framework`) resolves all but ticket 8; see the Status column.
The current workflow is in `adding-a-unit.md`, `adding-a-mechanic.md` and the `wobble-defense-unit` skill.

| # | Ticket | Area | Priority | Status (unit framework) |
|---|---|---|---|---|
| 1 | A new mechanic touches ten files and no guide says which | core, net, view | High | Resolved: `core/mechanics/`, docs/adding-a-mechanic.md |
| 2 | Unit fields are listed by hand in two constructors | core, net | High | Resolved: `newPlaced` (`core/units.ts`), `u.vars` |
| 3 | Co-op unit snapshots are positional tuples | net | High | Resolved: keyed `SnapUnit` with `v` vars |
| 4 | Units are only re-sent when a hard-coded event list fires | match, net | High | Resolved: per-unit diffs + `ids` (`net/mirror.ts`) |
| 5 | Dev server crashes on Windows (worker SQLite) | tooling | High | Worked round: `npm run harness` (plain Vite); `WT_STATE` documented, unconfirmed |
| 6 | `npm ci` fails on esbuild's install script | tooling | Medium | Documented: `npm ci --ignore-scripts` |
| 7 | No convention for a look that changes with level | view, art | Medium (workaround merged) | Resolved: `tree_lv*`, `level_name`, awakened fallback in `setLevelParts` |
| 8 | Recolouring part of an R6 body fights `merge` / `body_parts` | art | Medium | **Open** |
| 9 | The power model only knows damage-per-cooldown at the top level | balance | Medium | Resolved: mechanic `power` hooks |
| 10 | No per-level power report | balance | Low | Resolved: `npm run power -- <id>` |
| 11 | Animation states and clips are closed unions | view | Medium | Resolved: clip and state names are strings, from mechanics |
| 12 | The anim viewer was written for Harry & AJ | tooling | Low (partly fixed) | Resolved: viewer rebuilt from unit data, posed + live |
| 13 | Box fallback can't show new states or level looks | view | Low | Partly: mechanic stand-ins and states on boxes (`view/mechanics.ts`); boxes still have no per-level look |
| 14 | Building through Blender MCP leaves scenes in the user's open file | art tooling | Medium | Resolved: `run.py` removes what it made (`-keep` to keep); `export_scene` never deletes existing data |
| 15 | `run.py`'s shared namespace makes name clashes silent | art tooling | Low | Mitigated: `run.py` warns on redefined shared names |
| 16 | No shared test helper for "a unit hitting a parked enemy" | tests | Low | Resolved: `duel` (`sim/testkit.ts`) |
| 17 | Awakening rules disagree between the docs and the test | docs | Low | Resolved: any unit may awaken, at the next rarity's budget |
| 18 | `look.weapon` is required even for modelled units | content | Low | Resolved: `look.weapon` optional (`fists`) |

---

## 1. A new mechanic touches ten files and no guide says which

**Problem.** `docs/adding-a-unit.md` covers units built from existing fields. Ajit's sleep needed a new per-level field,
a new per-unit runtime value, two new events and a new animation state. The guide doesn't say where a mechanic goes,
so it was found by grepping for how `stash` / `abil` / `active` were done.

**Files that had to change for one mechanic:**

- `src/client/games/defense/core/defs.ts`: `UnitLevel.sleep`
- `core/stats.ts`: `LevelStats.sleep`, the default, the carry-over in `levelStats`
- `core/state.ts`: `Placed.sleep`, `MatchEvent` gains `'sleep' | 'wake'`
- `core/commands.ts:57`: the `Placed` literal on place
- `core/sim.ts`: the roll in `attack`, skipping and waking in `stepUnits`
- `net/protocol.ts:30` and `net/mirror.ts:13,37,44,47`: the snapshot
- `match.ts:445,457`: the re-send triggers; `match.ts:~738` view state; the HUD card lines; sounds
- `sim/power.ts:71`: the rating
- `view/anim.ts`: `UnitState`, `UnitClip`

**Fix.** Write `docs/adding-a-mechanic.md`, a checklist that follows one field from content through sim, net, view,
HUD and power, using sleep as the worked example. Better still, do tickets 2, 3, 4 and 11, so the checklist shrinks to
"content, sim, view".

**Done when** a new per-unit timer mechanic can be added by following one doc, touching at most five files.

## 2. Unit fields are listed by hand in two constructors

**Problem.** A `Placed` is built in `core/commands.ts:57` (placing) and again in `net/mirror.ts:44` (a mirror seeing a
unit for the first time). Every new runtime field (`stash`, `abil`, `active`, now `sleep`) has to be added to both, and
TypeScript only catches the first because the mirror casts with `as Omit<Placed, 'stats'>`.

**Fix.** One `newPlaced(...)` factory in `core/`, used by both. Drop the cast in the mirror.

**Done when** adding a field to `Placed` without a default fails the typecheck.

## 3. Co-op unit snapshots are positional tuples

**Problem.** `SnapUnit` (`net/protocol.ts:30`) is a 14-slot tuple. `snapUnits` writes it, `applyUnits` destructures it
by position, and the protocol type spells it out. Ajit appended `sleep` as an optional 14th slot so older peers don't
break, which works but makes the order the contract. Reordering anything is a silent desync.

**Fix.** Either a keyed object with short keys (`{ u, o, s, x, z, lv, ... }`) or a single field table
(`[name, encode, decode]`) that drives both directions. Keep it small on the wire. Add a round-trip test in
`net/net.test.ts`: `applyUnits(snapUnits(s))` gives back the same runtime fields for every unit kind.

**Done when** a new runtime field is added in one place and the round-trip test covers it.

## 4. Units are only re-sent when a hard-coded event list fires

**Problem.** The sim sends units in a snapshot only when `unitsChanged` is set. That is set from a hand-kept list of
event kinds (`match.ts:445`), plus a special case for units with timers (`match.ts:457`: stash units always, and now
any unit that is asleep). A new timer that isn't added to either place freezes on other players' screens until some
other unit changes.

**Fix.** Mark a unit dirty when any snapshotted field changes (compare against the last sent values, or have the sim
set a per-unit dirty flag). Send only dirty units. Remove the event list and the `stash || sleep` special case.

**Done when** a co-op test (two `State`s, one mirroring the other) shows a sleeping unit wake on the mirror with no
changes to `match.ts`.

## 5. Dev server crashes on Windows (worker SQLite)

**Problem.** `npm run dev` exits with
`workerd/util/sqlite.c++:661: failed: unable to open database file: SQLITE_CANTOPEN`. Seen in a deep checkout path
(about 200 characters), so Windows `MAX_PATH` is the likely cause. That means `e2e/harness/anim-viewer.html` can't be
reached the documented way, and a unit can't be checked in a real match.

**Workaround used.** Plain Vite with no Cloudflare plugin, from a config outside the repo:
`export default { root: '<repo>', server: { port: 5193 } }`. That is enough for the anim viewer, but not for a match.

**Lead (not tried).** `vite.config.ts:11` already reads `WT_STATE` for the worker's persist path. Setting it to a short
path (`WT_STATE=C:/wt-state`) may fix this.

**Fix.** Confirm the `WT_STATE` lead and document it in the README. Add an `npm run harness` script that serves `e2e/harness`
with no worker, so animation work never depends on the worker starting.

**Done when** the README has a Windows note, and `npm run harness` opens the anim viewer.

## 6. `npm ci` fails on esbuild's install script

**Problem.** `npm ci` failed when `node_modules/@cloudflare/vite-plugin/node_modules/esbuild` ran `node install.js`
(`esbuild --version` errored). There were also `EBUSY` / `EPERM` on `workerd` and `miniflare` folders during cleanup.
This was on Node 22.19, Windows 11.

**Workaround used.** `npm ci --ignore-scripts`. The typecheck, vitest and Vite all worked after that.

**Fix.** Find out why the nested esbuild's check fails (version skew with the top-level esbuild, or antivirus locking
the binary). Pin or dedupe it, and add `engines` to `package.json`. If `--ignore-scripts` is the supported path,
say so in the README.

## 7. No convention for a look that changes with level

**Problem.** Only stash units could look different by level, through `tree1..tree6` and `TREE_TIER`
(`view/models.ts:77`). Ajit's outfit whitens and his eyes brighten every level.

**Workaround merged (keep, but make it first-class).** Any node named `<name>_lv<a>to<b>` shows only at levels a..b:
`setLevelParts` (`view/models.ts:181`), called from `match.ts` where `setTreeLevel` is, and from the anim viewer.
Ajit's file has `ajit_hoodie_lv0to4`, `ajit_hoodie_lv5to6`, `ajit_eyes_lv3to3` and so on. It's documented in
`adding-a-unit.md`.

**Fix.** Make the trees use the same convention (`tree_lv0to0`, and so on), so `TREE_TIER` and the special-cased
`artTree` lookup go away and one mechanism handles both. Have `rig.py` emit the names from a helper
(`level_variant(piece, part, a, b, objs)`), so nobody hand-formats them. Include the awakened level, index 7, in the
range rules.

**Done when** Harry's trees and Ajit's outfit both run through `setLevelParts`, and `TREE_TIER` is gone.

## 8. Recolouring part of an R6 body fights `merge` / `body_parts`

**Problem.** `body()` (`art/blender/units/r6.py`) builds each limb from objects parented under the limb's empty.
`body_parts` (`r6.py:71`) hands `descendants(limb)` to `rig_actor`, which `merge`s them into one mesh
(`rig.py:49,101`). To show a white and a dark hoodie, Ajit had to:

- copy meshes with new materials (`ajit/chars.py:23`, `_recolour`);
- empty the torso mesh itself, because it's the parent of everything on the torso (`hide_mesh`, `chars.py:126`);
- filter every variant object back out of `body_parts` before rigging (`ajit/export.py:109`);
- rig each variant as an extra part with the same pivot as its parent.

**Fix.** Let `body()` take a palette per variant, `body(..., variants={'top': [(0, 4, dark), (5, 6, cream)]})`, and
return parts already split into base objects and variant objects. `body_parts` should then leave variants out by
itself. The torso's body should be a child object, not the parent empty's own mesh.

**Done when** Ajit's `chars.py` loses `_recolour`, `hide_mesh` and the filtering in `export.py`.

## 9. The power model only knows damage-per-cooldown at the top level

**Problem.** `power()` (`sim/power.ts:57`) rates the top level as `damage × hits × area / cooldown`. A unit whose
upgrades don't raise damage (Ajit's only buy uptime) isn't something the model expected. Ajit added
`nap = chance × dur` to the cooldown (`power.ts:71`), but any future "not attacking" time (stuns on the unit, channels,
reloads) will need another edit there.

**Fix.** Rate units by expected attacks per second from one `uptime(levelStats)` function that knows every
reason a unit doesn't attack. Sleep goes in there, and the ability `duration / cooldown` factor from `stashPower`
(`power.ts:110`) moves in too.

## 10. No per-level power report

**Problem.** The content test only checks the top level against the budget. With flat damage, Ajit's curve matters
just as much. To check that level 0 wasn't broken, a throwaway test had to slice `levels` and call `power()` on each
prefix. It showed 2.10 per cash at level 0 against Epics at 2.07 to 2.14.

**Fix.** Add `powerCurve(def)` to `sim/power.ts` and a `npm run power -- <id>` script (or a table in `balance.md`
generated by `calibrate.test.ts`) that prints each level's ratio next to the same-rarity range. Optionally test that
level 0 sits within the rarity's level-0 spread.

## 11. Animation states and clips are closed unions

**Problem.** `UnitState` and `UnitClip` (`view/anim.ts:12,23`) are hard-coded unions. Ajit had to add `asleep`, `doze`
and `wake` to the engine, plus a matching `if` in `match.ts` that maps `u.sleep > 0` to the state.

**Fix.** Let content declare its states: the unit (or its mechanic) says which runtime flag drives which looping
state, and which clips play on entry and exit, e.g. `{ state: 'asleep', when: (u) => u.sleep > 0, enter: 'doze',
exit: 'wake' }`. The summoned/AJ handling in `match.ts` (`fighterOut`) becomes one entry in that table too. Clip names
stay free-form strings; the actor already skips what a file lacks.

**Done when** adding a looping state needs no edit to `view/anim.ts` or `match.ts`.

## 12. The anim viewer was written for Harry & AJ

**Problem.** `e2e/harness/anim-viewer.ts` hard-coded AJ (auto-fire played `attack` on the `aj` actor only), had no
level-look support and no sleep toggle. Other things it still lacks:

- the camera target is fixed (`orbit.target`), so `viewer.look()` can't frame a unit from the side;
- the level list always includes "awakened";
- the clip buttons are a fixed list.

**Already fixed for Ajit.** It calls `setLevelParts`, has an "Asleep (dozers)" toggle, `doze` / `wake` buttons, and
auto-attack uses the unit's own cooldown and actor.

**Fix.** Build the clip buttons and state toggles from the file's clips (and ticket 11's state table). Show
"awakened" only when `def.awaken` exists. Add `viewer.look(pos, target)` and a "frame unit" button.

## 13. Box fallback can't show new states or level looks

**Problem.** When a unit's GLB isn't loaded, it's drawn from boxes. Boxes have no idea of sleep or of level outfits;
Ajit tilts the box body back by hand while asleep (`match.ts`, near `setZzz`).

**Fix.** Give the box model hooks for the state table (ticket 11) with simple defaults (tilt, tint, hide), or accept
that box units don't animate and remove the special cases.

## 14. Building through Blender MCP leaves scenes in the user's open file

**Problem.** `run.py` can be `exec`'d into a running Blender (Blender MCP), and that's how Ajit was built. But it adds
`<unit>` and `<unit>_Export` scenes, collections, materials and NLA actions to whatever file is open. Here that was the
user's saved `HarryAJ.blend`. Cleaning up meant deleting the scenes by hand and running `orphans_purge`, which can
also purge the user's own unused data.

**Fix.** Add `-cleanup` to `run.py` (or make `-export` default to it): build into a temporary scene and remove exactly
what it created (track the datablocks it made) when done. Document the MCP invocation, including setting
`sys.argv` and `WT_TMP`, in `art/blender/README.md`. Today it's only a comment in `run.py`.

## 15. `run.py`'s shared namespace makes name clashes silent

**Problem.** `run.py` `exec`s the shared modules and the unit's files into one namespace (`run.py:29-33`). A
second definition silently wins. The README tells you to prefix preview-only names with `PREVIEW_`; Ajit also
prefixed his constants `AJIT_` to be safe. Nothing warns about a clash with `lib.py` / `rig.py` names (`S`, `SC`,
`FPS`, `M`, `body`, `eyes` are all easy to shadow).

**Fix.** Have the shared modules be real modules (import them), or at least make `run.py` warn when a unit file
redefines a shared name.

## 16. No shared test helper for "a unit hitting a parked enemy"

**Problem.** To test sleep, `core/core.test.ts` (the `dozers` block at the end) had to: place a unit, force
`phase = 'run'`, cancel waves, and re-park an enemy with huge HP in front of the unit every tick. Every mechanic test
that needs "this unit attacking for N seconds" will rewrite this.

**Fix.** Add a `duel(unitId, { level, seconds, enemy })` helper in a test utilities file that returns the events and
the final `Placed`. Use it in the dozer tests and the existing attack tests.

## 17. Awakening rules disagree between the docs and the test

**Problem.** `docs/adding-a-unit.md:92` says only the five launch Rares and AJ & Harry awaken. The test
(`content/content.test.ts:29-31`) allows any Rare or any stash unit. A new Rare or stash unit gets conflicting
guidance.

**Fix.** Decide the rule with the user, then make the doc and the test say the same thing (an allow-list of ids in
the test, if it really is a closed set).

## 18. `look.weapon` is required even for modelled units

**Problem.** `UnitLook.weapon` (`core/defs.ts`) is required, and must be one of 16 box-weapon names. A modelled unit
with no weapon (Ajit attacks with a hip thrust) still has to pick one (`'fists'`) for the box fallback.

**Fix.** Make `weapon` optional when `model` is set, with a sensible box default.
