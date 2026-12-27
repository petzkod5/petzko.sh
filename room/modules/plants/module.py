"""A large-leafed plant on the floor and a trailing one on the shelf. frontend/src/room/parts/plants.tsx
draws the veins and lets the sun through the leaves.

A leaf's UVs aren't metres: u runs from margin to margin, v from stalk to tip within one of KINDS equal
bands, which tells the shader one leaf from the next.
"""
import math

import numpy as np

import forms

LIGHTMAP = 1024
POT = (-0.62, 1.32)
TRAILER = (1.045, 1.768, 1.58)  # on the right end of the shelf
KINDS = 16
SEEN_CLOSE = 1.38  # the trailing leaves below this height are the nearest to someone at the desk


def build(kit, scene):
    m = dict(
        leaf=kit.material('leaf', color=(0.060, 0.120, 0.034), roughness=0.42),
        under=kit.material('leaf-under', color=(0.105, 0.165, 0.060), roughness=0.6),
        stalk=kit.material('stalk', color=(0.115, 0.165, 0.055), roughness=0.55),
        vine=kit.material('vine-leaf', color=(0.085, 0.165, 0.042), roughness=0.5),
        pot=kit.material('pot', texture='plaster', color=(0.74, 0.69, 0.61), roughness=0.9, normal=0.35, tile=0.9),
        pebble=kit.material('pebble', color=(0.66, 0.61, 0.54), roughness=0.6),
        soil=kit.material('soil', color=(0.035, 0.024, 0.017), roughness=1),
    )
    for name in ('leaf', 'under', 'vine'):
        thin(m[name])
    m['vine'].use_backface_culling = False  # these are single sheets, seen from both sides

    leaves = Leaves(kit, m)
    big_plant(leaves)
    trailing_plant(leaves)


def thin(material, through=0.35):
    """Let part of the light that lands on one side come out on the other."""
    nodes, links = material.node_tree.nodes, material.node_tree.links
    surface = nodes['Principled BSDF']
    output = next(node for node in nodes if node.type == 'OUTPUT_MATERIAL')
    translucent, mix = nodes.new('ShaderNodeBsdfTranslucent'), nodes.new('ShaderNodeMixShader')
    translucent.inputs['Color'].default_value = surface.inputs['Base Color'].default_value[:]
    mix.inputs[0].default_value = through
    links.new(surface.outputs[0], mix.inputs[1])  # still in use, or its colour wouldn't be exported
    links.new(translucent.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], output.inputs['Surface'])


class Leaves:
    def __init__(self, kit, materials):
        self.kit, self.materials, self.count = kit, materials, 0

    def add(self, name, form, material, leaf=None, **options):
        """Place a shape. A leaf comes with its (u, v), both 0 to 1, for every vertex."""
        obj = forms.place(self.kit, name, form, self.materials[material], **options)
        if leaf is not None:
            u, v = np.broadcast_arrays(*leaf)
            uv = np.stack([u, (self.count % KINDS + 0.02 + 0.96 * v) / KINDS], -1).astype(np.float32)
            corners = np.empty(len(obj.data.loops), np.int32)
            obj.data.loops.foreach_get('vertex_index', corners)
            obj.data.uv_layers['UVMap'].data.foreach_set('uv', uv.reshape(-1, 2)[corners].ravel())
        elif material != 'pot':  # no image, so nothing worth storing
            obj.data.uv_layers['UVMap'].data.foreach_set('uv', np.zeros(2 * len(obj.data.loops), np.float32))
        return obj


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


# ---- the big plant -----------------------------------------------------------------------------

# Half the width of a leaf along its length, as a share of the widest.
BLADE = [(0, 0.03), (0.03, 0.20), (0.08, 0.46), (0.16, 0.74), (0.27, 0.94), (0.40, 1.0), (0.54, 0.96), (0.68, 0.82), (0.80, 0.60),
         (0.90, 0.35), (0.96, 0.17), (1.0, 0.02)]

# Which way it grows (degrees, 0 is the window, 90 the desk wall), lean at the pot, stalk length,
# how much the stalk bends, blade length, half width, how much the blade droops, roll.
STALKS = [
    (238, 7, 0.36, 15, 0.450, 0.090, 60, 10),
    (142, 5, 0.33, 10, 0.470, 0.094, 40, -14),
    (62, 6, 0.36, 14, 0.440, 0.088, 57, 12),
    (326, 14, 0.27, 28, 0.420, 0.085, 74, -14),
    (188, 17, 0.25, 32, 0.440, 0.088, 66, 16),
    (292, 20, 0.23, 32, 0.360, 0.074, 66, 6),
    (98, 13, 0.27, 24, 0.400, 0.080, 58, -10),
    (14, 15, 0.21, 25, 0.330, 0.070, 62, 14),
    (215, 4, 0.35, 6, 0.340, 0.024, 9, 30),
]


def big_plant(leaves):
    x, y = POT
    # The pot: upright flutes, a plain rim, a shadow gap at the foot.
    sides, flutes = 240, 48
    t = np.arange(sides) * 2 * math.pi / sides
    ridge = 0.5 + 0.5 * np.cos(flutes * t)
    ridge = 1 - (1 - ridge) ** 1.6
    rings = []
    for r, z, deep in ((0.100, 0.0005, 0), (0.104, 0.001, 0), (0.106, 0.006, 0), (0.1125, 0.009, 0.2), (0.1155, 0.014, 0.8), (0.1165, 0.022, 1),
                       (0.1255, 0.130, 1), (0.1335, 0.224, 1), (0.1345, 0.231, 0.8), (0.1352, 0.235, 0), (0.1365, 0.238, 0),
                       (0.1367, 0.250, 0), (0.1355, 0.2535, 0), (0.1325, 0.2545, 0), (0.1295, 0.2530, 0), (0.1285, 0.248, 0), (0.1275, 0.205, 0)):
        q = r - 0.0042 * deep * (1 - ridge)
        rings.append(np.stack([x + q * np.cos(t), y + q * np.sin(t), np.full(sides, z)], 1))
    leaves.add('pot', forms.grid(rings, around=True), 'pot', tile=0.9, sharp=50, density=1.2)
    leaves.add('soil', forms.turn([(0.1275, 0.212), (0.09, 0.219), (0.0, 0.222)], 24, centre=POT), 'soil', density=0.5)

    rng = np.random.default_rng(7)
    placed = []
    for i in range(3000):
        size = 0.024 - 0.014 * (i / 3000) ** 0.5 + rng.uniform(0, 0.003)  # the big ones first, small ones in between
        r, a = 0.118 * math.sqrt(rng.random()), rng.uniform(0, 2 * math.pi)
        if r < 0.030 or r + size > 0.1285:
            continue
        p = (r * math.cos(a), r * math.sin(a))
        if all(math.dist(p, q[:2]) > 0.80 * (size + q[2]) for q in placed):
            placed.append((*p, size))
    for i, (px, py, size) in enumerate(placed):
        sides, turn_, flat, long = 11, rng.uniform(0, math.pi), rng.uniform(0.42, 0.62), rng.uniform(1.0, 1.28)
        lump = 1 + 0.07 * np.cos(2 * np.arange(sides) * 2 * math.pi / sides + rng.uniform(0, 6)) + 0.05 * np.cos(3 * np.arange(sides) * 2 * math.pi / sides)
        rows = []
        for up in (0.0, 0.42, 0.76, 0.95, 1.0):
            r = size * math.sqrt(max(1 - up * up, 0.0004)) * lump
            a = np.arange(sides) * 2 * math.pi / sides
            u, v = r * long * np.cos(a), r * np.sin(a)
            rows.append(np.stack([x + px + u * math.cos(turn_) - v * math.sin(turn_), y + py + u * math.sin(turn_) + v * math.cos(turn_),
                                  np.full(sides, 0.219 + size * 0.30 + size * flat * up)], 1))
        leaves.add(f'pebble-{i}', forms.grid(rows, around=True), 'pebble', sharp=80)

    for i, spec in enumerate(STALKS):
        big_leaf(leaves, i, spec, rng)


def big_leaf(leaves, i, spec, rng):
    heading, lean, stalk, bend, length, half, droop, roll = spec
    heading, lean, bend, droop, roll = (math.radians(v) for v in (heading, lean, bend, droop, roll))
    out = np.array([math.cos(heading), math.sin(heading), 0])
    side = np.array([-out[1], out[0], 0])
    # Follow the stalk, then the midrib, leaning further out all the way under their weight.
    steps_stalk, steps_blade = 12, 22
    s = np.concatenate([np.linspace(0, stalk, steps_stalk + 1)[:-1], stalk + np.linspace(0, length, steps_blade + 1)])
    k, b = np.clip(s / stalk, 0, 1), np.clip((s - stalk) / length, 0, 1)
    angle = lean + bend * k ** 2 + droop * (0.35 * np.sin(b * math.pi / 2) + 0.65 * b ** 1.5)
    sway = 0.10 * math.sin(3.1 * i) * (s / s[-1]) ** 2
    ahead = np.cos(angle)[:, None] * np.array([0, 0, 1.0]) + np.sin(angle)[:, None] * (np.cos(sway)[:, None] * out + np.sin(sway)[:, None] * side)
    foot = np.array([POT[0], POT[1], 0.216]) + 0.017 * out * (1 + 0.5 * (i % 3)) + 0.008 * side * ((i % 2) * 2 - 1)
    path = foot + np.vstack([[0, 0, 0], np.cumsum(0.5 * (ahead[1:] + ahead[:-1]) * np.diff(s)[:, None], 0)])

    top = unit(np.cross(ahead, np.broadcast_to(side, ahead.shape)))  # the side of the leaf that faces up
    top *= np.sign(top[:, 2:3] + 1e-6 - 0 * top[:, :1])
    across = np.cross(ahead, top)
    turned = roll * np.clip(b * 3, 0, 1)
    top, across = (np.cos(turned)[:, None] * top + np.sin(turned)[:, None] * across,
                   np.cos(turned)[:, None] * across - np.sin(turned)[:, None] * top)

    # The stalk is grooved along the top, and goes on as the midrib under the blade.
    thick = np.interp(s, [0, 0.4 * stalk, stalk, stalk + 0.3 * length, stalk + length], [0.0092, 0.0066, 0.0048, 0.0030, 0.0009])
    a = np.arange(8) * 2 * math.pi / 8
    groove = 1 - 0.32 * np.exp(-((a - math.pi / 2) / 0.5) ** 2)
    rings = path[:, None] + thick[:, None, None] * ((groove * np.cos(a))[None, :, None] * across[:, None]
                                                    + (groove * np.sin(a) - 0.55 * np.clip(b * 12, 0, 1)[:, None])[..., None] * top[:, None])
    leaves.add(f'stalk-{i}', forms.grid(rings, around=True), 'stalk', sharp=80, density=0.8)

    t = np.linspace(0, 1, steps_blade + 1)
    rows = slice(steps_stalk, None)
    width = half * forms.spline([(p, w, 0) for p, w in BLADE], 240)[:, :2]
    width = np.interp(t, width[:, 0] / half, width[:, 1])
    u = np.array([-1, -0.93, -0.78, -0.58, -0.36, -0.16, -0.045, 0, 0.045, 0.16, 0.36, 0.58, 0.78, 0.93, 1])
    phase = rng.uniform(0, 6, 4)
    arc = t[:, None] * length
    size = np.abs(u)[None]
    # Raised beside the midrib, then curling down to the margins, with slow waves along the edge.
    lift = 0.34 * size - 0.36 * size ** 2.2
    lift = lift * width[:, None] - 0.0022 * np.exp(-(u[None] / 0.05) ** 2) * np.minimum(1, width[:, None] / 0.02)
    waves = np.where(u < 0, np.sin(26 * arc + phase[0]) + 0.6 * np.sin(47 * arc + phase[1]), np.sin(23 * arc + phase[2]) + 0.6 * np.sin(51 * arc + phase[3]))
    lift = lift + 0.0036 * waves * size ** 2.5 * np.minimum(1, width[:, None] / 0.03)
    blade = path[rows][:, None] + (u[None] * width[:, None])[..., None] * across[rows][:, None] + lift[..., None] * top[rows][:, None]
    leaves.count += 1
    leaf = 0.5 + 0.5 * u[None], t[:, None]
    flat = np.dstack([u[None] * width[:, None], arc * np.ones_like(u)[None]])
    # Two skins a millimetre apart, meeting at the margin.
    gap = 0.0009 * (1 - size ** 6)[..., None] * top[rows][:, None]
    upper = forms.grid(blade + gap / 2, uv=flat)
    facing = np.cross(upper.vertices[upper.faces[200][1]] - upper.vertices[upper.faces[200][0]],
                      upper.vertices[upper.faces[200][2]] - upper.vertices[upper.faces[200][0]]) @ top[rows][14]
    leaves.add(f'blade-{i}', forms.grid(blade + gap / 2, uv=flat, flip=facing < 0), 'leaf', leaf, sharp=180)
    leaves.add(f'blade-under-{i}', forms.grid(blade - gap / 2, uv=flat, flip=facing > 0), 'under', leaf, sharp=180, density=0.7)


# ---- the trailing plant ------------------------------------------------------------------------

def trailing_plant(leaves):
    x, y, z = TRAILER
    pot = [(0.0, 0.0005), (0.036, 0.0005), (0.0385, 0.002), (0.0440, 0.030), (0.0485, 0.066), (0.0495, 0.078), (0.0490, 0.0800),
           (0.0465, 0.0802), (0.0450, 0.0780), (0.0440, 0.0680)]
    leaves.add('small-pot', forms.turn([(r, z + h) for r, h in pot], 40, centre=(x, y)), 'pot', tile=0.9, sharp=50)
    leaves.add('small-soil', forms.turn([(0.0442, z + 0.070), (0.0, z + 0.073)], 16, centre=(x, y)), 'soil')

    rng = np.random.default_rng(5)
    front, end = 1.648 - 0.012, 1.15 + 0.012  # just clear of the shelf's edges
    count = 22
    for i in range(count):
        # Most fall over the shelf's end and the corner, a few over the front, some stay short.
        over_end = i % 3 != 0
        hang = rng.uniform(0.10, 0.26) if i % 4 == 1 else rng.uniform(0.28, 0.62)
        root = np.array([x + rng.uniform(-0.026, 0.026), y + rng.uniform(-0.026, 0.026), z + 0.070])
        if over_end:
            edge = np.array([end + rng.uniform(0, 0.022), rng.uniform(front + 0.005, y + 0.030), z + 0.004])
        else:
            edge = np.array([rng.uniform(x - 0.040, end - 0.02), front - rng.uniform(0, 0.020), z + 0.004])
        away = unit(edge - root) * np.array([1, 1, 0])
        rim = np.array([x, y, z + 0.086]) + unit((edge - np.array([x, y, z])) * np.array([1, 1, 0])) * 0.046
        low = edge + away * 0.006 + np.array([0, 0, -hang])
        curl = rng.uniform(-0.020, 0.020, 2)
        line = forms.spline([(*root, 0), (*(0.5 * (root + rim) + np.array([0, 0, 0.024])), 0), (*(rim + np.array([0, 0, 0.006])), 0),
                             (*(0.45 * rim + 0.55 * edge + np.array([0, 0, 0.012])), 0), (*edge, 0), (*(edge + away * 0.008 + np.array([0, 0, -0.03])), 0),
                             (*(0.5 * (edge + low) + np.array([curl[0], curl[1] * 0.6, 0])), 0),
                             (*(low + np.array([curl[1], -abs(curl[0]) * 0.5, 0])), 0)], 34)[:, :3]
        vine(leaves, f'vine-{i}', line, rng)
    # A tuft over the pot.
    for i in range(16):
        heading, reach = rng.uniform(0, 2 * math.pi), rng.uniform(0.025, 0.070)
        root = np.array([x, y, z + 0.070]) + rng.uniform(-0.02, 0.02, 3) * np.array([1, 1, 0])
        tip = root + np.array([math.cos(heading) * reach, math.sin(heading) * reach * 0.8, rng.uniform(0.020, 0.048)])
        vine(leaves, f'tuft-{i}', forms.spline([(*root, 0), (*(0.5 * (root + tip) + np.array([0, 0, 0.014])), 0), (*tip, 0)], 8)[:, :3], rng)


def vine(leaves, name, line, rng):
    arc = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
    leaves.add(name, forms.sweep(line[::3] if len(line) > 12 else line[::2], forms.oval(0.0019, 0.0019, 3), up=(0.3, 0.9, 0.1), caps=False),
               'stalk', density=0.6)
    at, turn_ = 0.012, rng.uniform(0, 6)
    while at < arc[-1] + 0.004:
        point = np.array([np.interp(at, arc, line[:, k]) for k in range(3)])
        near = int(np.clip(np.searchsorted(arc, at), 1, len(line) - 1))
        along = unit(line[near] - line[near - 1])
        turn_ += 2.4 + rng.uniform(-0.5, 0.5)
        small_leaf(leaves, f'{name}-{at:.3f}', point, along, turn_, rng.uniform(0.022, 0.034) * (1 - 0.35 * at / arc[-1]), rng)
        at += rng.uniform(0.016, 0.025)


def small_leaf(leaves, name, point, along, turn_, size, rng):
    """A pointed oval, folded along the middle, hanging from a short stem."""
    x = unit(np.cross(along, [0.31, 0.95, 0.12]))
    y = np.cross(along, x)
    out = math.cos(turn_) * x + math.sin(turn_) * y
    # Leaves reach outwards, then hang; none grow into the shelf or the wall.
    ahead = unit(out * 0.75 + along * 0.35 + np.array([0, -0.10, -0.42]))
    across = unit(np.cross(ahead, [0, 0, 1.0]) + 1e-3 * x)
    top = np.cross(across, ahead)
    tilt = rng.uniform(-0.5, 0.5)
    across, top = math.cos(tilt) * across + math.sin(tilt) * top, math.cos(tilt) * top - math.sin(tilt) * across
    if point[2] < SEEN_CLOSE:
        t = np.array([0, 0.035, 0.09, 0.18, 0.30, 0.44, 0.59, 0.74, 0.88, 1.0])
        half = size * np.array([0, 0.17, 0.28, 0.375, 0.41, 0.39, 0.315, 0.21, 0.095, 0])
        heart = 0.10 * np.exp(-(t[1:-1] / 0.10) ** 2)
    else:
        t = np.array([0, 0.09, 0.29, 0.55, 0.80, 1.0])
        half = size * np.array([0, 0.26, 0.41, 0.35, 0.17, 0])
        heart = np.array([0.09, 0, 0, 0])
    u = np.array([-1, 0, 1.0])
    droop = -size * 0.30 * t ** 2
    lift = np.abs(u)[None] * half[:, None] * rng.uniform(0.15, 0.5) + droop[:, None]
    start = point + ahead * size * 0.28
    points = start + (t * size)[:, None, None] * ahead + (u[None] * half[:, None])[..., None] * across + lift[..., None] * top
    points[1:-1, ::2] -= heart[:, None, None] * size * ahead  # heart-shaped where the stem is
    leaves.count += 1
    flat = np.dstack([u[None] * half[:, None], (t * size)[:, None] * np.ones(3)[None]])
    form = forms.grid(points, uv=flat)
    a, b, c = (form.vertices[form.faces[2][k]] for k in range(3))
    form = forms.grid(points, uv=flat, flip=np.cross(b - a, c - a) @ top < 0)
    # The first and last row are one point each.
    last = 3 * (len(t) - 1)
    same = np.concatenate([[0, 0, 0], np.arange(1, last - 2), [last - 2] * 3])
    faces, uvs = [], []
    for face, corners in zip(form.faces, form.uvs):
        kept = {int(same[v]): uv for v, uv in zip(face, corners)}
        faces.append(tuple(kept))
        uvs.append(list(kept.values()))
    ends = np.r_[1, 3:last, last + 1]
    across_, along_ = np.broadcast_arrays(0.5 + 0.5 * u[None], t[:, None])
    leaves.add(name, forms.Form(form.vertices[ends], faces, uvs), 'vine', (across_.ravel()[ends], along_.ravel()[ends]), sharp=180, density=1.4)
