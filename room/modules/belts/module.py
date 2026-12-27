"""Five jiu-jitsu belts, folded and draped over the rack's rod.

frontend/src/room/belts.ts says which of them are on show. The browser hides the rest, and draws the
colours, the stitching and the stripes, so here they are all the same gray.
"""
import math
import random

from curves import loft, set_uv
from mathutils import Vector

LIGHTMAP = 512
CHANGES = True  # must leave no trace in the light on other things

# Where the rack is; see ../belt-rack/module.py.
CENTER, HEIGHT, BAY, ROD, OUT = -0.12, 1.43, 0.125, 0.009, 0.066
WIDTH, THICK = 0.040, 0.0048
BAR = (0.026, 0.126)  # the rank bar, measured from the belt's end


def build(kit, scene):
    wall = scene['room']['max'][1]
    for i in range(5):
        cotton = kit.material(f'belt-{i}', color=(0.3, 0.3, 0.3), roughness=0.92)
        bar = kit.material(f'belt-bar-{i}', color=(0.1, 0.1, 0.1), roughness=0.88)
        cotton['place'] = bar['place'] = i  # or the compressor would merge five materials that look the same
        frames = drape(Vector((CENTER + (i - 2) * BAY, wall - OUT, HEIGHT)), random.Random(f'belt {i}'))
        strap(kit, f'belt-{i}', frames, cotton, WIDTH, THICK)
        start, end = (min(range(len(frames)), key=lambda k: abs(frames[k][3] - at)) for at in BAR)
        strap(kit, f'bar-{i}', frames[start:end + 1], bar, WIDTH + 0.0012, THICK + 0.0014, one=True)


def ease(x):
    x = min(1, max(0, x))
    return x * x * (3 - 2 * x)


def drape(rod, rng):
    """The belt's middle line from the end with the bar to the other: (middle, face, along, distance).

    It goes over the rod three times: up the front, down the back, a fold, up the back, down the
    front, a fold, up the front, and down the back.
    """
    vary = lambda amount: rng.uniform(-amount, amount)
    lean = rng.choice((-1, 1))
    # How far each stretch hangs down, and how far sideways its two ends are: (front, layer, drop, at the rod, at the bottom).
    fold_back, fold_front = 0.335 + vary(0.012), 0.405 + vary(0.008)
    tops = [vary(0.003) - lean * 0.004, vary(0.003), vary(0.003) + lean * 0.005]
    low = [tops[0] - lean * (0.011 + vary(0.004)), vary(0.006), lean * (0.012 + vary(0.004)), vary(0.008)]
    strands = [
        (1, 3, 0.352 + vary(0.014), tops[0], low[0], True), (-1, 3, fold_back, tops[0], low[1], False),
        (-1, 2, fold_back, tops[1], low[1], True), (1, 2, fold_front, tops[1], low[2], False),
        (1, 1, fold_front, tops[2], low[2], True), (-1, 1, 0.30 + vary(0.02), tops[2], low[3], False),
    ]
    turns = {1: math.radians(5 + vary(4)) * lean, -1: math.radians(vary(6))}
    waves = {1: (vary(0.0025), rng.uniform(0, 6)), -1: (vary(0.002), rng.uniform(0, 6))}

    def at(front, layer, drop, top, bottom, d):
        down = d / drop
        radius = ROD + (layer - 0.5) * (THICK + 0.0004)
        # Stiff cotton: the layers spread on their way down, most of all just above a fold.
        spread = (layer - 1.5) * (0.0012 * ease(d / 0.1) + 0.0045 * ease((down - 0.55) / 0.45))
        wave, phase = waves[front]
        bow = wave * (math.sin(17 * d + phase) - math.sin(phase)) * ease(d / 0.08)
        if front == 1 and layer == 3:
            spread += 0.010 * down ** 3  # the free end curls away
        turn = turns[front] * ease(d / 0.3) + (math.radians(7) * lean * ease(down) if (front, layer) == (1, 3) else 0)
        face = Vector((math.sin(turn), -math.cos(turn), 0)) * front
        sideways = top + (bottom - top) * ease(down) + 0.002 * math.sin(11 * d + phase)
        return rod + Vector((sideways, -front * (radius + spread) - bow, -d)), face

    line = []
    for k, strand in enumerate(strands):
        front, layer, drop, top, bottom, up = strand
        count = round(drop / 0.026)
        depths = [drop * i / count for i in range(count + 1)]
        if k == 0:  # rows of points exactly where the bar starts and ends
            depths = sorted({*(d for d in depths if min(abs(d - drop + b) for b in BAR) > 0.008), *(drop - b for b in BAR)})
        line += [at(*strand[:5], d) for d in (reversed(depths) if up else depths)]
        if k == len(strands) - 1:
            break
        if up:  # over the rod
            radius = ROD + (layer - 0.5) * (THICK + 0.0004)
            for i in range(1, 8):
                angle = math.pi * i / 8
                face = Vector((0, -front * math.cos(angle), math.sin(angle)))
                line.append((rod + Vector((top, 0, 0)) + face * radius, face))
        else:  # round the fold
            (a, face), (b, _) = at(*strand[:5], drop), at(*strands[k + 1][:5], drop)
            middle, across = (a + b) / 2, (a - b) / 2
            for i in range(1, 6):
                angle = math.pi * i / 6
                away = across.normalized() * math.cos(angle) + Vector((0, 0, -1.25 * math.sin(angle)))
                line.append((middle + away * across.length, away.normalized()))

    frames, distance = [], 0.0
    for i, (middle, face) in enumerate(line):
        along = (line[min(i + 1, len(line) - 1)][0] - line[max(i - 1, 0)][0]).normalized()
        if i:
            distance += (middle - line[i - 1][0]).length
            if frames[-1][1].dot(face) < 0:
                face = -face  # the same side of the belt all the way along
        frames.append((middle, face, along, distance))
    return frames


def strap(kit, name, frames, material, width, thick, one=False):
    """A flat band along `frames`. V runs in belt widths, or from 0 to 1 if `one`."""
    w, t = width / 2, thick / 2
    outline = [(-w, -t * 0.4), (-w + 0.0014, -t), (w - 0.0014, -t), (w, -t * 0.4),
               (w, t * 0.4), (w - 0.0014, t), (-w + 0.0014, t), (-w, t * 0.4)]
    rings = []
    for middle, face, along, _ in frames:
        face = (face - along * face.dot(along)).normalized()
        across = face.cross(along)
        rings.append([middle + across * x + face * y for x, y in outline])
    points, faces, unwrap = loft(rings)
    obj = kit.mesh(name, points, faces, material, unwrap=unwrap, smooth=True)

    n, start, length = len(outline), frames[0][3], frames[-1][3] - frames[0][3]
    grid = (n + 1) * len(frames)

    def uv(i):
        if i < grid:
            x, frame = outline[i % (n + 1) % n][0], frames[i // (n + 1)]
        else:
            x, frame = outline[(i - grid) % n][0], frames[0 if i < grid + n else -1]
        return x / width + 0.5, (frame[3] - start) / (length if one else WIDTH)
    set_uv(obj, uv)

    # One strip this long would leave most of the lightmap empty, so cut it into lengths.
    light = obj.data.uv_layers['Lightmap'].data
    for face in obj.data.polygons:
        v = sum(light[loop].uv.y for loop in face.loop_indices) / face.loop_total
        for loop in face.loop_indices:
            light[loop].uv.x += 0.2 * (v // 0.3)
