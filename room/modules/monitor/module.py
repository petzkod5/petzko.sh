"""A beige 15-inch CRT monitor on a tilt-and-swivel base. The browser draws its glass and lamps with
frontend/src/room/parts/monitor.tsx.

Measured in metres from the middle of the glass and square to it: X right, Y into the tube, Z up.
"""
import math

from mathutils import Matrix

from hardware import (CASE_TOP, CRT, MONITOR, Printing, badge, button, button_hole, lamp, plastics, set_uv)
from shapes import BODY, FLOOR, HIDDEN, Shape, facing, hole, layer, loft, outline, sheet

LIGHTMAP = 1024

WIDTH, TOP, BOTTOM, CORNER = 0.374, 0.149, -0.201, 0.017
FRONT = -0.010  # the bezel stands this far in front of the glass
SEAM = 0.054  # where the bezel meets the housing
CONTROLS = -0.1765
POINTS = dict(corner=7, along=(6, 4))


def build(kit, scene):
    look = plastics(kit)
    glass(kit)
    housing(kit, look)
    base(kit, look)
    front(kit, look)


def bulge(x, z):
    """How far the glass has curved back at a point."""
    return CRT['radius'] - math.sqrt(CRT['radius'] ** 2 - x * x - z * z)


def opening(grow):
    width, height = CRT['opening']
    return outline(width + 2 * grow, height + 2 * grow, CRT['openingCorner'] + grow, **POINTS)


def glass(kit):
    """The face of the tube, a piece of a sphere. Texture coordinates run from 0 to 1 over the picture."""
    tube = kit.material('glass', color=(0.040, 0.050, 0.044), roughness=0.6)
    rings = 7
    loops = [[(x * k / rings, z * k / rings) for x, z in opening(0.003)] for k in range(1, rings + 1)]
    points = [(0, 0)] + [p for loop in loops for p in loop]
    n = len(loops[0])
    faces = [(0, 1 + j, 1 + (j + 1) % n) for j in range(n)]
    faces += [(1 + i * n + j, 1 + (i + 1) * n + j, 1 + (i + 1) * n + (j + 1) % n, 1 + i * n + (j + 1) % n)
              for i in range(rings - 1) for j in range(n)]
    shape = Shape([(x, bulge(x, z), z) for x, z in points], faces).at(MONITOR)
    obj = kit.mesh('glass', shape.vertices, shape.faces, tube, smooth=True, unwrap=points, density=0.7)
    width, height = CRT['picture']
    set_uv(obj, [(x / width + 0.5, z / height + 0.5) for x, z in points])


def housing(kit, look):
    """Bezel and rear housing in one skin, from the lip around the glass to the back."""
    def face(inset, y, width=WIDTH, top=TOP, bottom=BOTTOM, corner=CORNER):
        points = outline(width - 2 * inset, top - bottom - 2 * inset, max(corner - inset, 0.002),
                         centre=(0, (top + bottom) / 2), **POINTS)
        return layer(points, y)

    def lip(grow, gap):
        return layer(opening(grow), lambda x, z: bulge(x, z) - gap)

    edge = 0.0065
    parts = [
        (HIDDEN, [layer(opening(0.003), 0.045)]),  # closes the solid behind the glass
        (FLOOR, [lip(0.003, 0), lip(0.0010, 0.0009), lip(0.0002, 0.0012)]),  # the crack around the glass
        (BODY, [lip(0, 0.0019), lip(0.0006, 0.0028), layer(opening(0.0135), FRONT + 0.0036),
                layer(opening(0.0150), FRONT + 0.0012), layer(opening(0.0175), FRONT)]),
        (BODY, [face(edge * (1 - math.sin(a)), FRONT + edge * (1 - math.cos(a)))
                for a in (math.radians(d) for d in (0, 22, 45, 67, 90))]),
        (BODY, [face(-0.0008, SEAM - 0.0008)]),
        (FLOOR, [face(-0.0003, SEAM - 0.0002), face(0.0028, SEAM), face(0.0028, SEAM + 0.0013)]),
        (BODY, [face(0.0012, SEAM + 0.0015), face(0.0006, SEAM + 0.0021)]),
    ]
    loops = [loop for _, part in parts for loop in part]
    tags = [tag for tag, part in parts for _ in part]  # of the band behind each loop
    for y, width, top, bottom, corner in (
            (0.166, 0.364, 0.146, -0.198, 0.020), (0.176, 0.360, 0.1445, -0.1965, 0.022),
            (0.186, 0.350, 0.1405, -0.194, 0.024), (0.272, 0.262, 0.110, -0.172, 0.030),
            (0.282, 0.253, 0.1065, -0.169, 0.030), (0.294, 0.249, 0.104, -0.167, 0.030),
            (0.372, 0.236, 0.096, -0.158, 0.028), (0.379, 0.233, 0.094, -0.156, 0.026),
            (0.383, 0.225, 0.090, -0.152, 0.024)):
        loops.append(face(0, y, width, top, bottom, corner))
        tags.append(BODY)
    skin = loft(loops, front=HIDDEN, back=BODY, tags=tags[:-1])

    # Buttons, a groove that sets off the control strip, and the vents.
    holes = button_hole(0.137, CONTROLS + 0.001, 0.021, 0.0125, 0.003).at((0, FRONT, 0))
    for x in BUTTONS:
        holes += button_hole(x, CONTROLS, 0.0155, 0.0062, 0.0016).at((0, FRONT, 0))
    holes += hole(0.0064, 0.0034, 0.0010, 0.0010).at((0.1155, FRONT, CONTROLS + 0.001))
    holes += hole(WIDTH + 0.02, 0.0010, 0.0002, 0.0014, corner=1).at((0, FRONT, -0.1585))
    for side in (-1, 1):
        for i in range(10):
            y = 0.092 + 0.0078 * i
            wall = side * (0.1864 - 0.0044 * (y - 0.056) / 0.11)
            holes += hole(0.0034, 0.105, 0.0017, 0.006, flare=0.0005, corner=2).at(
                facing((wall, y, -0.105), (side, 0, 0), (0, 1, 0)))
    slope = math.atan2(0.0305, 0.086)
    for i in range(24):
        middle = (-0.1035 + 0.009 * i, 0.229, 0.1405 - 0.043 * math.tan(slope))
        holes += hole(0.0040, 0.070, 0.0020, 0.006, flare=0.0005, corner=2).at(
            facing(middle, (0, math.sin(slope), math.cos(slope)), (1, 0, 0)))
    bezel, rear = skin.cut(holes).split(lambda p: p.y < SEAM + 0.0005)
    bezel.layout = unfolded
    bezel.at(MONITOR).add(kit, 'bezel', look['beige'], floor=look['gap'])
    rear.at(MONITOR).add(kit, 'housing', look['beige'], floor=look['gap'], density=0.5, unwrap='sides')


def unfolded(v):
    """The bezel, laid out flat: its sides fold outwards, and the slope around the glass inwards."""
    width, height = CRT['opening']
    radius = CRT['openingCorner']
    dx = v.x - max(-width / 2 + radius, min(width / 2 - radius, v.x))
    dz = v.z - max(-height / 2 + radius, min(height / 2 - radius, v.z))
    far = math.hypot(dx, dz)
    if 0 < far < radius + 0.0176:
        pull = 0.4 * (v.y - FRONT) / far
        return v.x - dx * pull, v.z - dz * pull
    return sheet(WIDTH, TOP - BOTTOM, CORNER, centre=(0, (TOP + BOTTOM) / 2), front=FRONT)(v)


BUTTONS = [-0.048, -0.024, 0, 0.024, 0.048]


def front(kit, look):
    """Everything that sits on the bezel."""
    def on(x, z, y=FRONT):
        return MONITOR @ Matrix.Translation((x, y, z))
    badge(kit, 'badge', on(0, -0.1435), look)
    for i, x in enumerate(BUTTONS):
        button(kit, f'control-{i}', on(x, CONTROLS), 0.0155, 0.0062, 0.0016, look['button'])
    button(kit, 'power', on(0.137, CONTROLS + 0.001), 0.021, 0.0125, 0.003, look['button'], proud=0.0022, edge=0.0011)
    lamp(kit, 'lamp', on(0.1155, CONTROLS + 0.001), 0.006, 0.003)
    ink = Printing(kit)
    ink.sheet('chin', on(0, -0.160), 0.300, 0.050)
    ink.finish()


def base(kit, look):
    """A ball in a socket under the monitor, on a broad foot."""
    y = CRT['center'][1] + 0.150
    round_ = dict(corner=10)

    def ring(radius, down, square=None):
        if square:
            return layer(outline(*square, radius, **round_), down)
        return layer(outline(2 * radius, 2 * radius, radius, **round_), down)
    top = 0.925
    down = top - CASE_TOP
    foot = [ring(0.066, 0), ring(0.084, 0.0085), ring(0.0955, 0.0185), ring(0.1015, 0.0290), ring(0.1028, 0.0370),
            ring(0.1035, 0.0420), ring(0.1065, 0.0440),
            ring(0.078, down - 0.0145, (0.246, 0.226)), ring(0.076, down - 0.0125, (0.272, 0.250)),
            ring(0.077, down - 0.0105, (0.277, 0.255)), ring(0.078, down - 0.0078, (0.279, 0.257)),
            ring(0.078, down - 0.0004, (0.280, 0.258))]
    ball = loft(foot)
    ball.layout = sheet(0.12, 0.12, 0.06)
    ball.at(facing((CRT['center'][0], y, top), (0, 0, 1), (1, 0, 0))).add(kit, 'foot', look['beige'], density=0.7)
    # The socket hangs from the housing and tilts with it.
    socket = [ring(0.099, -0.010), ring(0.1085, -0.010), ring(0.110, -0.0085), ring(0.114, 0.006)]
    under = MONITOR @ facing((0, 0.150, BOTTOM - 0.001), (0, 0, -1), (1, 0, 0)) @ Matrix.Translation((0, 0.004, 0))
    collar = loft(socket)
    collar.layout = sheet(0.198, 0.198, 0.099, front=-0.010)
    collar.at(under).add(kit, 'socket', look['beige'], density=0.7)
    loft([ring(0.080, 0.004), ring(0.0995, -0.0095)]).at(under).add(kit, 'socket-inside', look['gap'])
