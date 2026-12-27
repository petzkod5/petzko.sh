"""The slatted oak panel behind the desk."""
LIGHTMAP = 1024
FIRST, LAST = 0.30, 1.74  # up to the pillar
COUNT, WIDTH, DEPTH = 24, 0.041, 0.016


def build(kit, scene):
    wall, top = scene['room']['max'][1], scene['room']['max'][2]
    oak = kit.material('oak', texture='oak', roughness=0.9, tile=1.1)
    backing = kit.material('slat-backing', texture='oak', color=(0.85, 0.79, 0.72), roughness=1, tile=1.1)

    back = wall - 0.004
    kit.quads('backing', [[(FIRST, back, 0), (LAST, back, 0), (LAST, back, top), (FIRST, back, top)]], backing, grain='z', density=0.8)
    front, edge = back - DEPTH, 0.005
    for i in range(COUNT):
        x = FIRST + i * (LAST - FIRST - WIDTH) / (COUNT - 1)
        half = [(x, back), (x, front + edge), (x + edge * 0.3, front + edge * 0.3), (x + edge, front)]
        profile = half + [(2 * x + WIDTH - px, py) for px, py in reversed(half)]
        kit.strip(f'slat-{i}', profile, 0, top, oak)
