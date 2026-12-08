# Contact sheets of the baked items (Cycles), each on a stand-in avatar with eyes, seen from the front and the back.
# Tinted parts get sample colours, as the game would. Written to $WT_TMP (default: %TEMP%/wt_accessories).

import math
import os

import bpy
from mathutils import Vector

from common import C, EXPORT, HEAD_CATS, TMP, _rgb, link, matl, ref, scene, world, ellipsoid

TINTS = ['#6b3f1f', '#e6be8a', '#1b1b1b', '#c0392b', '#ff6fae', '#3498db', '#9b59b6', '#f5e6a8', '#2ecc71', '#a0522d', '#ecf0f1', '#d35400']


def _mat(name, color, rough=0.6):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*_rgb(color), 1)
    b.inputs['Roughness'].default_value = rough
    return m


def preview(only_cats=None):
    skin, shirt, eye = _mat('skin', '#f5cd9f'), _mat('shirt', '#34495e'), _mat('eye', '#111111', 0.3)
    sun = bpy.data.lights.new('sun', 'SUN')
    sun.energy = 3.2
    sun.angle = math.radians(8)
    so = link(bpy.data.objects.new('sun', sun))
    so.rotation_euler = (math.radians(45), 0, math.radians(-35))
    fill = bpy.data.lights.new('fill', 'SUN')
    fill.energy = 1.0
    fo = link(bpy.data.objects.new('fill', fill))
    fo.rotation_euler = (math.radians(60), 0, math.radians(150))
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.62, 0.72, 0.85, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = 0.8
    scene.view_settings.view_transform = 'Standard'
    scene.cycles.use_denoising = True
    eyes = [ellipsoid((sx * 0.16, -0.655, C.z + 0.09), (0.05, 0.01, 0.08), name='eye') for sx in (-1, 1)]
    for e in eyes:
        matl(e, eye)
        e.hide_render = True
    ref.hide_render = True
    for cat, objs in EXPORT.items():
        if only_cats and cat not in only_cats:
            continue
        items = {}
        for o in objs:
            items.setdefault(o.name.split('__')[0], []).append(o)
        head = cat in HEAD_CATS
        dz = 0.0 if head else 4.0
        cols = min(6, len(items))
        sx_, sz_ = (3.2, 4.4) if head else (4.4, 4.6)
        rows = (len(items) + cols - 1) // cols
        for view, yaw in (('front', 28), ('back', 200)):
            tmp = []
            for k, (iid, parts) in enumerate(items.items()):
                off = Vector(((k % cols) * sx_, 0, -(k // cols) * sz_))
                for o in [r for r in ref.objects if not (head and 'arm' in r.name)] + eyes:
                    d = o.copy()
                    d.data = o.data.copy()
                    link(d)
                    tmp.append(d)
                    d.hide_render = False
                    d.location = Vector((0, 0, dz)) + off
                    if o in eyes:
                        continue
                    matl(d, skin if 'head' in o.name else shirt)
                for o in parts:
                    d = o.copy()
                    d.data = o.data.copy()
                    link(d)
                    tmp.append(d)
                    d.hide_render = False
                    d.location = off
                    grp = o.name.split('__')[1].split('.')[0]
                    if grp in ('tint', 'gloss'):
                        m = o.data.materials[0].copy()
                        d.data.materials[0] = m
                        nt = m.node_tree
                        tn = [n for n in nt.nodes if n.type == 'TEX_IMAGE'][0]
                        mix = nt.nodes.new('ShaderNodeMix')
                        mix.data_type = 'RGBA'
                        mix.blend_type = 'MULTIPLY'
                        mix.inputs['Factor'].default_value = 1
                        nt.links.new(tn.outputs[0], mix.inputs[6])
                        mix.inputs[7].default_value = (*_rgb(TINTS[k % len(TINTS)]), 1)
                        nt.links.new(mix.outputs[2], nt.nodes['Principled BSDF'].inputs['Base Color'])
                    elif grp == 'glow':
                        m = o.data.materials[0].copy()
                        d.data.materials[0] = m
                        nt = m.node_tree
                        tn = [n for n in nt.nodes if n.type == 'TEX_IMAGE'][0]
                        b = nt.nodes['Principled BSDF']
                        nt.links.new(tn.outputs[0], b.inputs['Emission Color'])
                        b.inputs['Emission Strength'].default_value = 0.7
            cam = bpy.data.cameras.new('cam')
            cam.type = 'ORTHO'
            focus = (C.z + 0.3) if head else 3.6
            h = sz_
            cam.ortho_scale = max(cols * sx_, rows * h) + 0.2
            co = link(bpy.data.objects.new('cam', cam))
            tmp.append(co)
            y = math.radians(yaw)
            mid = Vector(((cols - 1) * sx_ / 2, 0, -(rows - 1) * h / 2 + focus))
            co.location = mid + Vector((math.sin(y) * 40, -math.cos(y) * 40, 7))
            co.rotation_euler = (math.radians(90 - 10), 0, y)
            scene.camera = co
            scene.render.resolution_x = 1500
            scene.render.resolution_y = int(1500 * rows * h / (cols * sx_)) + 40
            scene.cycles.samples = 24
            scene.render.filepath = os.path.join(TMP, f'preview_{cat}_{view}.png')
            bpy.ops.render.render(write_still=True)
            print('preview', scene.render.filepath, flush=True)
            for d in tmp:
                bpy.data.objects.remove(d)
