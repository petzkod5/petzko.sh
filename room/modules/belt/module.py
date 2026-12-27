"""A jiu-jitsu belt, folded double over a hook on the pillar.

Its colours are set in frontend/src/room/parts/belt.tsx, which also draws the stitching.
"""
import math

from curves import loft, set_uv, tube, turned
from mathutils import Vector

LIGHTMAP = 512
WALL = 1.74  # the pillar's side
Y, Z = 1.752, 1.60  # where the hook is
PEG = 0.0065
WIDTH, THICK = 0.040, 0.0046
LOOP, SHORT, LONG = 0.70, 0.56, 0.635  # how far the fold and the two ends hang down
BAR = (0.028, 0.128)  # the rank bar, measured from the end


def build(kit, scene):
    cotton = kit.material('belt', color=(0.035, 0.09, 0.33), roughness=0.92)
    bar = kit.material('belt-bar', color=(0.012, 0.012, 0.013), roughness=0.9)
    brass = kit.material('hook', color=(0.36, 0.25, 0.12), roughness=0.36, metalness=0.75)

    frames = centre_line()
    strap(kit, 'belt', frames, cotton, WIDTH, THICK)
    start, end = (next(i for i, frame in enumerate(frames) if frame[3] >= at) for at in BAR)
    strap(kit, 'bar', frames[start:end + 1], bar, WIDTH + 0.0012, THICK + 0.0014)

    # The hook: a round plate, and a peg that turns up at its tip.
    plate = [(0.017, 0), (0.017, 0.003), (0.0155, 0.0045), (0.0155, 0.0045), (0.008, 0.0055), (0, 0.0055)]
    points, faces, unwrap = turned(plate, segments=24)
    points = [(WALL - z, Y + y, Z - 0.006 + x) for x, y, z in points]
    kit.mesh('plate', points, faces, brass, unwrap=unwrap, smooth=True, density=2)
    path = [(0, -0.006), (0.02, -0.0065), (0.040, -0.006), (0.052, -0.003), (0.060, 0.004), (0.064, 0.014), (0.0645, 0.020)]
    radii = [PEG, PEG, PEG, PEG, PEG, PEG * 1.08, PEG * 0.9]
    points, faces, unwrap = tube([(WALL - n, Y, Z + z) for n, z in path], radii, 12)
    kit.mesh('peg', points, faces, brass, unwrap=unwrap, smooth=True, density=2)


def ease(x):
    x = min(1, max(0, x))
    return x * x * (3 - 2 * x)


def strand(side, layer, d, length):
    """One hanging layer, `d` below the hook: its middle, and which way its face looks.

    side: -1 has the two ends, 1 has the fold. layer: 1 lies outside, -1 inside, against the peg.
    """
    down = d / length
    # Over the peg the flat of the belt looks sideways; hanging free, it turns to face the room.
    turn = math.radians(48 if side < 0 else 118) * ease(d / 0.34) + 0.10 * math.sin(7 * d + side)
    apart = 0.5 * THICK + 0.0003
    if side > 0:
        apart += 0.0105 * ease((down - 0.62) / 0.38)  # a stiff belt won't fold flat
    else:
        apart += 0.007 * ease((down - 0.45) / 0.55)
        turn += layer * 0.22 * ease((down - 0.35) / 0.65)
    sideways = side * (PEG + THICK + 0.0145 * ease(d / 0.24) + 0.004 * math.sin(5.5 * d + 0.8 * side))
    out = 0.034 - 0.012 * ease(d / 0.35) + 0.004 * math.sin(9 * d + 2 * side)
    if side > 0:
        out += 0.009 * ease(d / 0.2)  # hangs in front of the ends
    face = Vector((-math.sin(turn), side * math.cos(turn), 0))
    middle = Vector((WALL - out, Y + sideways, Z - d)) + face * layer * apart
    return middle, face


def centre_line():
    """The belt from the end with the bar to the other: (middle, face, along, distance)."""
    step = 0.011
    line = []

    def hang(side, layer, start, stop, length):
        count = max(2, round(abs(stop - start) / step))
        for i in range(count + 1):
            d = start + (stop - start) * i / count
            line.append(strand(side, layer, d, length))

    def over(first, layer):
        """Round the top of the peg, from one side to the other."""
        r = PEG + THICK * (1 if layer < 0 else 2) - THICK / 2 + 0.0003
        for i in range(1, 8):
            angle = math.pi * i / 8
            face = Vector((0, first * math.cos(angle), math.sin(angle)))
            line.append((Vector((WALL - 0.034, Y, Z)) + face * r, face))

    hang(-1, 1, LONG, 0, LONG)
    over(-1, 1)
    hang(1, 1, 0, LOOP, LOOP)
    # The fold at the bottom.
    (a, face), (b, _) = strand(1, 1, LOOP, LOOP), strand(1, -1, LOOP, LOOP)
    middle, r = (a + b) / 2, (a - b).length / 2
    for i in range(1, 8):
        angle = math.pi * i / 8
        out = face * math.cos(angle) + Vector((0, 0, -1.15 * math.sin(angle)))
        line.append((middle + out * r, out.normalized()))
    hang(1, -1, LOOP, 0, LOOP)
    over(1, -1)
    hang(-1, -1, 0, SHORT, SHORT)

    frames, distance = [], 0.0
    fold = len(line) // 2
    for i, (middle, face) in enumerate(line):
        along = (line[min(i + 1, len(line) - 1)][0] - line[max(i - 1, 0)][0]).normalized()
        if i:
            distance += (middle - line[i - 1][0]).length
        frames.append([middle, face, along, distance])
    # Keep one face up along the whole belt: flip whenever it turns over.
    for before, frame in zip(frames, frames[1:]):
        if before[1].dot(frame[1]) < 0:
            frame[1] = -frame[1]
    return frames


def strap(kit, name, frames, material, width, thick):
    w, t = width / 2, thick / 2
    outline = [(-w, -t * 0.4), (-w + 0.0012, -t * 0.9), (-w * 0.5, -t), (w * 0.5, -t), (w - 0.0012, -t * 0.9), (w, -t * 0.4),
               (w, t * 0.4), (w - 0.0012, t * 0.9), (w * 0.5, t), (-w * 0.5, t), (-w + 0.0012, t * 0.9), (-w, t * 0.4)]
    rings = []
    for middle, face, along, _ in frames:
        face = (face - along * face.dot(along)).normalized()
        across = face.cross(along)
        rings.append([middle + across * x + face * y for x, y in outline])
    points, faces, unwrap = loft(rings)
    obj = kit.mesh(name, points, faces, material, unwrap=unwrap, smooth=True)
    # Across the belt, and along it in belt widths, for the stitching.
    n = len(outline) + 1
    grid = n * len(frames)

    def uv(i):
        if i < grid:
            x = outline[(i % n) % len(outline)][0]
            return x / width + 0.5, frames[i // n][3] / WIDTH
        end = frames[0] if i < grid + len(outline) else frames[-1]
        return outline[(i - grid) % len(outline)][0] / width + 0.5, end[3] / WIDTH
    set_uv(obj, uv)
    # One strip this long would leave most of the lightmap empty, so cut it into lengths.
    light = obj.data.uv_layers['Lightmap'].data
    for face in obj.data.polygons:
        v = sum(light[loop].uv.y for loop in face.loop_indices) / face.loop_total
        for loop in face.loop_indices:
            light[loop].uv.x += 0.2 * (v // 0.33)
