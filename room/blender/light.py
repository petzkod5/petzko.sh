"""Sun, sky, and everything that measures light: lightmaps and the reflection probe."""
import math
import os

import bpy
import numpy as np
from mathutils import Vector

from kit import select


def direction(angles):
    """Unit vector towards an azimuth (from +X, anticlockwise) and elevation in degrees."""
    azimuth, elevation = math.radians(angles['azimuth']), math.radians(angles['elevation'])
    return Vector((math.cos(elevation) * math.cos(azimuth), math.cos(elevation) * math.sin(azimuth), math.sin(elevation)))


def use_best_device():
    """Render on the GPU when there is one Cycles can use, otherwise on the CPU."""
    scene, preferences = bpy.context.scene, bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI'):
        try:
            preferences.compute_device_type = kind
        except TypeError:
            continue  # not built for this platform
        preferences.get_devices()
        found = [d for d in preferences.devices if d.type == kind]
        if found:
            for device in preferences.devices:
                device.use = device.type == kind
            scene.cycles.device = 'GPU'
            return f'{kind} ({found[0].name})'
    scene.cycles.device = 'CPU'
    scene.render.threads_mode, scene.render.threads = 'FIXED', max(1, (os.cpu_count() or 2) - 2)
    return f'CPU ({scene.render.threads} threads)'


def paint_sky(towards_glow, width=1024, height=512):
    """A golden-hour sky as an equirectangular image: cool overhead, orange above treetops, brightest
    around the painted sun. The cool part is what keeps white things white and shadows neutral. The
    land is hazy and in the sun; its light comes in upwards, and warms the ceiling.

    That sun is not where the light on the desk comes from. From the standing view the real one
    couldn't both show in the window and reach the desk, so the window gets this one.
    """
    azimuth = math.pi * (1 - 2 * (np.arange(width) + 0.5) / width)
    elevation = math.pi * ((np.arange(height) + 0.5) / height - 0.5)
    azimuth, elevation = np.meshgrid(azimuth, elevation)
    x, y, z = np.cos(elevation) * np.cos(azimuth), np.cos(elevation) * np.sin(azimuth), np.sin(elevation)
    from_glow = np.degrees(np.arccos(np.clip(x * towards_glow.x + y * towards_glow.y + z * towards_glow.z, -1, 1)))
    up = np.degrees(elevation)

    def layer(amount, colour):
        return amount[..., None] * np.array(colour)

    high = np.clip(up / 50, 0, 1) ** 0.6
    trees = sum(size * np.sin(often * azimuth + start) for size, often, start in (
        (1.3, 9, 0.4), (0.8, 23, 1), (0.35, 61, 2), (0.2, 140, 0)))
    land = 1 / (1 + np.exp(np.clip((up + 3.2 - trees) / 0.5, -50, 50)))
    sky = layer((1 - high) * (1 - land), (0.818, 0.545, 0.295)) + layer(high * (1 - land), (0.864, 1.023, 1.273))
    disc = 1 / (1 + np.exp(np.clip((from_glow - 1.5) / 0.25, -50, 50)))
    glow = (np.exp(-from_glow / 5) + 0.22 * np.exp(-from_glow / 17)) * (1 - 0.55 * land) + 1.5 * disc * (1 - land)
    return (sky + layer(land, (1.364, 0.795, 0.386)) + layer(glow, (11.8, 7.73, 3.27))).astype(np.float32)


def block_sky(settings):
    """Wrap the room in black, so that no light gets in where walls meet, only through the window."""
    (x0, y0, z0), (x1, y1, z1) = settings['room']['min'], settings['room']['max']
    x0, y0, z0, y1, z1, x1 = x0 - 0.1, y0 - 0.1, z0 - 0.1, y1 + 0.1, z1 + 0.1, settings['window']['outside']
    ys, zs = (y0, *settings['window']['y'], y1), (z0, *settings['window']['z'], z1)
    quads = [[(x0, y0, z0), (x0, y1, z0), (x0, y1, z1), (x0, y0, z1)]]
    quads += [[(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)] for y in (y0, y1)]
    quads += [[(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)] for z in (z0, z1)]
    quads += [[(x1, ys[i], zs[j]), (x1, ys[i + 1], zs[j]), (x1, ys[i + 1], zs[j + 1]), (x1, ys[i], zs[j + 1])]
              for i in range(3) for j in range(3) if (i, j) != (1, 1)]
    mesh = bpy.data.meshes.new('outside')
    mesh.from_pydata([p for quad in quads for p in quad], [], [range(i, i + 4) for i in range(0, 4 * len(quads), 4)])
    black = bpy.data.materials.new('outside')
    black.use_nodes = True
    black.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0, 0, 0, 1)
    black.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = 0
    mesh.materials.append(black)
    bpy.context.scene.collection.objects.link(bpy.data.objects.new('outside', mesh))


def aim_at_window(settings):
    """Look for the sky only where it can be seen, which takes most of the noise out of the bakes."""
    (y0, y1), (z0, z1) = settings['window']['y'], settings['window']['z']
    portal = bpy.data.lights.new('window', 'AREA')
    portal.shape, portal.size, portal.size_y = 'RECTANGLE', z1 - z0, y1 - y0
    portal.cycles.is_portal = True
    lamp = bpy.data.objects.new('window', portal)
    lamp.location = (settings['window']['outside'], (y0 + y1) / 2, (z0 + z1) / 2)
    lamp.rotation_euler = (0, math.pi / 2, 0)
    bpy.context.scene.collection.objects.link(lamp)


class Light:
    def __init__(self, settings):
        self.sky_strength = settings['sky']['strength']
        scene = bpy.context.scene

        lamp = bpy.data.lights.new('sun', 'SUN')
        lamp.energy, lamp.color, lamp.angle = settings['sun']['strength'], settings['sun']['color'], math.radians(1.2)
        self.sun = bpy.data.objects.new('sun', lamp)
        self.sun.rotation_euler = direction(settings['sun']).to_track_quat('Z', 'Y').to_euler()
        scene.collection.objects.link(self.sun)

        self.sky = paint_sky(direction(settings['glow'])) * self.sky_strength
        height, width = self.sky.shape[:2]
        world = bpy.data.worlds.new('sky')
        world.use_nodes = True
        scene.world = world
        nodes, links = world.node_tree.nodes, world.node_tree.links
        texture = nodes.new('ShaderNodeTexEnvironment')
        texture.image = _image('sky', self.sky)
        links.new(texture.outputs[0], nodes['Background'].inputs[0])

        block_sky(settings)
        aim_at_window(settings)

        cycles = scene.cycles
        cycles.seed = 0
        cycles.max_bounces, cycles.diffuse_bounces = 12, 8
        cycles.transmission_bounces, cycles.transparent_max_bounces = 8, 16
        cycles.sample_clamp_indirect = 10
        cycles.caustics_reflective = cycles.caustics_refractive = False

    def lightmap(self, obj, size, samples, supersample):
        """All light on an object except the direct sun, which the browser adds live.

        Cycles counts the sky seen through the window as direct light, so an indirect-only bake
        would lose it. Hence two passes: every bounce, then the sky without the sun.
        """
        bounced = self._bake(obj, size * supersample, samples, 'INDIRECT')
        self.sun.hide_render = True
        sky = self._bake(obj, size * supersample, samples, 'DIRECT')
        self.sun.hide_render = False
        light = bounced + sky
        # What other things hide is almost black, and would bleed into the visible edge beside it.
        brightness = light.max(-1)
        seen = brightness > 0.05 * np.median(brightness[brightness > 0])
        clean = _denoise(_fill_gaps(light, seen))
        return clean.reshape(size, supersample, size, supersample, 3).mean((1, 3))

    def _bake(self, obj, resolution, samples, part):
        image = bpy.data.images.new('bake', resolution, resolution, float_buffer=True, alpha=False)
        image.colorspace_settings.name = 'Non-Color'
        metals = []
        for slot in obj.material_slots:
            nodes = slot.material.node_tree.nodes
            # Bare metal has no diffuse light to bake, and would count as hidden. The browser needs to
            # know how much light gets there, to dim reflections by.
            metal = nodes['Principled BSDF'].inputs['Metallic']
            metals.append((metal, metal.default_value))
            metal.default_value = 0
            target = nodes.get('bake') or nodes.new('ShaderNodeTexImage')
            target.name, target.image = 'bake', image
            nodes.active = target
        cycles = bpy.context.scene.cycles
        cycles.samples, cycles.use_adaptive_sampling, cycles.use_denoising = samples, False, False
        select([obj])
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={part}, uv_layer='Lightmap', margin=0)
        for metal, value in metals:
            metal.default_value = value
        pixels = _pixels(image)
        bpy.data.images.remove(image)
        return pixels

    def probe(self, position, samples, width=1024):
        """What the room looks like from one point, for reflections."""
        scene = bpy.context.scene
        data = bpy.data.cameras.new('probe')
        data.type, data.panorama_type = 'PANO', 'EQUIRECTANGULAR'
        data.clip_start = 0.01
        camera = bpy.data.objects.new('probe', data)
        camera.location = position
        camera.rotation_euler = (math.pi / 2, 0, -math.pi / 2)  # facing +X lines up with three.js
        scene.collection.objects.link(camera)
        scene.camera = camera
        scene.cycles.samples, scene.cycles.use_adaptive_sampling = samples, True
        scene.cycles.use_denoising, scene.cycles.denoiser = True, 'OPENIMAGEDENOISE'
        return _render(scene, width, width // 2)


def _fill_gaps(pixels, known):
    """Spread the light into the gaps between lightmap islands, so that neither the denoiser nor
    the browser's filtering sees where an island ends.
    """
    if known.all() or len(known) == 1:
        return pixels
    half = len(known) // 2
    weight = known.reshape(half, 2, half, 2).sum((1, 3))
    total = (pixels * known[..., None]).reshape(half, 2, half, 2, 3).sum((1, 3))
    coarse = _fill_gaps(total / np.maximum(weight, 1)[..., None], weight > 0)
    return np.where(known[..., None], pixels, coarse.repeat(2, 0).repeat(2, 1))


def _image(name, pixels):
    height, width = pixels.shape[:2]
    image = bpy.data.images.new(name, width, height, float_buffer=True, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(np.dstack([pixels, np.ones((height, width), np.float32)]).astype(np.float32).ravel())
    image.pack()
    return image


def _pixels(image):
    width, height = image.size
    pixels = np.empty(width * height * 4, np.float32)
    image.pixels.foreach_get(pixels)
    return pixels.reshape(height, width, 4)[..., :3].copy()


def _render(scene, width, height):
    path = os.path.join(bpy.app.tempdir, f'{scene.name}.exr')
    render = scene.render
    render.resolution_x, render.resolution_y, render.resolution_percentage = width, height, 100
    render.image_settings.file_format, render.image_settings.color_depth = 'OPEN_EXR', '32'
    render.filepath = path
    bpy.ops.render.render(write_still=True, scene=scene.name)
    image = bpy.data.images.load(path)
    pixels = _pixels(image)
    bpy.data.images.remove(image)
    return pixels


def _denoise(pixels):
    """Blender only denoises renders, so render the image through a throwaway compositor scene."""
    image = _image('noisy', pixels)
    scene = bpy.data.scenes.new('denoise')
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.view_settings.view_transform = 'Raw'
    camera = bpy.data.objects.new('denoise', bpy.data.cameras.new('denoise'))
    scene.collection.objects.link(camera)
    scene.camera = camera
    scene.use_nodes = True
    nodes, links = scene.node_tree.nodes, scene.node_tree.links
    nodes.clear()
    source, denoise, output = (nodes.new(f'CompositorNode{kind}') for kind in ('Image', 'Denoise', 'Composite'))
    source.image, denoise.use_hdr = image, True
    links.new(source.outputs[0], denoise.inputs[0])
    links.new(denoise.outputs[0], output.inputs[0])
    clean = _render(scene, pixels.shape[1], pixels.shape[0])
    bpy.data.scenes.remove(scene)
    bpy.data.images.remove(image)
    return clean
