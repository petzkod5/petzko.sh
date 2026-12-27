"""Moulded shapes for modules that need more than kit.py's boxes: lofts, plates, holes, tubes.

A shape is built around its own origin, seen from the front: X to the right, Z up and Y into it, so
that its front faces -Y. `at` puts it anywhere in the room.
"""
import math
import random

import bpy
from mathutils import Matrix, Vector

BODY, FLOOR, HIDDEN = 0, 1, 9  # what a face is: the surface, the bottom of a hole, or never seen


class Shape:
    """Vertices and faces, each face with a tag that decides its material.

    `layout` may say how the surface unfolds: a function from a point on it to (u, v) in metres.
    Then neither its texture nor its lightmap has seams. `sheet` makes such functions.
    """

    def __init__(self, vertices=(), faces=(), tags=None, layout=None):
        self.vertices = [Vector(v) for v in vertices]
        self.faces = [tuple(f) for f in faces]
        self.tags = list(tags) if tags is not None else [BODY] * len(self.faces)
        self.layout = layout

    def __add__(self, other):
        n = len(self.vertices)
        return Shape(self.vertices + other.vertices, self.faces + [tuple(i + n for i in f) for f in other.faces],
                     self.tags + other.tags)

    def at(self, place):
        """Moved by a matrix, or by an (x, y, z) offset."""
        matrix = place if isinstance(place, Matrix) else Matrix.Translation(place)
        layout, back = self.layout, matrix.inverted()
        return Shape([matrix @ v for v in self.vertices], self.faces, self.tags, layout and (lambda v: layout(back @ v)))

    def split(self, test):
        """Two shapes: the faces whose middles pass a test, and the others."""
        halves = ([], [])
        for face, tag in zip(self.faces, self.tags):
            middle = sum((self.vertices[i] for i in face), Vector()) / len(face)
            halves[not test(middle)].append((face, tag))
        return [Shape(self.vertices, [f for f, _ in half], [t for _, t in half], self.layout) for half in halves]

    def cut(self, holes):
        """With holes cut out. Both shapes have to be closed. The holes' walls keep their tags."""
        objects = []
        for shape in (self, holes):
            mesh = bpy.data.meshes.new('cut')
            mesh.from_pydata(shape.vertices, [], shape.faces)
            for _ in range(HIDDEN + 1):
                mesh.materials.append(None)
            mesh.polygons.foreach_set('material_index', shape.tags)
            objects.append(bpy.data.objects.new('cut', mesh))
            bpy.context.scene.collection.objects.link(objects[-1])
        body, tool = objects
        modifier = body.modifiers.new('cut', 'BOOLEAN')
        modifier.operation, modifier.solver, modifier.object = 'DIFFERENCE', 'EXACT', tool
        mesh = body.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        result = Shape([v.co for v in mesh.vertices], [f.vertices for f in mesh.polygons],
                       [f.material_index for f in mesh.polygons], self.layout)
        for obj in objects:
            bpy.data.objects.remove(obj)
        return result

    def add(self, kit, name, material, *, floor=None, crease=38, density=1.0, unwrap='smart'):
        """Add it to a module: the body in one material and, if `floor` is given, the bottoms of its
        holes in another. Without a layout, `unwrap` is as for `kit.mesh`."""
        self._add(kit, name, material, [BODY] if floor else [BODY, FLOOR], crease, density, unwrap)
        if floor:
            self._add(kit, f'{name}-floor', floor, [FLOOR], crease, density * 0.4, unwrap)

    def _add(self, kit, name, material, tags, crease, density, unwrap):
        faces = [f for f, tag in zip(self.faces, self.tags) if tag in tags]
        if not isinstance(unwrap, list):
            faces = self._welded(faces)
        if not faces:
            return
        used = {old: new for new, old in enumerate(sorted({i for f in faces for i in f}))}
        if self.layout:
            unwrap = [self.layout(self.vertices[i]) for i in used]
        elif isinstance(unwrap, list):
            unwrap = [unwrap[i] for i in used]
        obj = kit.mesh(name, [self.vertices[i] for i in used], [tuple(used[i] for i in f) for f in faces], material,
                       smooth=True, unwrap=unwrap, density=density)
        if isinstance(unwrap, list):
            tile, place = kit._materials[material.name][1]['tile'], random.Random(f'{kit.module}/{name}')
            du, dv = place.random(), place.random()
            for loop in obj.data.loops:
                u, v = unwrap[loop.vertex_index]
                obj.data.uv_layers['UVMap'].data[loop.index].uv = (u / tile + du, v / tile + dv)
        soften(obj, crease)

    def _welded(self, faces):
        """The faces, sharing corners that are in the same place, or a crease would show there."""
        first = {}
        same = [first.setdefault(tuple(round(c, 6) for c in v), i) for i, v in enumerate(self.vertices)]
        faces = [tuple(dict.fromkeys(same[i] for i in face)) for face in faces]
        return [face for face in faces if len(face) > 2]


def soften(obj, crease):
    """Shade edges flatter than `crease` degrees smoothly, letting the largest faces stay flat."""
    obj.data.set_sharp_from_angle(angle=math.radians(crease))
    modifier = obj.modifiers.new('normals', 'WEIGHTED_NORMAL')
    modifier.mode, modifier.weight, modifier.keep_sharp = 'FACE_AREA', 100, True
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    obj.modifiers.clear()
    obj.data = mesh


# ---- outlines ------------------------------------------------------------------------------------

def outline(width, height, radius, *, corner=3, along=(0, 0), centre=(0, 0)):
    """A rounded rectangle as (x, z) pairs, anticlockwise from the bottom right.

    `corner` is the number of segments in each corner, `along` the extra points on the horizontal
    and vertical edges. Outlines with the same numbers can be lofted together.
    """
    radius = max(min(radius, width / 2, height / 2), 1e-5)
    x, z = width / 2 - radius, height / 2 - radius
    corners = [(x, -z, -90), (x, z, 0), (-x, z, 90), (-x, -z, 180)]
    points = []
    for i, (cx, cz, start) in enumerate(corners):
        for k in range(corner + 1):
            a = math.radians(start + 90 * k / corner)
            points.append((centre[0] + cx + radius * math.cos(a), centre[1] + cz + radius * math.sin(a)))
        n = along[1 - i % 2]
        (ax, az), (bx, bz, start) = points[-1], corners[(i + 1) % 4]
        a = math.radians(start)
        bx, bz = centre[0] + bx + radius * math.cos(a), centre[1] + bz + radius * math.sin(a)
        points += [(ax + (bx - ax) * k / (n + 1), az + (bz - az) * k / (n + 1)) for k in range(1, n + 1)]
    return points


def layer(points, depth):
    """An outline at a depth, which may be a function of (x, z)."""
    return [(x, depth(x, z) if callable(depth) else depth, z) for x, z in points]


def sheet(width, height, radius, *, centre=(0, 0), front=0.0):
    """Unfolds something moulded: its front stays flat, and its sides fold out around it."""
    x0, z0 = width / 2 - radius, height / 2 - radius

    def layout(v):
        x, z = v.x - centre[0], v.z - centre[1]
        dx, dz = x - max(-x0, min(x0, x)), z - max(-z0, min(z0, z))
        far = math.hypot(dx, dz)
        push = 1 + max(0, v.y - front) / far if far > 1e-6 else 1
        return v.x + dx * (push - 1), v.z + dz * (push - 1)
    return layout


# ---- shapes --------------------------------------------------------------------------------------

def loft(loops, *, front=None, back=None, tags=None):
    """Skin over loops of equally many points, from the middle of the front outwards and then back.

    `front` and `back` close the ends, with faces of that tag. `tags` holds one tag per band.
    """
    n = len(loops[0])
    faces = [(i * n + j, (i + 1) * n + j, (i + 1) * n + (j + 1) % n, i * n + (j + 1) % n)
             for i in range(len(loops) - 1) for j in range(n)]
    marks = [tag for tag in (tags or [BODY] * (len(loops) - 1)) for _ in range(n)]
    if front is not None:
        faces.append(tuple(range(n)))
        marks.append(front)
    if back is not None:
        faces.append(tuple(reversed(range((len(loops) - 1) * n, len(loops) * n))))
        marks.append(back)
    return Shape([p for loop in loops for p in loop], faces, marks)


def plate(width, height, radius, depth, edge, *, steps=2, corner=3, taper=0.0, back=HIDDEN):
    """A slab with a flat front at Y = 0 whose edges are rounded by `edge`. It widens by `taper`."""
    loops = []
    for k in range(steps + 1):
        a = math.pi / 2 * k / steps
        inset = edge * (1 - math.sin(a))
        loops.append(layer(outline(width - 2 * inset, height - 2 * inset, radius - inset, corner=corner),
                           edge * (1 - math.cos(a))))
    loops.append(layer(outline(width + 2 * taper, height + 2 * taper, radius + taper, corner=corner), depth))
    shape = loft(loops, front=BODY, back=back)
    shape.layout = sheet(width, height, max(radius, edge))
    return shape


def hole(width, height, radius, depth, *, flare=0.0004, corner=3, skin=0.0014):
    """What to cut away for a hole in a surface at Y = 0, with a slightly broken edge.

    Deeper than `skin`, the walls count as its bottom: moulded parts are thin, and it is dark inside.
    """
    def ring(grow, y):
        return layer(outline(width + 2 * grow, height + 2 * grow, radius + grow, corner=corner), y)
    if depth <= skin:
        return loft([ring(flare, -0.003), ring(flare, 0), ring(0, flare), ring(0, depth)], front=HIDDEN, back=FLOOR)
    return loft([ring(flare, -0.003), ring(flare, 0), ring(0, flare), ring(0, skin), ring(0, depth)], front=HIDDEN, back=FLOOR,
                tags=[BODY, BODY, BODY, FLOOR])


def disc(radius, depth, edge, *, sides=16, steps=2, back=HIDDEN):
    """A round plate."""
    return plate(2 * radius, 2 * radius, radius, depth, edge, steps=steps, corner=sides // 4, back=back)


def tube(path, radius, *, sides=8, step=0.012):
    """A cable along smooth points. Returns the shape and its lightmap layout, for `add(unwrap=...)`."""
    points = _smooth([Vector(p) for p in path], step)
    vertices, unwrap, travelled = [], [], 0.0
    across = (points[1] - points[0]).orthogonal().normalized()
    for i, point in enumerate(points):
        ahead = (points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]).normalized()
        across = (across - ahead * across.dot(ahead)).normalized()
        up = ahead.cross(across)
        travelled += (point - points[i - 1]).length if i else 0
        for k in range(sides + 1):
            a = 2 * math.pi * k / sides
            vertices.append(point + (across * math.cos(a) + up * math.sin(a)) * radius)
            unwrap.append((travelled, a * radius))
    n = sides + 1
    faces = [(i * n + k, i * n + k + 1, (i + 1) * n + k + 1, (i + 1) * n + k)
             for i in range(len(points) - 1) for k in range(sides)]
    return Shape(vertices, faces), unwrap


def _smooth(points, step):
    """Points about `step` apart on a curve through the given ones."""
    ends = [2 * points[0] - points[1], *points, 2 * points[-1] - points[-2]]
    curve = []
    for a, b, c, d in zip(ends, ends[1:], ends[2:], ends[3:]):
        count = max(1, round((c - b).length / step))
        for k in range(count):
            t = k / count
            curve.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t
                                + (3 * b - a - 3 * c + d) * t ** 3))
    return [*curve, points[-1]]


def facing(origin, normal, right):
    """Where to put a shape so that its front looks along `normal`, with its X along `right`."""
    y = -Vector(normal).normalized()
    x = Vector(right)
    x = (x - y * x.dot(y)).normalized()
    z = x.cross(y)
    return Matrix.Translation(origin) @ Matrix((x, y, z)).transposed().to_4x4()
