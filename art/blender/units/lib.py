# Modelling helpers for unit models: scenes, collections, materials and rounded primitives. Same conventions as
# art/blender/common.py: Z up, characters face -Y. Run by run.py, which sets UNIT (the unit's folder, also its
# scene's name) and EXPORT (True: flat glTF materials and lighter geometry for the game).
import bpy, bmesh, math, random
from mathutils import Vector, Matrix, Euler, Quaternion

SCN = globals().get('UNIT', 'unit')
EXPORT = globals().get('EXPORT', False)
SC = bpy.data.scenes.get(SCN) or bpy.data.scenes.new(SCN)


def coll(name, parent=None):
    c = bpy.data.collections.get(name)
    if not c:
        c = bpy.data.collections.new(name)
        (parent or SC.collection).children.link(c)
    return c


def clear_coll(c):
    for ch in list(c.children):
        clear_coll(ch)
        bpy.data.collections.remove(ch)
    for o in list(c.objects):
        d = o.data
        bpy.data.objects.remove(o, do_unlink=True)
        if isinstance(d, bpy.types.Mesh) and d.users == 0:
            bpy.data.meshes.remove(d)


# ---------------------------------------------------------------- materials

def lin(c):
    return tuple((x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c)


def mat(name, col, rough=0.7, metal=0.0, emit=0.0, var=0.12, scale=8.0, emit_col=None):
    """flat colour (sRGB tuple) with a little noise variation, like the painted textures in Roblox games"""
    key = f'{SCN}{"X" if EXPORT else ""}_{name}'
    m = bpy.data.materials.get(key) or bpy.data.materials.new(key)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs[0], out.inputs[0])
    c = lin(col)
    if EXPORT:   # the game swaps these for its own shared materials by colour
        bsdf.inputs['Base Color'].default_value = (*c, 1)
        bsdf.inputs['Roughness'].default_value = rough
        bsdf.inputs['Metallic'].default_value = metal
        if emit:
            bsdf.inputs['Emission Color'].default_value = (*lin(emit_col or col), 1)
            bsdf.inputs['Emission Strength'].default_value = emit
        return m
    tc = nt.nodes.new('ShaderNodeTexCoord')
    nz = nt.nodes.new('ShaderNodeTexNoise')
    nz.inputs['Scale'].default_value = scale
    nz.inputs['Detail'].default_value = 4.0
    nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
    mr = nt.nodes.new('ShaderNodeMapRange')
    mr.inputs[1].default_value = 0.3
    mr.inputs[2].default_value = 0.7
    mr.inputs[3].default_value = 0.0
    mr.inputs[4].default_value = var
    nt.links.new(nz.outputs['Fac'], mr.inputs[0])
    mix = nt.nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mix.inputs[6].default_value = (*c, 1)
    mix.inputs[7].default_value = (c[0] * 0.55, c[1] * 0.55, c[2] * 0.55, 1)
    nt.links.new(mr.outputs[0], mix.inputs[0])
    nt.links.new(mix.outputs[2], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if emit:
        bsdf.inputs['Emission Color'].default_value = (*lin(emit_col or col), 1)
        bsdf.inputs['Emission Strength'].default_value = emit
    m.diffuse_color = (*c, 1)
    return m


# ---------------------------------------------------------------- objects

def _finish(bm, name, c, m, loc, parent, rot=None, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    o = bpy.data.objects.new(name, me)
    c.objects.link(o)
    if m:
        me.materials.append(m)
    if parent:
        o.parent = parent
    o.location = loc
    if rot:
        o.rotation_euler = rot
    return o


def rbox(name, size, center, r, c, m, rot=(0, 0, 0), loc=(0, 0, 0), parent=None, cuts=3):
    """rounded box (the game's roundedBox): geometry around `center`, rotated by rot about it"""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    if EXPORT:
        cuts = min(cuts, 2)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    h = Vector(size) / 2
    r = min(r, h.x, h.y, h.z)
    R = Euler(rot).to_matrix()
    for v in bm.verts:
        p = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        inner = Vector((max(-h.x + r, min(h.x - r, p.x)), max(-h.y + r, min(h.y - r, p.y)), max(-h.z + r, min(h.z - r, p.z))))
        d = p - inner
        if d.length > 1e-9:
            d.length = r
        v.co = Vector(center) + R @ (inner + d)
    return _finish(bm, name, c, m, loc, parent)


def vox(name, size, center, c, m, rot=(0, 0, 0), parent=None, bevel=0.06):
    """a chunky block with softened edges (the Grow-a-Garden look)"""
    return rbox(name, size, center, bevel, c, m, rot=rot, parent=parent, cuts=2)


def ell(name, center, radii, c, m, rot=(0, 0, 0), parent=None, seg=16, rings=10, zmin=None):
    bm = bmesh.new()
    if EXPORT:
        seg, rings = max(8, seg * 2 // 3), max(6, rings * 2 // 3)
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    if zmin is not None:
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < zmin - 1e-4], context='VERTS')
    R = Euler(rot).to_matrix()
    for v in bm.verts:
        v.co = Vector(center) + R @ Vector((v.co.x * radii[0], v.co.y * radii[1], v.co.z * radii[2]))
    return _finish(bm, name, c, m, (0, 0, 0), parent)


def cyl(name, center, r1, r2, h, c, m, rot=(0, 0, 0), parent=None, seg=20):
    bm = bmesh.new()
    if EXPORT:
        seg = max(8, seg // 2)
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=h)
    R = Euler(rot).to_matrix()
    for v in bm.verts:
        v.co = Vector(center) + R @ v.co
    return _finish(bm, name, c, m, (0, 0, 0), parent)


def empty(name, c, loc=(0, 0, 0), parent=None, rot=(0, 0, 0), scale=1.0):
    e = bpy.data.objects.new(name, None)
    c.objects.link(e)
    e.empty_display_size = 0.5
    if parent:
        e.parent = parent
    e.location = loc
    e.rotation_euler = rot
    e.scale = (scale, scale, scale) if isinstance(scale, (int, float)) else scale
    return e


def M():
    """the shared palette"""
    return {
        'black': mat('black', (0.03, 0.03, 0.035), rough=0.45),
        'eye_white': mat('eye_white', (0.97, 0.97, 0.97), var=0),
        'shine': mat('shine', (1, 1, 1), var=0, emit=0.6),
        'mouth': mat('mouth', (0.35, 0.08, 0.08), var=0),
        'teeth': mat('teeth', (0.98, 0.98, 0.96), var=0),
    }
