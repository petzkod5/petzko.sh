"""Round and bent shapes for kit.mesh: things turned on a lathe, and tubes and straps along a path."""
import math

from mathutils import Vector


def turned(profile, center=(0, 0), segments=32, wobble=None):
    """Turn a profile of (radius, height) around a vertical axis.

    List it from the bottom, up the outside, to the top. Repeat a point to get a sharp edge there.
    `wobble(angle, index)` may add to the radius and height of each point. Returns vertices, faces and unwrap.
    """
    widest = max(r for r, _ in profile)
    arc = [0.0]
    for a, b in zip(profile, profile[1:]):
        arc.append(arc[-1] + math.dist(a, b))
    points, unwrap = [], []
    for k, (r, z) in enumerate(profile):
        for i in range(segments + 1):
            angle = 2 * math.pi * (i % segments) / segments
            dr, dz = wobble(angle, k) if wobble else (0, 0)
            points.append((center[0] + (r + dr) * math.cos(angle), center[1] + (r + dr) * math.sin(angle), z + dz))
            unwrap.append((widest * 2 * math.pi * i / segments, arc[k]))
    n = segments + 1
    faces = []
    for k in range(len(profile) - 1):
        if profile[k] == profile[k + 1]:
            continue
        for i in range(segments):
            quad = [k * n + i, k * n + i + 1, (k + 1) * n + i + 1, (k + 1) * n + i]
            if profile[k][0] == 0:
                quad.pop(1)
            elif profile[k + 1][0] == 0:
                quad.pop(2)
            faces.append(tuple(quad))
    return points, faces, unwrap


def tube(path, radius, sides=10):
    """A round tube along a list of points. `radius` is a number or one for each point."""
    path = [Vector(p) for p in path]
    radii = radius if isinstance(radius, (list, tuple)) else [radius] * len(path)
    tangents = [(path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized() for i in range(len(path))]
    side = tangents[0].orthogonal().normalized()
    frames = []
    for tangent in tangents:
        side = (side - tangent * side.dot(tangent)).normalized()
        frames.append((side, tangent.cross(side)))
    circle = [(math.cos(2 * math.pi * i / sides), math.sin(2 * math.pi * i / sides)) for i in range(sides)]
    rings = [[p + (a * u + b * v) * r for u, v in circle] for p, (a, b), r in zip(path, frames, radii)]
    return loft(rings)


def loft(rings):
    """Skin a list of closed outlines, anticlockwise as seen from the last one. The ends are closed."""
    n = len(rings[0])
    points, unwrap, along = [], [], 0.0
    for k, ring in enumerate(rings):
        if k:
            along += (sum(ring, Vector()) / n - sum(rings[k - 1], Vector()) / n).length
        around = 0.0
        for i in range(n + 1):
            if i:
                around += (rings[len(rings) // 2][i % n] - rings[len(rings) // 2][i - 1]).length
            points.append(tuple(ring[i % n]))
            unwrap.append((around, along))
    m = n + 1
    faces = [(k * m + i, k * m + i + 1, (k + 1) * m + i + 1, (k + 1) * m + i) for k in range(len(rings) - 1) for i in range(n)]
    for ring, height, order in ((rings[0], -0.01, -1), (rings[-1], along + 0.01, 1)):
        start = len(points)
        points += [tuple(p) for p in ring]
        middle = sum(ring, Vector()) / n
        across = (ring[0] - middle).normalized()
        up = (ring[1] - middle)
        up = (up - across * up.dot(across)).normalized()
        unwrap += [((p - middle).dot(across), height + order * 0.05 + (p - middle).dot(up)) for p in ring]
        faces.append(tuple(range(start, start + n))[::order])
    return points, faces, unwrap


def smooth_path(points, steps=8):
    """A smooth curve through a few points (Catmull-Rom)."""
    p = [Vector(q) for q in points]
    p = [2 * p[0] - p[1], *p, 2 * p[-1] - p[-2]]
    out = []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
        for i in range(steps):
            t = i / steps
            out.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return [*out, p[-2]]


def set_uv(obj, uv):
    """Replace an object's texture coordinates by `uv(vertex index)`."""
    layer = obj.data.uv_layers['UVMap'].data
    for loop in obj.data.loops:
        layer[loop.index].uv = uv(loop.vertex_index)
