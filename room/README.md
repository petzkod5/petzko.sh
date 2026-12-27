# The room

Scripts that build the 3D room for the desk experience: Blender makes the models and bakes their light, Node compresses the result, and the browser code in `../frontend/src/room` draws it.

```sh
cd room && npm ci
export BLENDER=/path/to/blender     # Blender 4.5 LTS; the committed files came from 4.5.10
npm run build                       # download, build, bake, compress: everything
```

Blender runs without a window and needs no add-ons; get it from [download.blender.org](https://download.blender.org/release/Blender4.5/). It uses the graphics card when it can (OptiX, CUDA, HIP, Metal, oneAPI) and the processor otherwise, which is much slower. Downloads and working files go to `room/.cache`, or to `ROOM_CACHE` if you set it. Several checkouts can share one `ROOM_CACHE` and build at the same time. Allow half a gigabyte. On a Radeon RX 6900 XT, everything takes six minutes and a preview of everything about one.

To see the room in the site itself, turn on the desk experience switch ([how](../deploy/README.md#the-desk-experience-switch)) and open `/?preview=room`.

The finished files land in `../frontend/src/room/assets` and are committed. Everything else is ignored by git.

## Working on it

```sh
npm run preview -- desk             # only these modules, a rough bake
npm run shoot                       # photograph the standing view, desktop and phone
npm run shoot -- desk window        # named views
npm run shoot -- "at=0,0,1.5&to=1,1.9,1&fov=40"
```

- A preview goes to `../frontend/src/room/preview`, which git ignores and the page below prefers over the committed files. Delete that folder to see the committed ones again.
- To look around by hand, run `npm run dev` in `../frontend` and open `/room.html`. Its options are listed in `../frontend/src/room/dev.tsx`. It is never part of the build.
- `npm run shoot` photographs that page with the installed Chrome and prints where the pictures are.
- A preview is noisy and blotchy on thin parts. Judge shapes, colours and light from it, not fine detail.
- Judge the look in the browser, never in a Blender render. Reflections, direct sun, haze and the film-like colours exist only in the browser.

## How it fits together

| Path | What it is |
| --- | --- |
| `modules/<name>/module.py` | One group of objects |
| `modules/<name>/sources.json` | The files it downloads and the textures made from them |
| `modules/<name>/draw.mjs` | Optional: textures the module draws itself |
| `blender/kit.py` | The shapes and materials that modules are made of |
| `blender/curves.py` | Shapes for `kit.mesh` that are turned, bent or swept |
| `blender/forms.py` | Curved shapes: sweeps, turned shapes, sheets. Also pivots and shading for things that move |
| `blender/shapes.py` | More shapes, for moulded things: rounded plates, holes, lofts, cables |
| `blender/hardware.py` | What the old computer's four modules share: plastics, printing, badges, lamps |
| `blender/light.py` | The sky, the sun and the bakes |
| `lib/` | Downloads, textures, compression |
| `../frontend/src/room/scene.json` | Numbers Blender and the browser share: sun, sky, window, cameras. Also the look: exposure, haze, bloom, colours, screen glow |
| `../frontend/src/room/crt.json` | More of them: where the monitor's glass is, its size and its curve |
| `../frontend/src/room/lighting.ts` | What every material does with light: the sun through the window, its shadows, the screen's glow |
| `../frontend/src/room/effects.ts` | From light to picture: haze, bloom, tone mapping |
| `../frontend/src/room/quality.ts` | What desktops and phones spend on all that |
| `../frontend/src/room/parts/<name>.tsx` | Optional browser code for a module |
| `../frontend/src/room/poster.avif` | The picture in the poster's frame |
| `../frontend/src/room/extend.ts` | Helpers for parts that add to a material's shader |

Every module is built each time, because each one shades and colours the others. Only the modules you name are baked and written. Each has its own files:

| File | Contents |
| --- | --- |
| `desktop/<module>.glb` | Models, compressed with meshopt |
| `{desktop,phone}/<module>.light.avif` | Its lightmap |
| `{desktop,phone}/<texture>-{color,normal,roughness}.ktx2` | Textures, shared by every module that uses them |
| `{desktop,phone}/{probe,sky}.avif` | The room as seen in reflections, and the view outside. The pseudo-module `environment` |

Lightmaps hold indirect light and shadow only. Direct sun is added live, so that it can fall on things that move. Change the sun, the sky or the window in `scene.json` or `light.py`, and everything has to be baked again, or the two no longer match. The rest of the look needs no bake. In Blender's axes, in metres, Z is up, +Y is the desk wall and +X is the window.

## Changing the poster

The picture is a file of its own. Nothing else holds a copy of it, and the light baked around it assumes a neutral gray. So neither Blender nor a build of the room is needed:

```sh
npm run poster -- path/to/picture.jpg
```

This crops the middle of the picture to a one-sheet's 27 by 40, makes it 675 by 1000 pixels and replaces `../frontend/src/room/poster.avif`. Replacing that file by hand works too, but then the picture must already be 27 by 40, or it will look stretched. Then correct the notice in [`../ASSETS.md`](../ASSETS.md#the-poster), and look at it with `npm run shoot`.

## Changing the belts

`../frontend/src/room/belts.ts` lists the jiu-jitsu belts on the rack, from left to right, each with its rank and its stripes:

```ts
export const belts: Rack = [
  { rank: 'white', stripes: 0 },
  { rank: 'blue', stripes: 0 },
]
```

The ranks are white, blue, purple, brown and black, with 0 to 4 stripes. The rack holds five belts; places without one stay empty. For a new stripe, change the number. For a promotion, add a line. Neither Blender nor a build of the room is needed. A rank or a number of stripes that doesn't exist stops the site's build, and on the dev server the room fails with a message that names the mistake.

## Adding a module

1. Create `modules/<name>/module.py`:

   ```python
   """A stool."""
   LIGHTMAP = 256  # pixels on a side at full quality


   def build(kit, scene):
       wood = kit.material('birch', color=(0.7, 0.5, 0.3), roughness=0.6)
       kit.box('seat', (0.2, 0.3, 0.42), (0.5, 0.6, 0.45), wood, bevel=0.004)
   ```

   It needs no registration, in Blender or in the browser. `kit.py` documents the other shapes; `kit.mesh` takes any vertices and faces, so a module may build them any way it likes.

2. For textures, add `sources.json` like the ones in the other modules. Leave `sha256` out at first: the build stops and prints every missing one. Name the source in [`../ASSETS.md`](../ASSETS.md), or the build refuses to run. Its rows are in alphabetical order; put yours in its place and not at the end, so that branches rarely collide.
3. Run `npm run preview -- <name>` and `npm run shoot`.
4. When it looks right, run `npm run build -- <name>`, then `git status --short ../frontend/src/room/assets`. It lists what to commit:
   - `<name>.glb`, and `<name>.light.avif` for desktop and phone
   - each texture that is new or that you changed, `<texture>-*.ktx2`, for desktop and phone. Textures shared with other modules stay the same, so they aren't listed. CI fails when a lightmap or a whole texture is missing, but one forgotten `-normal` or `-roughness` goes unnoticed.
5. Don't commit the lightmaps of other modules, even if your object should shade them. Branches that are open at the same time would overwrite each other's; the final bake of everything puts all shadows in.

Useful to know:

- **Things that move** take `baked=False`. They are exported as separate objects under their own name, lit live, and leave no shadow in the lightmaps. Instead they shade the floor under them live, unless their mesh has `castShadow` off. That shade follows when they move, appear or disappear, but not when only their geometry is swapped.
- **Behaviour** goes in `parts/<name>.tsx`, a component that gets the loaded module. `curtain.tsx` replaces a material this way.
- **The standing views** are in `scene.json`: `landscape` and `portrait`. Each has a field of view for one shape of window, `aspect`. Narrower windows see more above and below it, so that nothing at the sides is cut off. Upright windows all see the same width.
- **Rendering is on demand.** Anything that animates has to call React Three Fiber's `invalidate`. The sun's shadows are only redrawn when something with `baked=False` moves.
- **Things that the browser hides or recolours** go in a module of their own with `CHANGES = True`. They get a lightmap like anything else, but leave no shadow and no colour in those of other modules. `belts` does this.
- **A picture that isn't a texture**: a material with `material['picture'] = 'file.avif'` shows that file from `../frontend/src/room`, as the poster does.
- **Texture options** in `sources.json`, next to `size`: `part`, such as `[1, 0.5]`, keeps only that share of the image's width and height, for things too small to show all of it. The material's `tile` is then a width and a height. `fine` ships the color without the square blocks that show right in front of the camera, at about four times the bytes. Only the desk needs that.
- **What glows** should be brighter than `bloom.from` in `scene.json`, or it won't spread any light around it. White paint in the sun stays below that.
- **The computer's screen** lights the desk through `Room`'s `screen` property: its power, from 0 to 1, and its colour. `phosphor()` gives the colour of the active theme.
- **Costly effects** each have their own setting in `quality.ts`, and `Room`'s `quality` property overrides any of them while the room is open.
- **Fewer draw calls**: every material of a module is drawn on its own. Those that differ only in colour, roughness, bumps and metalness can become one: give them the same `material['merge']`, as `merged` in `hardware.py` does. The module's browser code then has to read those numbers from each corner, as `parts/hardware.ts` does.
- **Materials are shared by name.** Two modules may define the same material if every value matches.
- **A hole or a black patch** usually means faces that point the wrong way.
- **Dark lines or blotches** along an edge come from faces that continue behind other objects: what is hidden gets baked too, and bleeds into the visible part. End the face where it disappears. The bake also takes anything darker than a twentieth of the lightmap's median for hidden, and fills it in from its surroundings.
- **Merge conflicts** in `assets/`: never merge these files by hand. Take either side, then rebuild the modules concerned.
- **Rebuilds aren't byte-identical**, since bakes depend on the graphics card. Don't compare them by hash.

An interactive Blender session, by hand or through an MCP server, is fine for trying things out. Nothing here needs one, and whatever comes of it has to end up in the scripts.

## Textures you draw yourself

`draw.mjs` next to a `module.py` exports a function that gets the downloaded sources and returns files by name, as `modules/computer/draw.mjs` does. `sources.json` refers to them as `<module>/<file>`, like a downloaded file. Draw the same thing every time: a random number needs a fixed seed. The results are kept until `draw.mjs`, `sources.json` or a file named in its `reads` changes, so list every other file it opens there.

Everything printed on the old computer is on one such sheet, laid out in `modules/computer/print.json`. The legends on the keys come from `modules/keyboard/keys.json`.
