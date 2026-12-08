# Rigs, animation clips and export for Wobble Defense unit models (src/client/games/defense/view/models.ts).
#
# A unit model is built from code in Blender (see run.py; harry_aj/ is an example), then exported as one Draco-compressed GLB.
# Characters are rigged the Roblox R6 way: no skinning, every body part is its own node with its origin at its
# joint, so a clip only turns and moves whole parts. Conventions the game relies on:
#
#   <actor>                      an empty: the character (e.g. harry). The game plays its clips on it.
#     <actor>_torso              pivot at the waist
#       <actor>_head             pivot at the neck
#       <actor>_armL / _armR     pivot at the shoulder
#       <actor>_<prop>           held props (e.g. aj_rifle), pivot at the grip
#     <actor>_legL / _legR       pivot at the hip
#
# The rest pose is baked into the meshes, so every node rests at rotation 0 and a clip's keys are offsets
# from rest. Clips are named "<actor>.<clip>". The game knows these clips (UnitClip in view/anim.ts):
#
#   idle       loops while nothing else plays
#   place      once, when the unit is put down
#   attack     once per attack (never cuts into another one-shot)
#   summon     once, when the unit's ability goes out
#   summoned   loops instead of idle while the ability is out
#   dismiss    once, when the ability ends (then back to idle)
#   harvest    once, when the owner collects a stash
#   upgrade    once, on every upgrade
#
# While a loop other than idle is the actor's state, "<state>_<clip>" is played in place of <clip> if the actor
# has it (aj.summoned_attack: AJ shoots from where the summon left him, not from his resting spot).
# A mechanic (src/client/games/defense/core/mechanics/) adds its own clips and looping states: summon / summoned /
# dismiss (a summoned fighter), harvest (a stash), doze / asleep / wake (sleep). Any clip name works: the game plays
# whatever the unit's mechanics ask for and skips what the file lacks.
#
# A node that should show only at some upgrade levels is named "<name>_lv<a>to<b>" (level_name): an outfit, a tree
# that grows. Level 0 is placed, 6 the top upgrade, 7 awakened. A part shows only in its own range, except that an
# awakened unit with no part of a name for level 7 keeps the one that covers 6 (so a file without awakened parts
# keeps its top look). export_glb refuses `.001` names and malformed level parts (check_names).
# Props that only show up in some clips (a phone, a muzzle flash) rest scaled to nothing (hide_at_rest) and are
# scaled up by those clips. An actor doesn't need every clip: the game skips what it lacks.
# Run by run.py after lib.py.
import contextlib
import os

FPS = 30
S = 0.62   # modelling units (the R6 body is about 5.5 tall) -> studs; a unit may set its own


def level_name(base, a, b):
    """the node name for a part shown at upgrade levels a..b (0 placed, 6 top, 7 awakened)"""
    assert 0 <= a <= b <= 7, (base, a, b)
    return f'{base}_lv{a}to{b}'


def tri_count(objs):
    return sum(len(p.vertices) - 2 for o in objs if o.type == 'MESH' for p in o.data.polygons)


def descendants(o):
    out = [o]
    for ch in o.children:
        out += descendants(ch)
    return out


def merge(name, objs, origin, scn, budget):
    """one mesh object from many (each keeps its own material), in studs, its origin at `origin` (world, preview
    units); collapse-decimated to `budget` triangles"""
    to_local = Matrix.Scale(S, 4) @ Matrix.Translation(-origin)
    bm = bmesh.new()
    mats = []
    for o in objs:
        if o.type != 'MESH' or not o.data.polygons:
            continue
        me = o.data.copy()
        me.transform(to_local @ o.matrix_world)
        if o.matrix_world.determinant() < 0:
            me.flip_normals()
        m = me.materials[0] if me.materials else None
        if m not in mats:
            mats.append(m)
        me.polygons.foreach_set('material_index', [mats.index(m)] * len(me.polygons))
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    o = bpy.data.objects.new(name, me)
    scn.collection.objects.link(o)
    o.location = origin * S
    t = tri_count([o])
    if t > budget:
        md = o.modifiers.new('dec', 'DECIMATE')
        md.ratio = budget / t
        md.use_collapse_triangulate = True
        dg = scn.view_layers[0].depsgraph
        dg.update()
        new = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
        o.modifiers.clear()
        o.data = new
        bpy.data.meshes.remove(me)
    return o


def marker(name, parent, loc_world, origin, size, scn):
    """an empty the game reads (fruit spots, a muzzle): at loc_world, inside a node whose origin is `origin`"""
    e = bpy.data.objects.new(name, None)
    scn.collection.objects.link(e)
    e.empty_display_size = 0.5
    e.parent = parent
    e.location = (Vector(loc_world) - origin) * S
    e.scale = (size, size, size)
    return e


def rig_actor(name, parts, origin, scn, budget):
    """an actor node with a part per joint. parts: [(part, parent part or None, pivot (world), [objects])];
    the budget (triangles) is shared out by each part's size. Returns {name: node} including the actor itself"""
    root = bpy.data.objects.new(name, None)
    scn.collection.objects.link(root)
    root.empty_display_size = 1.0
    root.location = origin * S
    total = max(1, sum(tri_count(objs) for _, _, _, objs in parts))
    nodes, pivots = {name: root}, {name: origin}
    for part, parent, pivot, objs in parts:
        o = merge(part, objs, pivot, scn, max(150, int(budget * tri_count(objs) / total)))
        par = parent or name
        o.parent = nodes[par]
        o.location = (pivot - pivots[par]) * S
        nodes[part], pivots[part] = o, pivot
    for o in nodes.values():
        # the rest location: clip() keys from it (o.location drifts once NLA tracks evaluate), and it goes into the
        # file as an extra, since the exporter writes the nodes' static transforms in whatever pose it last evaluated
        o['rest'] = tuple(o.location)
    return nodes


REST_HIDDEN = 0.001


def hide_at_rest(o):
    """a prop that is only there in some clips: it rests scaled to nothing (the game reads `rest_scale`)"""
    o.scale = (REST_HIDDEN,) * 3
    o['rest_scale'] = REST_HIDDEN


def poses(*frames):
    """clip() keys from whole poses: frames are (t, {node: (rot, loc[, scale])}). A node named in any frame is
    keyed at every frame, at rest where that frame leaves it out."""
    names = {n for _, p in frames for n in p}
    return {n: [(t, *p[n]) if n in p else (t, None, None) for t, p in frames] for n in names}


def plus(pose, extra):
    """a pose with offsets added: rotations and locations add, a scale replaces"""
    out = dict(pose)
    for n, (rot, loc, *sc) in extra.items():
        r0, l0, *s0 = out.get(n, (None, None))
        rot = tuple(a + b for a, b in zip(r0 or (0, 0, 0), rot or (0, 0, 0)))
        loc = tuple(a + b for a, b in zip(l0 or (0, 0, 0), loc or (0, 0, 0)))
        out[n] = (rot, loc, *(sc or s0))
    return out


def clip(actor, name, nodes, keys, length):
    """a clip "<actor>.<name>" of `length` seconds. keys: {node: [(t, rot, loc[, scale])]}, rot an XYZ euler
    (radians), loc an offset (studs) from rest and scale a uniform scale, None for rest. Every node of the actor
    is keyed, at rest if not listed, so a clip never leaves a part where another clip put it. Keep key times on
    whole frames (1/FPS) where a key must land exactly (a flash that shows for one frame)."""
    track = f'{actor}.{name}'
    for nname, o in nodes.items():
        ks = keys.get(nname) or [(0, None, None), (length, None, None)]
        rest = Vector(o['rest']) if 'rest' in o else o.location.copy()
        rest_scale = o.get('rest_scale', 1.0)
        scaled = 'rest_scale' in o or any(len(k) > 3 and k[3] is not None for k in ks)
        o.rotation_mode = 'XYZ'
        ad = o.animation_data or o.animation_data_create()
        act = bpy.data.actions.new(f'{nname}|{track}')
        ad.action = act
        for t, rot, loc, *sc in ks:
            f = round(t * FPS, 3)
            o.rotation_euler = rot or (0, 0, 0)
            o.location = rest + Vector(loc or (0, 0, 0))
            o.keyframe_insert('rotation_euler', frame=f)
            o.keyframe_insert('location', frame=f)
            if scaled:
                o.scale = (sc[0] if sc and sc[0] is not None else rest_scale,) * 3
                o.keyframe_insert('scale', frame=f)
        o.location = rest
        o.rotation_euler = (0, 0, 0)
        o.scale = (rest_scale,) * 3
        ad.action = None
        tr = ad.nla_tracks.new()
        tr.name = track
        st = tr.strips.new(track, 0, act)
        st.action_frame_start, st.action_frame_end = 0, length * FPS
        tr.mute = False


@contextlib.contextmanager
def export_scene():
    """A new "<unit>_Export" scene to build the game model in: `with export_scene() as (scn, work):` model into
    the `work` collection, rig_actor / merge from it (they add to the scene's top level), key clips, export_glb.
    SC points at the scene meanwhile.

    Node names must come out exact ("harry", "tree_lv0to0"), so any object already in the file under the name
    of one of ours (an older export scene saved in the open file) is renamed aside while this runs and named back
    after. Nothing that was there is deleted. Unless run.py was given -keep, the new scene's objects are removed on
    the way out (run.py removes the rest of what the run made)."""
    global SC
    old = SC
    # bpy.data.objects re-sorts as names change: take the list (and every name) first. Only names an export node
    # could have are moved aside, each to a name no object has.
    aside = {o: o.name for o in list(bpy.data.objects) if _export_name(o.name)}
    taken = {o.name for o in bpy.data.objects}
    for i, o in enumerate(aside):
        tmp = f'~wt_aside_{i}'
        while tmp in taken:
            tmp += '_'
        o.name = tmp
    scn = bpy.data.scenes.new(f'{SCN}_Export')
    SC = scn
    try:
        yield scn, coll(f'{SCN}X_work')
    finally:
        SC = old
        if not globals().get('KEEP'):
            for o in list(scn.objects):
                bpy.data.objects.remove(o, do_unlink=True)
            bpy.data.scenes.remove(scn)
        for o, name in aside.items():
            try:
                o.name = name
            except ReferenceError:
                pass
            if o.name != name:
                print(f'export_scene: warning: could not give {name!r} back its name (now {o.name!r})')


def _export_name(name):
    """could this be a node our export makes? (the unit's actors and parts are lowercase; the modelling scratch
    and every preview object start with a capital)"""
    return name[:1].islower()


def check_names(scn):
    """the game finds nodes by name: refuse a name Blender suffixed (`.001`: the loader glues it onto the name, so
    `x_lv3to6.001` would read as levels 3..6001) or a level part that isn't `<name>_lv<a>to<b>` (use level_name)"""
    import re
    bad = []
    for o in scn.objects:
        if re.search(r'\.\d{3}$', o.name):
            bad.append(f'{o.name}: Blender added a number, so another object already has that name')
        elif re.search(r'_lv\d', o.name) and not re.search(r'_lv[0-7]to[0-7](_fruit\d+)?$', o.name):
            bad.append(f'{o.name}: a level part must end _lv<a>to<b>, levels 0..7 (level_name)')
    if bad:
        raise ValueError('export_glb: bad node names:\n  ' + '\n  '.join(bad))


def export_glb(path, scn):
    """the scene, Draco-compressed (the game's decoder is public/draco/), with every NLA track as a clip. Child
    collections (modelling scratch, e.g. export_scene's `work`) are removed first: the model is what was rigged."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for ch in list(scn.collection.children):
        clear_coll(ch)
        bpy.data.collections.remove(ch)
    check_names(scn)   # what's left is what's exported
    scn.render.fps, scn.render.fps_base = FPS, 1.0   # clip keys are placed at FPS
    win = bpy.context.window
    prev = win.scene if win else None
    if win:
        win.scene = scn
    try:
        with bpy.context.temp_override(scene=scn):
            bpy.ops.export_scene.gltf(
                filepath=path, export_format='GLB', use_active_scene=True, export_yup=True, export_apply=True,
                export_lights=False, export_cameras=False, export_extras=True, export_texcoords=False,
                export_normals=True, export_vertex_color='NONE', export_skins=False, export_morph=False,
                export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
                export_draco_position_quantization=13, export_draco_normal_quantization=9,
                export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True,
                export_frame_step=1, export_anim_slide_to_zero=True, export_optimize_animation_size=True,
                # a clip can hold a part still away from rest (AJ out front): keep constant channels
                export_optimize_animation_keep_anim_object=True)
    finally:
        if win and prev:
            win.scene = prev
    return os.path.getsize(path)
