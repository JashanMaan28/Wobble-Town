# Lights, world, camera and preview renders for a unit's scene. Run by run.py after lib.py.
import os
OUTDIR = os.environ.get('WT_TMP') or os.path.join(os.environ.get('TEMP') or os.environ.get('TMPDIR') or '/tmp', 'wt_' + SCN)
os.makedirs(OUTDIR, exist_ok=True)


def setup_stage():
    st = coll(SCN + '_Stage')
    clear_coll(st)
    for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try:
            SC.render.engine = eng
            break
        except TypeError:
            pass
    SC.render.resolution_x, SC.render.resolution_y = 900, 1100
    SC.render.film_transparent = False
    try:
        SC.view_settings.view_transform = 'Standard'
        SC.view_settings.look = 'None'
    except Exception:
        pass
    w = bpy.data.worlds.get(SCN + '_World') or bpy.data.worlds.new(SCN + '_World')
    w.use_nodes = True
    bg = w.node_tree.nodes.get('Background')
    bg.inputs[0].default_value = (*lin((0.62, 0.8, 0.95)), 1)
    bg.inputs[1].default_value = 0.9
    SC.world = w
    sun = bpy.data.lights.new(SCN + '_Sun', 'SUN')
    sun.energy = 3.2
    sun.angle = 0.2
    so = bpy.data.objects.new(SCN + '_Sun', sun)
    st.objects.link(so)
    so.rotation_euler = (math.radians(50), math.radians(10), math.radians(-35))
    fill = bpy.data.lights.new(SCN + '_Fill', 'SUN')
    fill.energy = 0.8
    fo = bpy.data.objects.new(SCN + '_Fill', fill)
    st.objects.link(fo)
    fo.rotation_euler = (math.radians(70), 0, math.radians(150))
    cam = bpy.data.cameras.new(SCN + '_Cam')
    cam.lens = 50
    co = bpy.data.objects.new(SCN + '_Cam', cam)
    st.objects.link(co)
    SC.camera = co
    return co


def aim(cam, target, dist, yaw=-25, pitch=12):
    t = Vector(target)
    y, p = math.radians(yaw), math.radians(pitch)
    d = Vector((math.sin(y) * math.cos(p), -math.cos(y) * math.cos(p), math.sin(p)))
    cam.location = t + d * dist
    cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()


def render(path, res=(900, 1100)):
    SC.render.resolution_x, SC.render.resolution_y = res
    SC.render.filepath = os.path.join(OUTDIR, path)
    win = bpy.context.window
    old = win.scene if win else None
    if win:
        win.scene = SC
    try:
        with bpy.context.temp_override(scene=SC):
            bpy.ops.render.render(write_still=True, scene=SC.name)
    finally:
        if win and old:
            win.scene = old
    return SC.render.filepath
