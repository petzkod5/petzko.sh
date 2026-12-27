"""The building blocks a room module uses. Metres, Z up; +Y is the desk wall, +X the window."""
import math
import random

import bpy
import numpy as np

AXIS = {'x': 0, 'y': 1, 'z': 2}
BOX_FACES = {
    '-x': (0, 1, 3, 2), '+x': (4, 6, 7, 5),
    '-y': (0, 4, 5, 1), '+y': (2, 3, 7, 6),
    '-z': (0, 2, 6, 4), '+z': (1, 5, 7, 3),
}


class Kit:
    """Collects the objects of one module. Materials are shared by every module."""

    textures = {}  # name -> slot -> file, set by build.py
    _materials = {}

    def __init__(self, module):
        self.module = module
        self.baked = []
        self.loose = []

    # ---- materials -------------------------------------------------------------------------

    def material(self, name, texture=None, color=(1, 1, 1), roughness=0.5, metalness=0.0,
                 normal=1.0, tile=1.0, grain='u'):
        """Define a material, or fetch one another module already defined the same way.

        With a texture, `color` tints it and `roughness` scales it. `tile` is the width in metres
        that the image covers, or its width and height if it isn't square; `grain` says whether its
        wood grain runs along 'u' or 'v'.
        """
        spec = dict(texture=texture, color=tuple(color), roughness=roughness, metalness=metalness,
                    normal=normal, tile=tile, grain=grain)
        known = self._materials.get(name)
        if known:
            if known[1] != spec:
                raise ValueError(f'material {name!r} is already defined differently: {known[1]}')
            return known[0]

        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        mat.use_backface_culling = True
        nodes, links = mat.node_tree.nodes, mat.node_tree.links
        bsdf = nodes['Principled BSDF']
        bsdf.inputs['Base Color'].default_value = (*color, 1)
        bsdf.inputs['Roughness'].default_value = roughness
        bsdf.inputs['Metallic'].default_value = metalness
        if texture:
            mat['texture'] = texture
            mat['normalScale'] = normal
            files = self.textures[texture]
            if 'color' in files:
                tint = nodes.new('ShaderNodeMix')
                tint.data_type, tint.blend_type = 'RGBA', 'MULTIPLY'
                tint.inputs[0].default_value = 1
                tint.inputs[7].default_value = (*color, 1)
                links.new(_image(nodes, files['color'], 'sRGB').outputs[0], tint.inputs[6])
                links.new(tint.outputs[2], bsdf.inputs['Base Color'])
            if 'roughness' in files:
                scale = nodes.new('ShaderNodeMath')
                scale.operation = 'MULTIPLY'
                scale.inputs[1].default_value = roughness
                links.new(_image(nodes, files['roughness'], 'Non-Color').outputs[0], scale.inputs[0])
                links.new(scale.outputs[0], bsdf.inputs['Roughness'])
            if 'normal' in files:
                bump = nodes.new('ShaderNodeNormalMap')
                bump.uv_map = 'UVMap'
                bump.inputs['Strength'].default_value = normal
                links.new(_image(nodes, files['normal'], 'Non-Color').outputs[0], bump.inputs['Color'])
                links.new(bump.outputs[0], bsdf.inputs['Normal'])
        self._materials[name] = (mat, spec)
        return mat

    # ---- shapes ----------------------------------------------------------------------------

    def box(self, name, low, high, material, *, open='', **options):
        """A box between two corners. `open` lists faces to leave out, such as '+y -z'."""
        corners = [(x, y, z) for x in (low[0], high[0]) for y in (low[1], high[1]) for z in (low[2], high[2])]
        faces = [face for side, face in BOX_FACES.items() if side not in open.split()]
        return self.mesh(name, corners, faces, material, unwrap='sides', **options)

    def quads(self, name, quads, material, **options):
        """Flat faces of four or more corners, listed anticlockwise from the visible side.

        Faces that share corners stay in one piece in the lightmap, so no seam shows between them.
        """
        corners = list(dict.fromkeys(tuple(p) for quad in quads for p in quad))
        faces = [tuple(corners.index(tuple(p)) for p in quad) for quad in quads]
        return self.mesh(name, corners, faces, material, unwrap='sides', **options)

    def strip(self, name, profile, low, high, material, *, along='z', **options):
        """Sweep a line of points along an axis, as one seamless lightmap strip.

        `profile` holds pairs in the two other axes, in x, y, z order. The visible side is on the
        right of the line for 'z' and 'x', and on its left for 'y'.
        """
        axis = AXIS[along]
        points = [(*p[:axis], end, *p[axis:]) for end in (low, high) for p in profile]
        n = len(profile)
        faces = [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)]
        arc = [0.0]
        for a, b in zip(profile, profile[1:]):
            arc.append(arc[-1] + math.dist(a, b))
        unwrap = [(arc[i % n], low if i < n else high) for i in range(2 * n)]
        return self.mesh(name, points, faces, material, unwrap=unwrap, grain=along, **options)

    def prism(self, name, outline, low, high, material, *, along='x', **options):
        """Extrude a closed outline along an axis. `outline` holds pairs as for `strip`, in either order."""
        axis = AXIS[along]
        area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(outline, outline[1:] + outline[:1]))
        if (area > 0) == (along == 'y'):
            outline = outline[::-1]  # so that the faces look outwards
        points = [(*p[:axis], end, *p[axis:]) for end in (low, high) for p in outline]
        n = len(outline)
        faces = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
        faces += [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
        return self.mesh(name, points, faces, material, unwrap='sides', **options)

    def mesh(self, name, vertices, faces, material, *, unwrap='smart', bevel=0.0, segments=2,
             smooth=False, grain='x', density=1.0, baked=True):
        """Any mesh.

        unwrap   how to lay out the lightmap: 'sides' for box-like shapes (one island a side, so
                 bevels never become slivers), 'smart' for the rest, or a (u, v) in metres per vertex
        bevel    radius of rounded edges
        grain    the axis wood grain follows
        density  lightmap detail relative to the module's other objects
        baked    False for things that move: exported on their own, lit live, left out of the bake
        """
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(vertices, [], faces)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        mesh.materials.append(material)
        if bevel:
            modifier = obj.modifiers.new('bevel', 'BEVEL')
            modifier.width, modifier.segments = bevel, segments
            modifier.limit_method, modifier.harden_normals = 'ANGLE', True
            evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
            mesh = bpy.data.meshes.new_from_object(evaluated)
            obj.modifiers.clear()
            obj.data = mesh
        if bevel or smooth:
            mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))

        spec = next(spec for mat, spec in self._materials.values() if mat == material)
        across, down = spec['tile'] if isinstance(spec['tile'], tuple) else (spec['tile'], spec['tile'])
        rng = random.Random(f'{self.module}/{name}')  # planks and slats shouldn't repeat side by side
        offset = (rng.random(), rng.random())
        texture_uv = mesh.uv_layers.new(name='UVMap').data
        for face in mesh.polygons:
            u, v = _plane(face, AXIS[grain])
            if spec['grain'] == 'v':
                u, v = v, u
            for loop in face.loop_indices:
                p = mesh.vertices[mesh.loops[loop].vertex_index].co
                texture_uv[loop].uv = (p[u] / across + offset[0], p[v] / down + offset[1])

        if not baked:
            self.loose.append(obj)
            return obj
        light_uv = mesh.uv_layers.new(name='Lightmap').data
        if unwrap == 'sides':
            for face in mesh.polygons:
                axis = max(range(3), key=lambda i: abs(face.normal[i]))
                side = 2 * axis + (face.normal[axis] > 0)
                u, v = [i for i in range(3) if i != axis]
                for loop in face.loop_indices:
                    p = mesh.vertices[mesh.loops[loop].vertex_index].co
                    light_uv[loop].uv = ((p[u] + 100 * side) * density, p[v] * density)
        elif unwrap == 'smart':
            _smart_unwrap(obj, density)
        else:
            for loop in mesh.loops:
                u, v = unwrap[loop.vertex_index]
                light_uv[loop.index].uv = (u * density, v * density)
        self.baked.append(obj)
        return obj

    # ---- finishing, used by build.py -------------------------------------------------------

    def join(self, size):
        """Merge the baked objects into one and pack their lightmap islands into a single square."""
        if not self.baked:
            return None
        select(self.baked)
        bpy.ops.object.join()
        obj = bpy.context.view_layer.objects.active
        obj.name = obj.data.name = self.module
        obj.data.uv_layers.active = obj.data.uv_layers['Lightmap']
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.select_all(action='SELECT')
        bpy.ops.uv.pack_islands(rotate=True, rotate_method='AXIS_ALIGNED', scale=True, shape_method='AABB',
                                margin_method='FRACTION', margin=3 / size)
        bpy.ops.object.mode_set(mode='OBJECT')
        obj.data.uv_layers['UVMap'].active_render = True
        return obj


def select(objects):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def lightmap_areas(mesh):
    """Total lightmap area and surface area, in UV units and square metres."""
    uv = np.empty(len(mesh.loops) * 2, np.float32)
    mesh.uv_layers['Lightmap'].data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    flat = 0.0
    for face in mesh.polygons:
        x, y = uv[list(face.loop_indices)].T
        flat += abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2
    return flat, sum(face.area for face in mesh.polygons)


def _smart_unwrap(obj, density):
    mesh = obj.data
    mesh.uv_layers.active = mesh.uv_layers['Lightmap']
    select([obj])
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(80), island_margin=0, correct_aspect=False, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    flat, real = lightmap_areas(mesh)
    scale = math.sqrt(real / flat) * density  # back to metres, so density means the same everywhere
    for loop in mesh.uv_layers['Lightmap'].data:
        loop.uv *= scale


def _plane(face, grain):
    """The two axes a face lies in, the grain's axis first when the face contains it."""
    across = max(range(3), key=lambda i: abs(face.normal[i]))
    axes = [i for i in range(3) if i != across]
    return axes[::-1] if axes[1] == grain else axes


def _image(nodes, path, space):
    node = nodes.new('ShaderNodeTexImage')
    node.image = bpy.data.images.load(path, check_existing=True)
    node.image.colorspace_settings.name = space
    return node
