"""Build the room, bake its light and export it. Run by ../build.mjs, inside Blender."""
import argparse
import importlib.util
import json
import math
import os
import sys
import time

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
from kit import Kit, lightmap_areas, select  # noqa: E402
from light import Light, use_best_device  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument('--out', required=True)
parser.add_argument('--scene', required=True, help='scene.json, shared with the browser')
parser.add_argument('--textures', required=True, help='JSON file: texture name -> slot -> image')
parser.add_argument('--only', required=True, help='comma-separated modules to bake and export')
parser.add_argument('--samples', type=int, required=True)
parser.add_argument('--supersample', type=int, default=1, help='bake this much larger, then shrink')
parser.add_argument('--shrink', type=int, default=1, help='divide lightmap sizes by this')
args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
wanted = args.only.split(',')
with open(args.scene) as file:
    settings = json.load(file)

started = time.time()


def log(message):
    print(f'[room {time.time() - started:6.1f}s] {message}', flush=True)


def write(name, pixels, light_range):
    pixels.astype(np.float32).tofile(os.path.join(args.out, f'{name}.f32'))
    report[name] = {'width': pixels.shape[1], 'height': pixels.shape[0], 'range': light_range}


if bpy.app.version[:2] != (4, 5):
    sys.exit(f'The room is built with Blender 4.5 LTS; this is {bpy.app.version_string}')
report = {}
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.engine = 'CYCLES'
log(f'rendering on {use_best_device()}')
with open(args.textures) as file:
    Kit.textures = json.load(file)

# Every module is built, because each one shades and colours the others. Only the wanted are baked.
kits, sizes, changing = {}, {}, set()
root = os.path.join(HERE, '..', 'modules')
for name in sorted(os.listdir(root)):
    path = os.path.join(root, name, 'module.py')
    if not os.path.exists(path):
        continue
    spec = importlib.util.spec_from_file_location(f'module_{name}', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    kits[name], sizes[name] = Kit(name), max(64, module.LIGHTMAP // args.shrink)
    module.build(kits[name], settings)
    if getattr(module, 'CHANGES', False):
        changing.add(name)

light = Light(settings)
joined = {name: kit.join(sizes[name]) for name, kit in kits.items()}
log(f'built {len(kits)} modules')

for kit in kits.values():
    for obj in kit.loose:
        obj.hide_render = True  # whatever can move must not leave its shadow in the lightmaps

for name in changing:
    joined[name].hide_render = True  # nor may what the browser can hide or recolour

# Bumps finer than a lightmap texel would only turn into noise.
bumps = []
for material in bpy.data.materials:
    for link in list(material.node_tree.links):
        if link.to_socket.name == 'Normal' and link.to_node.type == 'BSDF_PRINCIPLED':
            bumps.append((material.node_tree, link.from_socket, link.to_socket))
            material.node_tree.links.remove(link)

for name in wanted:
    obj = joined.get(name)
    if not obj:
        continue
    size = sizes[name]
    obj.hide_render = False
    pixels = light.lightmap(obj, size, args.samples, args.supersample)
    obj.hide_render = name in changing
    # The range is spread over 8 bits, so it covers what is really there; a few hot texels clip.
    brightest = pixels.max(-1)
    obj['lightRange'] = round(float(np.percentile(brightest[brightest > 0], 99.9)) * 1.05, 3)
    write(f'{name}.light', pixels, obj['lightRange'])
    flat, real = lightmap_areas(obj.data)
    log(f'{name}: {size}px lightmap, {flat:.0%} used, {math.sqrt(flat / real) * size:.0f} px/m, range {obj["lightRange"]}')

for tree, source, target in bumps:
    tree.links.new(source, target)

if 'environment' in wanted:
    write('probe', light.probe(settings['probe']['position'], args.samples * 2), settings['probe']['range'])
    write('sky', light.sky, settings['sky']['range'])
    log('environment: probe and sky')

# The browser wires textures up by name, so materials are exported as plain numbers.
for material in bpy.data.materials:
    for link in list(material.node_tree.links):
        if link.to_node.type == 'BSDF_PRINCIPLED':
            material.node_tree.links.remove(link)
for name in wanted:
    if name not in kits:
        continue
    objects = [obj for obj in (joined[name], *kits[name].loose) if obj]
    for obj in objects:
        obj.hide_render = False
    select(objects)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(args.out, f'{name}.glb'), export_format='GLB', use_selection=True, export_apply=True,
        export_extras=True, export_image_format='NONE', export_animations=False, export_cameras=False, export_lights=False)

with open(os.path.join(args.out, 'report.json'), 'w') as file:
    json.dump(report, file)
log('done')
