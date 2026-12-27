"""Homebrew in a glass carboy. frontend/src/room/parts/carboy.tsx makes the glass clear and the beer glow."""
import math

from curves import smooth_path, tube, turned

LIGHTMAP = 256
CENTER = (1.60, 1.32)
RADIUS = 0.138
LEVEL = 0.300  # of the beer
WALL = 0.005  # thickness of the glass


def build(kit, scene):
    glass = kit.material('carboy-glass', color=(0.02, 0.025, 0.02), roughness=0.05)
    beer = kit.material('beer', color=(0.62, 0.27, 0.05), roughness=0.3)
    foam = kit.material('krausen', color=(0.82, 0.70, 0.50), roughness=0.95)
    rubber = kit.material('bung', color=(0.60, 0.20, 0.05), roughness=0.6)
    cap = kit.material('airlock-cap', color=(0.55, 0.045, 0.03), roughness=0.4)
    water = kit.material('airlock-water', color=(0.55, 0.50, 0.42), roughness=0.15)
    let_light_through(beer)

    def turn(name, profile, material, segments=48, wobble=None, **options):
        points, faces, unwrap = turned(profile, CENTER, segments, wobble)
        return kit.mesh(name, points, faces, material, unwrap=unwrap, smooth=True, **options)

    # The bottle: a rolled foot, faint ribs, round shoulders, a neck with a thick lip.
    outside = [(0, 0.012), (0.060, 0.010), (0.100, 0.002), (0.118, 0.0), (0.130, 0.006), (RADIUS, 0.022)]
    for i in range(9):
        z = 0.045 + i * 0.030
        outside += [(RADIUS, z), (RADIUS - 0.0016, z + 0.006), (RADIUS - 0.0016, z + 0.009), (RADIUS, z + 0.015)]
    outside += [(RADIUS, 0.318)]
    outside += [(0.1365, 0.332), (0.131, 0.348), (0.121, 0.365), (0.106, 0.381), (0.088, 0.395), (0.069, 0.407),
                (0.052, 0.418), (0.040, 0.429), (0.0325, 0.441), (0.0290, 0.455), (0.0280, 0.474), (0.0285, 0.480),
                (0.0330, 0.483), (0.0340, 0.489), (0.0330, 0.496), (0.0280, 0.500), (0.0225, 0.500), (0.0200, 0.495)]
    turn('glass', outside, glass, 56, baked=False)

    # Beer and foam reach the outside of the glass: that is how a full bottle looks.
    r = RADIUS - 0.0022
    turn('beer', [(0, 0.014), (0.100, 0.006), (0.118, 0.005), (0.128, 0.010), (r, 0.024), (r, 0.10), (r, 0.2), (r, LEVEL)], beer)
    top = LEVEL + 0.020
    edge = r + 0.0005
    turn('krausen', [(edge, LEVEL - 0.001), (edge, LEVEL + 0.008), (edge - 0.0006, top), (r - 0.006, top + 0.004), (0.112, top + 0.002),
                     (0.085, top + 0.005), (0.055, top + 0.003), (0.028, top + 0.005), (0, top + 0.004)], foam, 56, ruffle)

    z = 0.500
    turn('bung', [(0.0195, z - 0.012), (0.0215, z + 0.012), (0.0215, z + 0.016), (0.0200, z + 0.018), (0.0200, z + 0.018),
                  (0.0060, z + 0.018)], rubber, 24)

    # The airlock: up the stem, over, down through two bulbs, and up through two more.
    base, x, y = z + 0.016, *CENTER
    across = (0.72, -0.69)  # it stands side on to the visitor

    def place(s, h):
        return x + across[0] * s, y + across[1] * s, base + h

    bend = [(0, 0), (0, 0.045), (0, 0.088), (0.004, 0.102), (0.0125, 0.107), (0.021, 0.102), (0.025, 0.090), (0.025, 0.060),
            (0.025, 0.035), (0.029, 0.022), (0.0375, 0.017), (0.046, 0.022), (0.050, 0.035), (0.050, 0.060), (0.050, 0.112)]
    path = smooth_path([place(*p) for p in bend], 6)
    radii = []
    for i, p in enumerate(path):
        h = p.z - base
        bulbs = max((math.sqrt(max(0, 1 - ((h - at) / 0.0125) ** 2)) for at in (0.046, 0.072)), default=0)
        radii.append(0.0040 + (0.0062 * bulbs if i > 6 * 6 else 0))
    points, faces, _ = tube(path, radii, 12)
    kit.mesh('airlock', points, faces, glass, smooth=True, baked=False)
    wet = [(p, r) for i, (p, r) in enumerate(zip(path, radii)) if i > 6 * 6 and p.z - base < 0.052]
    points, faces, _ = tube([p for p, _ in wet], [r - 0.0014 for _, r in wet], 10)
    kit.mesh('airlock-water', points, faces, water, smooth=True)
    points, faces, unwrap = turned([(0.0062, base + 0.106), (0.0066, base + 0.118), (0.0058, base + 0.120), (0, base + 0.120)],
                                   place(0.050, 0)[:2], 14)
    kit.mesh('cap', points, faces, cap, unwrap=unwrap, smooth=True)


def ruffle(angle, k):
    """Foam: lumps on top, and an uneven edge where it climbs the glass."""
    if k < 1:
        return 0, 0
    lumps = math.sin(5 * angle + 1.7 * k) + 0.7 * math.sin(11 * angle + 2.9 * k) + 0.5 * math.sin(23 * angle + 4.1 * k)
    if k in (1, 2):
        return 0, 0.0016 * lumps * k
    return 0, 0.0020 * lumps * (1, 0.9, 0.8, 0.5, 0.15, 0)[k - 3]


def let_light_through(material):
    """In the bake, half the light goes on through the beer, and colours the floor behind it."""
    nodes, links = material.node_tree.nodes, material.node_tree.links
    output = next(node for node in nodes if node.type == 'OUTPUT_MATERIAL')
    through, mix = nodes.new('ShaderNodeBsdfTranslucent'), nodes.new('ShaderNodeMixShader')
    through.inputs['Color'].default_value = nodes['Principled BSDF'].inputs['Base Color'].default_value[:]
    mix.inputs[0].default_value = 0.5
    links.new(nodes['Principled BSDF'].outputs[0], mix.inputs[1])
    links.new(through.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], output.inputs['Surface'])
