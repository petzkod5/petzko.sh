"""An office chair with a mesh back. It moves, so it is lit live; frontend/src/room/parts/chair.tsx draws the mesh.

Modelled facing +Y, the desk, with the origin on the rug under the gas lift. Pivots: `chair` rolls and
turns the whole chair, `chair-seat` turns everything above the lift.
"""
import math

import numpy as np

import forms

LIGHTMAP = 64  # nothing here is baked
STANDS = (1.0, 0.52)
RUG = 0.004  # the top of the rug, which it stands on
TURNED = math.radians(97)
SEAT_TURNED = math.radians(-12)  # relative to the base

LEG = 0.315  # from the lift to a castor's stem
TILT = 0.052  # half the width of the frame's face
X = np.array([1.0, 0, 0])


def build(kit, scene):
    m = dict(
        white=kit.material('chair-white', color=(0.82, 0.80, 0.77), roughness=0.40),
        black=kit.material('chair-black', color=(0.030, 0.029, 0.029), roughness=0.48),
        soft=kit.material('chair-pad', color=(0.028, 0.027, 0.027), roughness=0.72),
        fabric=kit.material('chair-fabric', texture='upholstery', color=(0.90, 0.96, 1), roughness=1, normal=0.6),
        chrome=kit.material('chair-chrome', color=(0.62, 0.61, 0.60), roughness=0.22, metalness=1),
        net=kit.material('chair-net', color=(0.03, 0.03, 0.032), roughness=0.6),
        shade=kit.material('chair-shade', color=(0, 0, 0), roughness=1),
    )

    def add(name, form, material, **options):
        obj = forms.place(kit, name, form, m[material], tile=0.32 if material == 'fabric' else 1, baked=False, **options)
        if material not in ('fabric', 'net'):  # no image, so nothing worth storing
            obj.data.uv_layers['UVMap'].data.foreach_set('uv', np.zeros(2 * len(obj.data.loops), np.float32))
        return obj

    base = star(add) + lift(add)
    seat = cushion(add) + mechanism(add) + arms(add)
    frame, nets = back(add)
    head, head_net = headrest(add)
    seat += frame + head
    nets += head_net
    # A disc on the floor to hold the chair's shadow, finest around the castors.
    t = np.arange(90) * 2 * math.pi / 90
    t = t - 0.62 / 5 * np.sin(5 * (t - math.pi / 2))
    shade = add('shade', forms.grid([np.stack([r * np.cos(t), r * np.sin(t), np.full(90, 0.0006)], 1) for r in (
        0, 0.05, 0.1, 0.15, 0.2, 0.24, 0.265, 0.28, 0.291, 0.301, 0.311, 0.321, 0.331, 0.342, 0.356, 0.375, 0.41, 0.47, 0.56)],
        around=True), 'shade')
    base, seat, nets, shade = (forms.join(kit, *parts) for parts in (
        ('chair-base-mesh', base), ('chair-seat-mesh', seat), ('chair-net-mesh', nets), ('chair-shade-mesh', [shade])))
    if shade.data.polygons[0].normal.z < 0:
        shade.data.flip_normals()
    forms.occlude([base, seat, nets, shade], [base, seat], 0.5)

    chair = forms.pivot(kit, 'chair', at=(*STANDS, RUG), turn=TURNED)
    base.parent = forms.pivot(kit, 'chair-base', chair)
    shade.parent = chair
    seat.parent = nets.parent = forms.pivot(kit, 'chair-seat', chair, turn=SEAT_TURNED)


# ---- below the seat ----------------------------------------------------------------------------

def star(add):
    parts = []
    hub = [(0.026, 0.070), (0.034, 0.068), (0.039, 0.074), (0.042, 0.090), (0.041, 0.112), (0.036, 0.124), (0.030, 0.127),
           (0.0262, 0.127)]
    parts.append(add('hub', forms.turn(hub, 40), 'white'))
    for i in range(5):
        a = math.radians(90 + 72 * i)
        out, side = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
        # distance from the lift, height of the spine, width, depth
        line = forms.spline([(0.030, 0, 0.100, 0.060, 0.046), (0.10, 0, 0.101, 0.050, 0.041), (0.20, 0, 0.094, 0.041, 0.032),
                             (0.29, 0, 0.083, 0.036, 0.024), (LEG + 0.014, 0, 0.0785, 0.033, 0.019)], 12)
        path = line[:, :1] * out + line[:, 2:3] * np.array([0, 0, 1])
        parts.append(add(f'leg-{i}', forms.sweep(path, [leg(w, d) for w, d in line[:, 3:]], dome=0.011), 'white'))
        parts += castor(add, i, out * LEG, a + (0.5, 2.2, -0.9, 1.5, 3.6)[i])
    return parts


def leg(width, depth):
    """Arched on top, hollowed underneath, the way these are moulded."""
    half = [(0.5, -0.32), (0.495, -0.1), (0.46, 0.14), (0.38, 0.33), (0.24, 0.45), (0.08, 0.5)]
    top = [(x * width, y * depth) for x, y in half] + [(-x * width, y * depth) for x, y in half[::-1]]
    return top + [(-0.46 * width, -0.48 * depth), (-0.40 * width, -0.5 * depth), (-0.36 * width, -0.3 * depth),
                  (0.36 * width, -0.3 * depth), (0.40 * width, -0.5 * depth), (0.46 * width, -0.48 * depth)]


def castor(add, i, at, heading):
    """Twin wheels under a hood, trailing behind their stem."""
    parts, r = [], 0.029
    back = np.array([math.cos(heading), math.sin(heading), 0])
    axle = np.array([back[1], -back[0], 0])
    hub = at + back * 0.017 + np.array([0, 0, r])

    def round_axle(profile, sides):
        """Turn (radius, distance along the axle) pairs around the axle."""
        t = np.arange(sides) * 2 * math.pi / sides
        spokes = np.cos(t)[:, None] * back + np.sin(t)[:, None] * np.array([0, 0, 1.0])
        return forms.grid([hub + d * axle + q * spokes for q, d in profile], around=True, caps=True)

    for side in (-1, 1):
        wheel = [(r - 0.004, 0.0045), (r, 0.0075), (r, 0.017), (r - 0.0018, 0.0208), (r - 0.0055, 0.0225), (r - 0.009, 0.0225),
                 (r - 0.0105, 0.0205), (0.008, 0.0195)]
        parts.append(add(f'wheel-{i}-{side}', round_axle([(q, side * d) for q, d in wheel], 22), 'black'))
    # The hood covers the upper back of the wheels.
    arcs = []
    for t in np.linspace(math.radians(-14), math.radians(150), 19):
        ring = []
        for d, q in ((-0.0245, r - 0.006), (-0.0245, r + 0.003), (-0.021, r + 0.0062), (0.021, r + 0.0062), (0.0245, r + 0.003),
                     (0.0245, r - 0.006), (0.022, r - 0.006), (0.020, r + 0.003), (-0.020, r + 0.003), (-0.022, r - 0.006)):
            ring.append(hub + d * axle + q * (math.cos(t) * back + math.sin(t) * np.array([0, 0, 1])))
        arcs.append(ring)
    parts.append(add(f'hood-{i}', forms.grid(arcs, around=True, caps=True), 'black'))
    parts.append(add(f'stem-{i}', forms.turn([(0.0065, 0.030), (0.0065, 0.062), (0.011, 0.064), (0.011, 0.074)], 14,
                                             centre=at[:2], caps=True), 'black'))
    parts.append(add(f'core-{i}', round_axle([(0.011, -0.005), (0.011, 0.005)], 10), 'black'))
    return parts


def lift(add):
    sleeve = [(0.017, 0.040), (0.0235, 0.041), (0.025, 0.044), (0.025, 0.262), (0.0235, 0.266), (0.0155, 0.267)]
    foot = [(0.004, 0.034), (0.010, 0.034), (0.011, 0.036), (0.011, 0.041), (0.017, 0.041)]
    return [add('sleeve', forms.turn(sleeve, 32), 'black'), add('sleeve-foot', forms.turn(foot, 16, caps=True), 'black')]


def mechanism(add):
    parts = [add('piston', forms.turn([(0.014, 0.200), (0.014, 0.398)], 24), 'chrome'),
             add('collar', forms.turn([(0.0145, 0.352), (0.024, 0.354), (0.027, 0.358), (0.034, 0.400)], 28), 'black')]
    # The tilting body: a die-cast box, wide at the back.
    body = forms.spline([(0, 0.115, 0.418, 0.080, 0.022), (0, 0.06, 0.412, 0.120, 0.036), (0, -0.03, 0.408, 0.146, 0.050),
                         (0, -0.10, 0.408, 0.138, 0.050), (0, -0.135, 0.412, 0.118, 0.040)], 14)
    parts.append(add('body', forms.sweep(body, [forms.oval(w, h, 24, 4.5) for w, h in body[:, 3:]], dome=0.012), 'black'))
    for i, y in enumerate((-0.078, 0.052)):
        parts.append(add(f'plate-{i}', forms.sweep([(-0.150, y, 0.440), (0.150, y, 0.440)], forms.slab(0.052, 0.009, 0.0035),
                                                   dome=0.003), 'black'))
    # Tension knob under the front, with grip ridges.
    t = np.arange(48) * 2 * math.pi / 48
    ridges = 1 + 0.045 * np.sign(np.cos(12 * t))
    knob = []
    for y, r, ridged in ((0.112, 0.008, 0), (0.118, 0.008, 0), (0.118, 0.019, 0), (0.121, 0.0215, 1), (0.150, 0.0225, 1),
                         (0.154, 0.020, 0), (0.1545, 0.010, 0)):
        q = r * (ridges if ridged else 1) * np.ones(48)
        knob.append(np.stack([q * np.cos(t), np.full(48, y), 0.408 + q * np.sin(t)], 1))
    parts.append(add('knob', forms.grid(knob, around=True, caps=True), 'black'))
    # Two levers on the right: height in front, tilt behind.
    for name, y, reach, droop in (('height', 0.035, 0.255, 0.012), ('tilt', -0.06, 0.225, 0.006)):
        rod = forms.spline([(0.05, y, 0.415), (0.13, y + 0.004, 0.414), (reach - 0.05, y + 0.012, 0.411 - droop * 0.5),
                            (reach - 0.03, y + 0.013, 0.410 - droop * 0.7)], 10)
        parts.append(add(f'{name}-rod', forms.sweep(rod, forms.oval(0.0075, 0.0075, 10)), 'chrome'))
        grip = forms.spline([(reach - 0.055, y + 0.012, 0.411 - droop * 0.5, 0.012, 0.011),
                             (reach - 0.03, y + 0.013, 0.410 - droop * 0.7, 0.024, 0.010),
                             (reach, y + 0.014, 0.408 - droop, 0.028, 0.006)], 8)
        parts.append(add(f'{name}-grip', forms.sweep(grip, [forms.oval(w, h, 16, 2.6) for w, h in grip[:, 3:]], dome=0.0028),
                         'black'))
    return parts


# ---- seat --------------------------------------------------------------------------------------

SIDES = 88


def seat_outline(inset=0.0):
    """The seat from above: full at the front, a little narrower behind."""
    t = np.arange(SIDES) * 2 * math.pi / SIDES
    c, s = np.cos(t), np.sin(t)
    p = 2 / 4.6
    x, y = np.sign(c) * np.abs(c) ** p, np.sign(s) * np.abs(s) ** p
    half = 0.252 - 0.026 * np.clip(-y, 0, 1) ** 1.5 - 0.006 * np.clip(y, 0, 1) ** 2 - inset
    return np.stack([x * half, 0.018 + y * (0.240 - inset)], 1)


def dish(x, y):
    """The cushion's top: hollowed for sitting, raised at the sides, falling away at the front."""
    along, across = (y - 0.018) / 0.24, x / 0.25
    fall = np.clip((along - 0.30) / 0.70, 0, 1)
    return (0.006 * np.abs(across) ** 2.5 - 0.007 * np.exp(-((along + 0.25) / 0.45) ** 2) * (1 - across ** 2)
            - 0.030 * fall ** 2.2 + 0.006 * np.clip(-along - 0.55, 0, 1))


def cushion(add):
    parts, low, high = [], 0.455, 0.5085
    seam = 0.0125  # how far below the crown the top panel is sewn to the side

    def ring(inset, z, follow):
        flat = seat_outline(inset)
        lift = dish(flat[:, 0], flat[:, 1])
        # the front edge curls down as a whole, the underside stays flat
        return np.column_stack([flat, z + follow * lift])

    side = [ring(0.020, low - 0.002, 0), ring(0.008, low, 0.05), ring(0.002, low + 0.007, 0.2), ring(-0.0015, low + 0.02, 0.5),
            ring(-0.0005, high - seam - 0.008, 0.85), ring(0.0025, high - seam - 0.001, 1), ring(0.0042, high - seam, 1)]
    parts.append(add('side', forms.grid(side, around=True), 'fabric'))
    parts.append(add('piping', forms.sweep(ring(0.0022, high - seam + 0.0008, 1), forms.oval(0.0052, 0.0052, 8), closed=True),
                     'fabric'))
    crown = [ring(0.0042, high - seam + 0.001, 1), ring(0.0032, high - seam + 0.004, 1), ring(0.006, high - 0.0045, 1),
             ring(0.0125, high - 0.001, 1), ring(0.022, high + 0.001, 1), ring(0.040, high + 0.002, 1)]
    crown = np.array(crown)
    parts.append(add('crown', forms.grid(crown, around=True, uv=flat_uv(crown)), 'fabric', sharp=60))
    # Inside the last ring, a plain square grid: rings that shrink to a point would show as a star.
    middle = forms.fill(crown[-1], SIDES // 8 * 7)
    middle[1:-1, 1:-1, 2] = (high + 0.002 + dish(middle[..., 0], middle[..., 1]))[1:-1, 1:-1]
    parts.append(add('crown-middle', forms.grid(middle, uv=middle[..., :2]), 'fabric'))
    pan = [ring(0.060, low - 0.024, 0), ring(0.045, low - 0.023, 0), ring(0.024, low - 0.013, 0), ring(0.013, low - 0.004, 0),
           ring(0.012, low + 0.002, 0)]
    parts.append(add('pan', forms.grid(pan, around=True, caps=True), 'black'))
    return parts


def flat_uv(rings):
    """Lay cloth straight across a cushion, whichever way its mesh runs."""
    return np.concatenate([rings, rings[:, :1]], 1)[..., :2]


def arms(add):
    parts = []
    for side in (-1, 1):
        name = 'right' if side > 0 else 'left'
        flip = np.array([side, 1, 1])
        bracket = forms.spline([(0.115, -0.005, 0.430, 0.062, 0.016), (0.20, -0.005, 0.427, 0.062, 0.017),
                                (0.262, -0.005, 0.434, 0.060, 0.020), (0.288, -0.005, 0.465, 0.058, 0.024),
                                (0.292, -0.005, 0.51, 0.057, 0.026), (0.292, -0.005, 0.545, 0.056, 0.027)], 18)
        parts.append(add(f'bracket-{name}', forms.sweep(bracket[:, :3] * flip, [forms.oval(d, w, 16, 4) for w, d in bracket[:, 3:]],
                                                        up=(0, 1, 0), dome=0.003), 'white'))
        post = [(0.292, -0.005, 0.535), (0.292, -0.005, 0.60), (0.292, -0.005, 0.668)]
        parts.append(add(f'post-{name}', forms.sweep(np.array(post) * flip, forms.oval(0.0195, 0.047, 20, 4), up=(0, 1, 0)), 'black'))
        parts.append(add(f'button-{name}', forms.sweep(np.array([(0.300, -0.005, 0.523), (0.3075, -0.005, 0.523)]) * flip,
                                                       forms.oval(0.022, 0.013, 16, 3), dome=0.002), 'black'))
        # A plate, then the pad: soft, longer than wide, slightly hollow.
        parts.append(add(f'rest-{name}', forms.sweep(np.array([(0.29, -0.075, 0.669), (0.29, 0.085, 0.669)]) * flip,
                                                     forms.oval(0.062, 0.012, 20, 4), dome=0.005), 'black'))
        rows = []
        t = np.arange(36) * 2 * math.pi / 36
        c, s = np.cos(t), np.sin(t)
        for size, z in ((0.70, 0.674), (0.92, 0.6750), (0.99, 0.680), (1.0, 0.688), (0.965, 0.6980), (0.90, 0.702),
                        (0.78, 0.7030), (0.45, 0.7016), (0.05, 0.7010)):
            x = np.sign(c) * np.abs(c) ** (2 / 3) * (0.0475 - 0.0475 * (1 - size))
            y = np.sign(s) * np.abs(s) ** (2 / 3.4) * (0.132 - 0.0475 * (1 - size) * (1 if size > 0.6 else 2.4))
            curl = -0.007 * np.clip((np.abs(y) - 0.07) / 0.06, 0, 1) ** 2
            rows.append(np.stack([(0.290 + x * (1 + 0.10 * y / 0.13)) * side, 0.008 + y, z + curl], 1))
        parts.append(add(f'pad-{name}', forms.grid(rows, around=True, caps=True), 'soft', sharp=60))
    return parts


# ---- back --------------------------------------------------------------------------------------

# The middle of the back from the side: y, z.
SPINE = forms.spline([(-0.226, 0.540, 0), (-0.203, 0.640, 0), (-0.200, 0.735, 0), (-0.222, 0.850, 0), (-0.258, 0.960, 0),
                      (-0.292, 1.050, 0), (-0.310, 1.100, 0)], 80)[:, :2]
LENGTH = float(np.linalg.norm(np.diff(SPINE, axis=0), axis=1).sum())


def on_back(x, s, out=0.0):
    """The point `x` across and `s` up the back, `out` behind it. The sides wrap forward around the sitter."""
    x, s = np.broadcast_arrays(np.asarray(x, float), np.asarray(s, float))
    at = np.linspace(0, LENGTH, len(SPINE))
    y, z = np.interp(s, at, SPINE[:, 0]), np.interp(s, at, SPINE[:, 1])
    slope = np.gradient(SPINE, at, axis=0)
    dy, dz = np.interp(s, at, slope[:, 0]), np.interp(s, at, slope[:, 1])
    wrap = 0.9 + 0.35 * np.sin(np.clip(s / LENGTH, 0, 1) * math.pi)
    forward = wrap * x ** 2 - out
    normal = np.stack([-2 * wrap * x, dz, -dy], -1)
    normal = normal / np.linalg.norm(normal, axis=-1, keepdims=True)
    return np.stack([x, y + forward * dz, z - forward * dy], -1), normal


def outline(count):
    """The frame's middle line: narrow at the hips, broad at the shoulders. Pairs across and up."""
    right = [(0.0, 0.018), (0.075, 0.018), (0.128, 0.030), (0.160, 0.070), (0.176, 0.140), (0.197, 0.235), (0.215, 0.335),
             (0.222, 0.425), (0.212, 0.500), (0.178, 0.548), (0.110, 0.567), (0.0, 0.572)]
    points = right + [(-x, y) for x, y in right[-2:0:-1]]
    return forms.spline([(*p, 0) for p in points], count, closed=True)[:, :2]


def back(add):
    parts = []
    line = outline(96)
    points, normal = on_back(line[:, 0], line[:, 1])
    # The frame: deep where it carries the load, slimmer over the shoulders.
    share = line[:, 1] / 0.572
    width = 0.038 - 0.015 * np.clip((share - 0.2) / 0.65, 0, 1)
    depth = 0.026 - 0.008 * np.clip((share - 0.35) / 0.5, 0, 1)
    parts.append(add('frame', forms.sweep(points - normal * 0.006, [forms.oval(w, d, 14, 3.0) for w, d in zip(width, depth)],
                                          up=normal, closed=True), 'white'))
    # A dark bead holds the mesh against the frame's inner edge.
    ahead = np.roll(points, -1, 0) - np.roll(points, 1, 0)
    ahead /= np.linalg.norm(ahead, axis=1, keepdims=True)
    inwards = np.cross(normal, ahead)
    inner = points - inwards * (width[:, None] / 2 - 0.0005) + normal * 0.002
    parts.append(add('bead', forms.sweep(inner, forms.oval(0.0085, 0.011, 8, 2.6), up=normal, closed=True), 'black'))

    # The mesh, stretched inside. Its UVs are plain metres.
    edge = outline(96)
    away = edge - np.stack([edge[:, 0] * 0, np.clip(edge[:, 1], 0.2, 0.4)], 1)
    edge = edge - away / np.linalg.norm(away, axis=1, keepdims=True) * 0.014
    flat = forms.fill(edge, 12)
    net = add('net', forms.grid(on_back(flat[..., 0], flat[..., 1])[0], uv=flat), 'net', sharp=180)
    face_forward(net)
    parts += support(add)
    return parts, [net]


def face_forward(obj):
    """A sheet has no inside, so say which way its front is: towards the sitter."""
    mesh = obj.data
    if sum(face.normal[1] * face.area for face in mesh.polygons) < 0:
        mesh.flip_normals()


def support(add):
    """What carries the back: a spine from the mechanism, two arms to the frame, and the lumbar pad."""
    parts = []
    spine = forms.spline([(0, -0.095, 0.412, 0.090, 0.026), (0, -0.170, 0.412, 0.084, 0.026), (0, -0.236, 0.430, 0.076, 0.028),
                          (0, -0.274, 0.480, 0.070, 0.028), (0, -0.284, 0.540, 0.066, 0.026), (0, -0.284, 0.590, 0.058, 0.022),
                          (0, -0.280, 0.622, 0.046, 0.017)], 24)
    parts.append(add('spine', forms.sweep(spine, [forms.oval(w, d, 18, 3.4) for w, d in spine[:, 3:]], up=spine_up(spine),
                                          dome=0.006), 'white'))
    for side in (-1, 1):
        # They grow out of the spine, flat like a leaf spring, bend outwards, and run into the frame like
        # a branch into its trunk: turning along with it, then sinking in.
        joined = [on_back(x * side, s) for x, s in ((0.163, 0.180), (0.183, 0.225), (0.198, 0.270), (0.208, 0.315))]
        fork = forms.spline([(0.013 * side, -0.281, 0.520, 0.026, 0.020, 0), (0.018 * side, -0.283, 0.565, 0.028, 0.020, 0),
                             (0.040 * side, -0.283, 0.612, 0.030, 0.018, 0), (0.085 * side, -0.275, 0.655, 0.031, 0.016, 0.1),
                             *((*(at - normal * out), wide, deep, turned) for (at, normal), (out, wide, deep, turned) in zip(
                                 joined, ((0.0190, 0.031, 0.016, 0.6), (0.0140, 0.030, 0.016, 1), (0.0095, 0.026, 0.014, 1),
                                          (0.0060, 0.016, 0.008, 1))))], 34)
        up = np.array([0, 1.0, 0]) + fork[:, 5:] * (joined[2][1] - np.array([0, 1.0, 0]))
        parts.append(add(f'fork-{side}', forms.sweep(fork, [forms.oval(w, d, 14, 3.2) for w, d in fork[:, 3:5]], up=up), 'white'))
    # The bottom of the frame bolts to the spine.
    foot, normal = on_back(0.0, 0.018)
    parts.append(add('foot', forms.sweep([foot - normal * 0.010, foot - normal * 0.052], forms.oval(0.074, 0.026, 24, 3.4), dome=0.004),
                     'white'))
    for x in (-0.021, 0.021):
        parts.append(add(f'bolt-{x}', forms.sweep([(x, -0.2925, 0.520), (x, -0.2975, 0.520)], forms.oval(0.011, 0.011, 16),
                                                  dome=0.001), 'chrome'))
    # The lumbar pad presses on the mesh from behind and shows through it.
    rows = []
    for k, out in ((0.94, 0.0225), (1.0, 0.019), (1.0, 0.0145), (0.95, 0.0115), (0.80, 0.0105), (0.55, 0.010), (0.28, 0.010), (0.04, 0.010)):
        shape = forms.oval(0.250, 0.092, 44, 3.2) * k
        rows.append(on_back(shape[:, 0], 0.190 + shape[:, 1] + 0.16 * shape[:, 0] ** 2, out=out)[0])
    parts.append(add('lumbar', forms.grid(rows, around=True, caps=True), 'soft', sharp=60))
    arm = forms.spline([(0, -0.278, 0.585, 0), (0, -0.272, 0.640, 0), (0, -0.250, 0.690, 0), (0, -0.222, 0.722, 0)], 12)
    parts.append(add('lumbar-arm', forms.sweep(arm, forms.oval(0.040, 0.012, 16, 3.5), up=(0, 1, 0.4)), 'black'))
    return parts


def spine_up(path):
    ahead = np.gradient(path[:, :3], axis=0)
    return np.cross(X, ahead)


# ---- headrest ----------------------------------------------------------------------------------

def headrest(add):
    parts = []
    # The arm is bolted flat against the back of the frame.
    foot, inwards = on_back(0.0, 0.548)
    top, normal = on_back(0.0, 0.574)
    arm = forms.spline([(*(foot - inwards * 0.0165), 0.056, 0.013), (*(top - normal * 0.0175), 0.050, 0.015),
                        (0, -0.354, 1.142, 0.038, 0.016), (0, -0.374, 1.180, 0.034, 0.0165), (0, -0.377, 1.215, 0.033, 0.0165),
                        (0, -0.356, 1.247, 0.034, 0.0165), (0, -0.322, 1.264, 0.038, 0.016), (0, -0.296, 1.272, 0.044, 0.014)], 30)
    parts.append(add('neck', forms.sweep(arm, [forms.oval(w, d, 16, 3.4) for w, d in arm[:, 3:]], up=spine_up(arm), dome=0.004), 'white'))
    # The joint it tilts on.
    parts.append(add('joint', forms.sweep([(-0.032, -0.292, 1.273), (0.032, -0.292, 1.273)], forms.oval(0.021, 0.021, 20), dome=0.003),
                     'black'))

    def on_head(x, h, out=0.0):
        """The headrest's face: hollow from side to side, leaning back at the top."""
        x, h = np.broadcast_arrays(np.asarray(x, float), np.asarray(h, float))
        forward = 2.1 * x ** 2 + 1.6 * (h - 0.01) ** 2 - out
        lean = -0.16
        return np.stack([x, -0.262 + forward + lean * h, 1.285 + h], -1)

    def shape(w, h, count=64):
        t = np.arange(count) * 2 * math.pi / count
        c, s = np.cos(t), np.sin(t)
        x, y = np.sign(c) * np.abs(c) ** (2 / 3.4) * w, np.sign(s) * np.abs(s) ** (2 / 3.4) * h
        return x * (1 + 0.06 * y / h), y + 0.008 * (x / w) ** 2

    x, h = shape(0.138, 0.076)
    line = on_head(x, h)
    ahead = np.roll(line, -1, 0) - np.roll(line, 1, 0)
    across = np.stack([np.ones_like(x), 4.2 * x, np.zeros_like(x)], 1)
    normal = np.cross(across, np.stack([np.zeros_like(h), 3.2 * h - 0.16, np.ones_like(h)], 1))
    normal = -normal / np.linalg.norm(normal, axis=1, keepdims=True)
    normal *= np.sign(normal[:, 1:2])
    parts.append(add('head-frame', forms.sweep(line, forms.oval(0.020, 0.017, 12, 2.8), up=normal, closed=True), 'black'))
    # A white cradle behind it.
    rows = []
    for k, out in ((0.60, 0.030), (0.985, 0.020), (1.0, 0.016), (0.985, 0.012), (0.72, 0.0135), (0.38, 0.0145)):
        a, b = shape(0.088 * k, 0.034 * k, 36)
        rows.append(on_head(a, b - 0.012, out=out))
    parts.append(add('cradle', forms.grid(rows, around=True, caps=True), 'white', sharp=50))
    flat = forms.fill(np.stack(shape(0.133, 0.072, 64), 1), 56)
    net = add('head-net', forms.grid(on_head(flat[..., 0], flat[..., 1]), uv=flat), 'net', sharp=180)
    face_forward(net)
    return parts, [net]
