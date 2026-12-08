# Avatar accessories (Blender)

`accessories.py` models, textures and exports the Blender-made avatar items: 10 hairstyles, 13 hats and
3 back items. It runs headless with Blender's Python module, so there's no need to open Blender:

```bash
python3.11 -m pip install bpy               # once (Blender 5 as a Python module; needs Python 3.11)
python3.11 art/blender/accessories.py       # writes public/avatar/{hair,hat,back}.glb
PREVIEW=1 python3.11 art/blender/accessories.py   # instead: render contact sheets to $TMPDIR/wt_accessories
python3.11 art/blender/accessories.py bow fedora  # just these items (quick iteration)
```

## How an item is made

1. **Model**: shapes built in code (rounded shells that hug the head, tapered hair locks, curved tubes, discs and
   domes bent with small vertex functions), in the avatar's own coordinates.
2. **Material**: procedural Blender shaders (hair strands, felt, brushed metal, stripes, gradients).
3. **UV unwrap**: Smart UV Project on each part.
4. **Bake**: the shader colour and ambient occlusion (against a stand-in avatar) are baked into one texture.
5. **Export**: decimated to a polygon budget, Draco-compressed GLB with JPEG textures.

Each item is meshes named `<id>__<group>`. A `tint` mesh has a grey texture that the game multiplies by the
player's chosen colour; `fixed`, `metal` and `glow` keep their painted colours. To add an item: write a
`hair_*`, `hat_*` or `back_*` function, add it to `BUILD`, add its id to `MODEL_HAIRS`, `MODEL_HATS` or
`MODEL_BACKS` and its name to `NICE` in `src/client/engine/avatar/items.ts`.
