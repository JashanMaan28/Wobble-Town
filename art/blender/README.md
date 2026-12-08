# Avatar accessories (Blender)

Every avatar accessory is modelled, UV-unwrapped and textured in Blender from code, then exported to
`public/avatar/{hair,hat,face,neck,shoulder,back}.glb`:

- **Hair** (17): Curtain Fringe, Messy Anime, Spiky Hero, Fluffy, Side Part, Curly Top, Buzz Cut, Side Swoop, Wolf Cut,
  Bob, Messy Bun, Space Buns, Afro, Long Straight, Long Waves, Ponytail, Twin Tails
- **Hats** (17): Cap, Backwards Cap, Beanie, Cat Beanie, Bucket Hat, Frog Hat, Cowboy Hat, Top Hat, Witch Hat, Straw Hat,
  Crown, Tiara, Headphones, Halo, Devil Horns, Bunny Ears, Sprout
- **Face** (8): Shades, Round Glasses, Heart Shades, Star Shades, Cyber Visor, Ski Goggles, Face Mask, Eye Patch
- **Neck** (7): Scarf, Gold Chain, Bow Tie, Pearls, Bandana, Neck Phones, Bell Collar
- **Shoulder pets** (6): Kitty, Duckling, Parrot, Froggy, Slime, Baby Dragon
- **Back** (10): Angel Wings, Bat Wings, Fairy Wings, Backpack, Cape, Katana, Guitar, Jetpack, Teddy Pack, Skateboard

It runs headless; there's no need to open Blender (Windows path shown, any Blender 4.2+ works):

```bash
B="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"
"$B" -b --factory-startup --python art/blender/accessories.py                 # every item -> public/avatar/*.glb (~5 min)
"$B" -b --factory-startup --python art/blender/accessories.py -- -preview     # every item, contact sheets only
"$B" -b --factory-startup --python art/blender/accessories.py -- hair kpop    # just these categories or ids, sheets only
"$B" -b --factory-startup --python art/blender/accessories.py -- face -export # rebuild one category's file
```

Contact sheets (front and back of every item on a stand-in avatar) go to `$WT_TMP` (default `%TEMP%/wt_accessories`).

## Files

| File | What's in it |
| --- | --- |
| `accessories.py` | the entry point: builds the picked items, then exports or renders sheets |
| `common.py` | the scene, shape helpers, hair locks, the painted materials, the bake and the export |
| `hair.py`, `hats.py`, `face.py`, `neck.py`, `shoulder.py`, `back.py` | the items, one `@item(cat, id)` function each |
| `preview.py` | the contact sheets |

## How an item is made

1. **Model.** Shapes built in code, in the avatar's own coordinates. Hair is chunky, Roblox-style clumps: `lock()` sweeps
   a pointed, flattened tube along a spline, and `arc()` / `on_head()` lay paths over the (rounded-cube) scalp, on top of
   a `hair_cap()` cut along a smooth hairline. Straps and bands hug the head with `strap()`.
2. **Paint.** Every vertex carries a `paint` colour (darker roots, clump sides and undersides, panel seams, stitches),
   multiplied into a procedural material: hair strands and a highlight band, knit, felt, straw, stripes, dots, metal.
3. **UV unwrap.** Smart UV Project on each part, after decimating it to a polygon budget for the web.
4. **Bake.** Colour and ambient occlusion (against a stand-in avatar) are baked into one texture per part.
5. **Export.** Draco-compressed GLB with WebP textures.

Each item is meshes named `<id>__<group>`. `tint` and `gloss` (shiny, for hair) have a grey texture the game multiplies by
the player's colour (hair, hat, back, or the accessory colour for face, neck and shoulder items); `fixed`, `metal` and
`glow` keep their painted colours.

To add an item: write an `@item('<cat>', '<id>')` function returning `{group: [objects]}` in the right file, then add the
id to the matching `MODEL_*` list and its name to `NICE` in `src/client/engine/avatar/items.ts`. Ids must be unique
across every category. If a new hairstyle sticks up a lot, give it a `HAIR_LIFT` so hats sit on top.
