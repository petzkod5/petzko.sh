"""What lies around the computer: a ball mouse on its pad, floppies, and every cable."""
import math
from itertools import accumulate

from mathutils import Matrix, Vector

from hardware import DESK, MONITOR, Printing, merged, plain, plastic, plastics, printed
from shapes import BODY, HIDDEN, Shape, facing, hole, layer, loft, outline, plate, tube

LIGHTMAP = 1024

PAD = (0.905, 1.150)
PAD_TOP = DESK + 0.0046


def build(kit, scene):
    look = plastics(kit)
    look['navy'] = merged(plastic(kit, 'abs-navy', (0.030, 0.050, 0.110), 0.95), 'plastic')
    pad(kit)
    mouse(kit, look)
    ink = Printing(kit)
    for i, (x, y, z, turn, shell, label) in enumerate((
            (0.108, 1.168, 0, 9, 'black', 'boot'), (-0.012, 1.262, 0, -13, 'grey', 'backup'),
            (-0.004, 1.254, 0.0034, 6, 'navy', 'games'))):
        place = facing((x, y, DESK + z + 0.0034), (0, 0, 1), (math.cos(math.radians(turn)), math.sin(math.radians(turn)), 0))
        floppy(kit, look, ink, f'floppy-{i}', place, look[shell], label)
    ink.finish()
    cables(kit, look)


def pad(kit):
    cloth = kit.material('pad-cloth', texture='linen', color=(0.085, 0.125, 0.200), roughness=0.95, tile=0.22)
    foam = plain(kit, 'pad-foam', color=(0.018, 0.018, 0.019), roughness=0.95)
    place = facing((*PAD, PAD_TOP), (0, 0, 1), (1, 0.02, 0))
    top = plate(0.226, 0.190, 0.021, 0.0008, 0.0007, corner=9)
    top.at(place).add(kit, 'pad', cloth)
    loft([layer(outline(w, h, 0.0208, corner=9), y) for w, h, y in ((0.2255, 0.1895, 0.0008), (0.2262, 0.1902, 0.0044))]
         ).at(place).add(kit, 'pad-foam', foam)


# ---- mouse ---------------------------------------------------------------------------------------

LENGTH = 0.112


def half_width(t):
    """Of the mouse, seen from above, from its nose (t = 0) to its heel (t = 1)."""
    body = 0.0300 + 0.0032 * math.sin(math.pi * min(1, max(0, (t - 0.1) / 1.1)))
    if t < 0.10:
        body *= (1 - (1 - t / 0.10) ** 4) ** (1 / 4)
    if t > 0.56:
        body *= max(0, 1 - ((t - 0.56) / 0.44) ** 2.5) ** (1 / 2.5)
    return body


def crown(t):
    height = 0.0190 + 0.0135 * math.sin(math.pi * min(1, (t + 0.02) / 1.18)) ** 1.5
    if t < 0.07:
        height *= (1 - (1 - t / 0.07) ** 3) ** (1 / 3) * 0.75 + 0.25
    if t > 0.62:
        height *= max(0, 1 - ((t - 0.62) / 0.38) ** 2.6) ** (1 / 2.6)
    return height


def skin(t, a, shrink=1.0):
    """A point on the mouse: `a` goes over the top from its right side (0) to its left (pi)."""
    c, s = math.cos(a), math.sin(a)
    power = 2 / 3.0
    x = half_width(t) * math.copysign(abs(c) ** power, c)
    z = crown(t) * abs(s) ** power
    return Vector((x * shrink, LENGTH * (0.5 - t) * (1 - (1 - shrink) * 0.4), 0.0052 + z * shrink))


def mouse(kit, look):
    place = Matrix.Translation((PAD[0] - 0.004, PAD[1] - 0.004, PAD_TOP)) @ Matrix.Rotation(math.radians(-7), 4, 'Z')
    split = 0.48  # the nose rolls away from the seat, so this looks like two fifths
    seam = 0.0062

    def eased(low, high, n, *, start=False, end=False):
        """Steps that crowd together at the ends that curve away."""
        steps = []
        for i in range(n + 1):
            f = i / n
            if start and end:
                f = f * f * (3 - 2 * f)
            elif start:
                f = 1 - math.cos(f * math.pi / 2)
            elif end:
                f = math.sin(f * math.pi / 2)
            steps.append(low + (high - low) * f)
        return steps

    def patch(name, ts, angles, seams, material):
        """Part of the skin. At its seams, the edge turns down and ends, over the dark inside."""
        rows = [(t, 1.0) for t in ts]
        columns = [(a, 1.0) for a in angles]
        if 'front' in seams:
            rows = [(ts[0], 0.984), (ts[0] + 0.004, 1.0)] + rows[1:]
        if 'back' in seams:
            rows = rows[:-1] + [(ts[-1] - 0.004, 1.0), (ts[-1], 0.984)]
        if 'low' in seams:
            columns = [(angles[0], 0.984), (angles[0] + 0.022, 1.0)] + columns[1:]
        if 'high' in seams:
            columns = columns[:-1] + [(angles[-1] - 0.022, 1.0), (angles[-1], 0.984)]
        grid = [[skin(t, a, min(r, c)) for a, c in columns] for t, r in rows]
        n = len(columns)
        faces = [(i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j)
                 for i in range(len(rows) - 1) for j in range(n - 1)]
        # Unrolled from the ridge along the middle.
        ridge = min(range(n), key=lambda j: abs(columns[j][0] - math.pi / 2))
        unwrap, down = [], 0.0
        for i, row in enumerate(grid):
            down += (row[ridge] - grid[i - 1][ridge]).length if i else 0
            steps = [0.0, *accumulate((b - a).length for a, b in zip(row, row[1:]))]
            unwrap += [(steps[ridge] - step, -down) for step in steps]
        Shape([p for row in grid for p in row], faces).at(place).add(kit, name, material, crease=75, unwrap=unwrap)

    side = [0, 0.08, 0.20, 0.36, 0.56, 0.80, 1.06, 1.32, 1.47]
    middle = math.pi / 2
    gap = 0.0036
    patch('mouse-right', eased(0.002, split - seam, 11, start=True), side + [middle - gap], {'back', 'high'}, look['pale'])
    patch('mouse-left', eased(0.002, split - seam, 11, start=True), [middle + gap] + [math.pi - a for a in reversed(side)],
          {'back', 'low'}, look['pale'])
    patch('mouse-body', eased(split + seam, 0.99999, 16, end=True), side + [middle] + [math.pi - a for a in reversed(side)],
          {'front'}, look['pale'])
    nose = [skin(0.002, math.pi * k / 14) for k in range(15)]
    Shape(nose, [tuple(reversed(range(15)))]).at(place).add(kit, 'mouse-nose', look['pale'])
    ts = eased(0.01, 0.98, 10, start=True, end=True)
    inner = [[skin(t, math.pi * k / 10, 0.95) for k in range(11)] for t in ts]
    Shape([p for row in inner for p in row], [(i * 11 + j, i * 11 + j + 1, (i + 1) * 11 + j + 1, (i + 1) * 11 + j)
                                              for i in range(10) for j in range(10)]).at(place).add(kit, 'mouse-inside', look['gap'])

    # The base, a hairline below the shell.
    ts = eased(0.002, 0.99999, 24, start=True, end=True)

    def ring(inset, z):
        right = [(max(half_width(t) - inset, 0.0004), LENGTH * (0.5 - t) * (1 - 2 * inset / LENGTH)) for t in reversed(ts)]
        return [(x, -z, y) for x, y in right] + [(-x, -z, y) for x, y in reversed(right)]
    flat = facing((0, 0, 0), (0, 0, 1), (1, 0, 0))
    loft([ring(0.0030, 0.0047), ring(0.0007, 0.0047), ring(0.0001, 0.0042), ring(0.0001, 0.0018), ring(0.0012, 0.0006)]
         ).at(place @ flat).add(kit, 'mouse-base', look['pale'])


# ---- floppies ------------------------------------------------------------------------------------

def floppy(kit, look, ink, name, place, plastic, label):
    """A 3.5-inch disk lying face up: X across the label, Z towards its shutter."""
    shell = plate(0.090, 0.094, 0.0018, 0.0033, 0.0005, steps=1, corner=2)
    cuts = hole(0.0712, 0.0560, 0.0022, 0.00035, flare=0.0002, corner=2).at((0, 0, -0.0172))
    cuts += hole(0.0640, 0.0350, 0.0015, 0.00040, flare=0.0002, corner=2).at((-0.0035, 0, 0.0320))
    cuts.tags = [BODY if tag != HIDDEN else tag for tag in cuts.tags]
    for x in (-0.0405, 0.0405):
        cuts += hole(0.0036, 0.0042, 0.0003, 0.0025, flare=0.0002, corner=1).at((x, 0, -0.0405))
    cuts += hole(0.0200, 0.0080, 0.0002, 0.0100, flare=0, corner=1).at(
        Matrix.Translation((0.0460, 0, 0.0480)) @ Matrix.Rotation(math.radians(45), 4, 'Y'))
    shell.cut(cuts).at(place).add(kit, name, plastic, floor=look['gap'])
    printed(kit, f'{name}-label', f'label-{label}', place @ Matrix.Translation((0, 0.00022, -0.0172)), 0.0700, 0.0547)
    shutter = plate(0.0470, 0.0325, 0.0010, 0.0007, 0.0002, steps=1, corner=1)
    shutter = shutter.cut(hole(0.0120, 0.0250, 0.0008, 0.0005, flare=0.0001, corner=1).at((0.0120, 0, 0)))
    lid = place @ Matrix.Translation((-0.0035, -0.00005, 0.0307))
    shutter.at(lid).add(kit, f'{name}-shutter', look['chrome'], floor=look['gap'])
    ink.sheet('shutter', lid @ Matrix.Translation((-0.0010, 0, 0)), 0.0440, 0.0293)


# ---- cables --------------------------------------------------------------------------------------

def cables(kit, look):
    grey = plain(kit, 'cord-grey', color=(0.42, 0.395, 0.335), roughness=0.55)
    black = plain(kit, 'cord-black', color=(0.020, 0.019, 0.018), roughness=0.5)

    def cord(name, material, radius, path, *, boots=(), sides=8, step=0.014):
        shape, unwrap = tube(path, radius, sides=sides, step=step)
        shape.add(kit, name, material, unwrap=unwrap, density=0.45, crease=180)
        for i, (start, towards, length) in enumerate(boots):
            boot(f'{name}-boot-{i}', material, Vector(start), Vector(towards), radius, length)

    def boot(name, material, start, towards, radius, length):
        """The ribbed sleeve where a cord leaves a plug."""
        rings, ribs = [], 5
        for i in range(ribs * 4 + 1):
            f = i / (ribs * 4)
            r = radius * (2.0 - 0.75 * f) - (radius * 0.28 if i % 4 >= 2 else 0)
            rings.append(layer(outline(2 * r, 2 * r, r, corner=2), length * (1 - f)))
        loft(rings[::-1]).at(facing(start, -(towards - start), (towards - start).orthogonal()) @ Matrix.Translation((0, -length, 0))
                             ).add(kit, name, material, crease=30, density=0.7)

    low = DESK + 0.0026
    cord('keyboard-cord', grey, 0.0024, [
        (0.372, 1.216, 0.7565), (0.369, 1.234, 0.7535), (0.352, 1.254, 0.7450), (0.312, 1.264, low), (0.270, 1.283, low),
        (0.248, 1.330, low), (0.240, 1.420, low), (0.252, 1.540, low), (0.247, 1.650, low), (0.268, 1.728, low),
        (0.320, 1.757, low + 0.004), (0.366, 1.744, 0.768), (0.372, 1.716, 0.776)],
         boots=[((0.372, 1.216, 0.7565), (0.369, 1.234, 0.7540), 0.014)])
    nose = Matrix.Translation((PAD[0] - 0.004, PAD[1] - 0.004, PAD_TOP)) @ Matrix.Rotation(math.radians(-7), 4, 'Z')
    start, ahead = nose @ Vector((0, 0.054, 0.0100)), nose @ Vector((0, 0.070, 0.0088))
    cord('mouse-cord', grey, 0.0019, step=0.010, path=[
        start, ahead, (0.922, 1.246, PAD_TOP + 0.0022), (0.934, 1.276, DESK + 0.0021), (0.938, 1.318, DESK + 0.0021),
        (0.908, 1.352, DESK + 0.0021), (0.852, 1.352, DESK + 0.0021), (0.800, 1.374, DESK + 0.0021), (0.778, 1.440, DESK + 0.0021),
        (0.784, 1.560, DESK + 0.0021), (0.764, 1.680, DESK + 0.0021), (0.712, 1.752, DESK + 0.0024), (0.655, 1.750, 0.764),
        (0.636, 1.716, 0.776)], boots=[(start, ahead, 0.012)])

    def behind(x, z, y=0.383):
        return MONITOR @ Vector((x, y, z))
    video = [behind(-0.060, -0.100), behind(-0.060, -0.103, 0.415), (0.438, 1.745, 0.955), (0.432, 1.762, 0.890),
             (0.438, 1.768, 0.830), (0.450, 1.750, 0.796), (0.452, 1.716, 0.794)]
    cord('video-cord', grey, 0.0040, video, boots=[(video[0], video[1], 0.022)])
    bead = Vector((0.4325, 1.7605, 0.900))
    loft([layer(outline(2 * r, 2 * r, r, corner=3), y) for r, y in ((0.004, 0), (0.0085, 0), (0.0095, 0.001), (0.0095, 0.033),
                                                                    (0.0085, 0.034), (0.004, 0.034))]
         ).at(facing(bead, (-0.1, -0.17, 1), (1, 0, 0))).add(kit, 'video-bead', grey)

    # Two mains leads hang behind the desk to a socket on the wall.
    socket = Vector((0.105, 1.8990, 0.300))
    monitor_lead = [behind(0.070, -0.095), behind(0.070, -0.099, 0.418), (0.572, 1.768, 0.930), (0.574, 1.796, 0.830), (0.568, 1.810, 0.735),
                    (0.530, 1.826, 0.560), (0.430, 1.842, 0.330), (0.300, 1.850, 0.215), (0.180, 1.856, 0.225), (0.118, 1.858, 0.285),
                    (0.105, 1.866, 0.318), (0.105, 1.876, 0.3215)]
    cord('monitor-lead', black, 0.0037, monitor_lead, sides=6, step=0.03, boots=[(monitor_lead[0], monitor_lead[1], 0.024)])
    cord('case-lead', black, 0.0037, sides=6, step=0.03, path=[
        (0.600, 1.716, 0.800), (0.602, 1.745, 0.799), (0.606, 1.782, 0.782), (0.608, 1.806, 0.740), (0.596, 1.818, 0.640), (0.540, 1.834, 0.400),
        (0.420, 1.846, 0.200), (0.290, 1.850, 0.125), (0.175, 1.855, 0.145), (0.115, 1.858, 0.225), (0.105, 1.866, 0.272), (0.105, 1.876, 0.2785)],
         boots=[((0.600, 1.716, 0.800), (0.602, 1.745, 0.799), 0.024)])
    paint = plain(kit, 'socket-paint', color=(0.76, 0.70, 0.61), roughness=0.5)
    plate(0.072, 0.116, 0.004, 0.0055, 0.003, corner=3).at(socket - Vector((0, 0.0050, 0))).add(kit, 'socket', paint, density=0.7)
    for i, z in enumerate((0.0215, -0.0215)):
        plate(0.026, 0.024, 0.006, 0.020, 0.003, corner=3, taper=0.001).at(socket + Vector((0, -0.0245, z))).add(
            kit, f'plug-{i}', look['black'], density=0.7)
