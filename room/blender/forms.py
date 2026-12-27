"""Curved shapes, for what kit.py's boxes and strips can't make: sweeps, turned shapes and sheets.

    pole = forms.sweep(forms.spline([(0, 0, 0), (0, 0.1, 0.5), (0, 0, 1)], 24), forms.oval(0.03, 0.03, 12))
    forms.place(kit, 'pole', pole, steel)
"""
import math
from collections import namedtuple

import bpy
import numpy as np

from kit import select

# `uvs` holds one (u, v) in metres for every corner of every face.
Form = namedtuple('Form', 'vertices faces uvs')


# ---- lines -------------------------------------------------------------------------------------

def spline(points, count, closed=False):
    """A smooth line through `points`, as `count` evenly spaced ones.

    Points may have more than three numbers: a width, say, is then interpolated along with them.
    """
    p = np.asarray(points, float)
    n = len(p)
    if closed:
        p = np.vstack([p[-1:], p, p[:2]])
    else:
        p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    fine = []
    for i in range(n if closed else n - 1):
        a, b, c, d = p[i:i + 4]
        t = np.linspace(0, 1, 32, endpoint=False)[:, None]
        fine.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
    fine = np.vstack([*fine, p[1:2] if closed else p[n:n + 1]])
    arc = _arc(fine[:, :3])
    at = np.linspace(0, arc[-1], count + 1)[:-1] if closed else np.linspace(0, arc[-1], count)
    return np.stack([np.interp(at, arc, column) for column in fine.T], 1)


def oval(width, height, sides, power=2.0):
    """An ellipse, or with a higher `power` a rounded rectangle."""
    t = np.arange(sides) * 2 * math.pi / sides
    c, s = np.cos(t), np.sin(t)
    return np.stack([np.sign(c) * np.abs(c) ** (2 / power) * width / 2, np.sign(s) * np.abs(s) ** (2 / power) * height / 2], 1)


def slab(width, height, radius, corner=3):
    """A rectangle with round corners."""
    out = []
    for i, (x, y) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for t in np.linspace(i, i + 1, corner + 1) * math.pi / 2:
            out.append((x * (width / 2 - radius) + radius * math.cos(t), y * (height / 2 - radius) + radius * math.sin(t)))
    return np.array(out)


def _arc(points):
    return np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))])


def _unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


# ---- shapes ------------------------------------------------------------------------------------

def grid(points, *, around=False, along=False, caps=False, flip=False, uv=None):
    """A sheet through rows of points. `around` joins the ends of each row, `along` the first and last row.

    A tube turns its faces outwards by itself. A sheet shows the side from which the rows run left
    to right and the next row lies above; `flip` turns either over.
    """
    points = np.asarray(points, float)
    rows, columns = points.shape[:2]
    if uv is None:
        middle = points[rows // 2]
        u = _arc(np.vstack([middle, middle[:1]]) if around else middle)
        v = _arc(np.vstack([points, points[:1]])[:, 0] if along else points[:, 0])
        spread = np.mean([_arc(np.vstack([points[:, c], points[:1, c]]) if along else points[:, c])
                          for c in range(0, columns, max(1, columns // 8))], 0)
        v = spread if len(spread) == len(v) else v
        uv = np.stack(np.meshgrid(u, v), -1)
    faces, uvs = [], []
    for j in range(rows if along else rows - 1):
        for i in range(columns if around else columns - 1):
            corners = ((j, i), (j, i + 1), (j + 1, i + 1), (j + 1, i))
            faces.append(tuple((b % rows) * columns + a % columns for b, a in corners))
            uvs.append([tuple(uv[b, a]) if b < len(uv) and a < uv.shape[1] else tuple(uv[b % len(uv), a % uv.shape[1]])
                        for b, a in corners])
    if caps:
        for row, order in ((0, range(columns - 1, -1, -1)), (rows - 1, range(columns))):
            ring = points[row]
            centre = ring.mean(0)
            x = _unit(ring[0] - centre)
            normal = np.cross(ring[0] - centre, ring[columns // 4] - centre)
            y = _unit(np.cross(normal, x))
            faces.append(tuple(row * columns + i for i in order))
            uvs.append([(float((ring[i] - centre) @ x) + 10 * (row + 1), float((ring[i] - centre) @ y)) for i in order])
    form = Form(points.reshape(-1, 3), faces, uvs)
    if around and _volume(form) < 0:
        flip = not flip
    return Form(form.vertices, [f[::-1] for f in faces], [c[::-1] for c in uvs]) if flip else form


def sweep(path, section, *, up=(0, 0, 1), closed=False, caps=True, dome=0.0, steps=3):
    """Pull a cross-section along a line.

    `section` holds (sideways, upwards) pairs, or one such list for each point of the path. `up`
    says which way is up, for all points or for each. `dome` rounds the ends by that radius.
    """
    path = np.asarray(path, float)[:, :3]
    n = len(path)
    section = np.asarray(section, float)
    if section.ndim == 2:
        section = np.broadcast_to(section, (n, *section.shape))
    ahead = np.roll(path, -1, 0) - np.roll(path, 1, 0) if closed else np.gradient(path, axis=0)
    ahead = _unit(ahead)
    up = np.broadcast_to(np.asarray(up, float), path.shape)
    side = _unit(np.cross(ahead, up))
    up = np.cross(side, ahead)
    rings = path[:, None] + section[..., :1] * side[:, None] + section[..., 1:] * up[:, None]
    if dome and not closed:
        start, end = [], []
        for t in np.linspace(math.pi / 2, 0, steps, endpoint=False):
            for which, sign, out in ((0, -1, start), (-1, 1, end)):
                size = np.abs(section[which]).max(0)
                shrink = np.maximum(1 - dome * (1 - math.cos(t)) / size, 0.02)
                flat = section[which] * shrink
                out.append(path[which] + sign * ahead[which] * dome * math.sin(t)
                           + flat[:, :1] * side[which] + flat[:, 1:] * up[which])
        rings = np.concatenate([np.array(start), rings, np.array(end[::-1])])
    return grid(rings, around=True, along=closed, caps=caps and not closed)


def turn(profile, sides, *, centre=(0, 0), caps=False):
    """Turn (radius, height) pairs around an upright axis, as on a lathe. List them bottom to top, outside right."""
    t = np.arange(sides) * 2 * math.pi / sides
    circle = np.stack([np.cos(t), np.sin(t)], 1)
    rings = [[(centre[0] + r * c, centre[1] + r * s, z) for c, s in circle] for r, z in profile]
    return grid(rings, around=True, caps=caps)


def fill(outline, corner):
    """Rows of points that fill an outline of 4n points, without the star that shrinking rings make.

    The outline runs anticlockwise, and `corner` is the index of its lower right corner.
    """
    n = len(outline) // 4
    # Walk the outline as the four sides of a square, then blend those sides across (a Coons patch).
    ring = np.roll(np.asarray(outline, float), -corner, axis=0)
    ring = np.vstack([ring, ring[:1]])
    right, top, left, bottom = (ring[i * n:(i + 1) * n + 1] for i in range(4))
    top, left = top[::-1], left[::-1]
    t = np.linspace(0, 1, n + 1)
    u, v = t[None, :, None], t[:, None, None]
    return ((1 - v) * bottom[None] + v * top[None] + (1 - u) * left[:, None] + u * right[:, None]
            - (1 - u) * (1 - v) * bottom[0] - u * (1 - v) * bottom[-1] - (1 - u) * v * top[0] - u * v * top[-1])


def move(form, matrix):
    """The shape, moved by a mathutils Matrix."""
    m = np.array(matrix)
    return Form(np.asarray(form.vertices) @ m[:3, :3].T + m[:3, 3], form.faces, form.uvs)


def _volume(form):
    p, total = np.asarray(form.vertices), 0.0
    p = p - p.mean(0)
    for face in form.faces:
        a = p[face[0]]
        for i in range(1, len(face) - 1):
            total += a @ np.cross(p[face[i]], p[face[i + 1]])
    return total


# ---- into the room -----------------------------------------------------------------------------

def place(kit, name, form, material, *, tile=1.0, sharp=35, density=1.0, baked=True):
    """Add a shape to the module. `tile` is the width in metres that the material's image covers, as
    given to kit.material. Edges steeper than `sharp` degrees stay edges, the rest is smooth."""
    obj = kit.mesh(name, [tuple(v) for v in form.vertices], form.faces, material, unwrap='sides', smooth=True, baked=baked)
    mesh = obj.data
    mesh.set_sharp_from_angle(angle=math.radians(sharp))
    flat = np.array([corner for face in form.uvs for corner in face], np.float32)
    mesh.uv_layers['UVMap'].data.foreach_set('uv', (flat / tile).ravel())
    if baked:
        mesh.uv_layers['Lightmap'].data.foreach_set('uv', (flat * density).ravel())
    return obj


def join(kit, name, parts):
    """Make one object of several loose ones."""
    kit.loose = [obj for obj in kit.loose if obj not in parts]
    select(parts)
    if len(parts) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = obj.data.name = name
    kit.loose.append(obj)
    return obj


def pivot(kit, name, parent=None, at=(0, 0, 0), turn=0.0):
    """An empty object for loose ones to hang from. Whatever turns or rolls needs one, because
    compression moves the origin of a mesh."""
    empty = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(empty)
    empty.parent, empty.location, empty.rotation_euler = parent, at, (0, 0, turn)
    kit.loose.append(empty)
    return empty


def occlude(targets, blockers, reach, samples=1024):
    """Work out how open each vertex is to its surroundings, 0 to 1, and store it as the second UV
    set's u. For things that move: they have no lightmap, and look like cut-outs without this."""
    scene = bpy.context.scene
    hidden = {obj: obj.hide_render for obj in scene.objects}
    for obj in scene.objects:
        obj.hide_render = obj not in targets and obj not in blockers
    world, scene.world = scene.world, bpy.data.worlds.new('occlusion')
    scene.world.light_settings.distance = reach
    scene.cycles.samples, scene.cycles.use_adaptive_sampling = samples, False
    for obj in targets:
        mesh = obj.data
        shade = mesh.color_attributes.new('shade', 'FLOAT_COLOR', 'POINT')
        mesh.color_attributes.active_color = shade
        select([obj])
        bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
        shade = mesh.color_attributes['shade']
        values = np.empty(len(mesh.vertices) * 4, np.float32)
        shade.data.foreach_get('color', values)
        corners = np.empty(len(mesh.loops), np.int32)
        mesh.loops.foreach_get('vertex_index', corners)
        open_ = np.clip(_calm(mesh, values[::4]), 0, 1)[corners]
        open_ = np.round(open_ * 127) / 127  # packs far smaller, looks the same
        mesh.uv_layers.new(name='Occlusion').data.foreach_set('uv', np.stack([open_, np.zeros_like(open_)], 1).ravel())
        mesh.color_attributes.remove(shade)
        mesh.uv_layers.active = mesh.uv_layers['UVMap']
    bpy.data.worlds.remove(scene.world)
    scene.world = world
    for obj, was in hidden.items():
        obj.hide_render = was


def _calm(mesh, values, rounds=8):
    """Average each vertex with the neighbours that are about as open. Takes out the bake's noise, which
    looks like stains on pale cloth, but not the edges of real shadows."""
    spots, ends = np.empty(len(mesh.vertices) * 3, np.float32), np.empty(len(mesh.edges) * 2, np.int32)
    mesh.vertices.foreach_get('co', spots)
    mesh.edges.foreach_get('vertices', ends)
    # Where joined parts meet, each has its own vertex in the same spot.
    spot = np.unique(np.round(spots.reshape(-1, 3), 5), axis=0, return_inverse=True)[1].ravel()
    near, far = np.concatenate([spot[ends[::2]], spot[ends[1::2]]]), np.concatenate([spot[ends[1::2]], spot[ends[::2]]])
    calm = np.bincount(spot, values) / np.bincount(spot)
    for _ in range(rounds):
        alike = np.exp(-((calm[near] - calm[far]) / 0.06) ** 2)
        calm = (calm + np.bincount(near, alike * calm[far], len(calm))) / (1 + np.bincount(near, alike, len(calm)))
    return calm[spot]
