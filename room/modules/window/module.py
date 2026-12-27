"""The window: reveal, sill and frame. The curtain in front of it is a module of its own."""
LIGHTMAP = 512


def build(kit, scene):
    window, wall = scene['window'], scene['room']['max'][0]
    (y0, y1), (z0, z1), border = window['y'], window['z'], window['frame']
    paint = kit.material('white-paint', color=(0.76, 0.70, 0.61), roughness=0.5)
    out = window['outside']

    kit.quads('reveal', [
        [(out, y1, z1), (out, y0, z1), (wall, y0, z1), (wall, y1, z1)],
        [(out, y1, z0), (out, y1, z1), (wall, y1, z1), (wall, y1, z0)],
        [(out, y0, z1), (out, y0, z0), (wall, y0, z0), (wall, y0, z1)]], paint)
    kit.box('sill', (wall - 0.03, y0 - 0.03, z0 - 0.022), (out, y1 + 0.03, z0), paint, open='+x', bevel=0.004)

    def bar(name, low, high, depth=0.05):
        kit.box(name, (out - depth, *low), (out, *high), paint, open='+x', bevel=0.004)

    # Nothing overlaps: hidden ends would be baked black and show at the joints.
    left, right, bottom, top = y1 - border, y0 + border, z0 + border, z1 - border
    bar('frame-left', (left, z0), (y1, z1))
    bar('frame-right', (y0, z0), (right, z1))
    bar('frame-bottom', (right, z0), (left, bottom))
    bar('frame-top', (right, top), (left, z1))
    posts = [(post['at'] - post['width'] / 2, post['at'] + post['width'] / 2) for post in window['posts']]
    for i, (low, high) in enumerate(posts):
        bar(f'post-{i}', (low, bottom), (high, top), 0.046)
    for i, rail in enumerate(window['bars']):
        ends = [right, *(end for post in posts for end in post), left]
        for j, (low, high) in enumerate(zip(ends[::2], ends[1::2])):
            bar(f'bar-{i}-{j}', (low, rail['at'] - rail['width'] / 2), (high, rail['at'] + rail['width'] / 2), 0.040)
