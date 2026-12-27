import {
  EquirectangularReflectionMapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  LoadingManager,
  type Material,
  Mesh,
  MeshStandardMaterial,
  PMREMGenerator,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  type Object3D,
  type WebGLRenderer,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { fileUrl, moduleNames, type Profile } from './files'
import { LOOSE, lightMaterial } from './lighting'

/** One module of the room, ready to show. */
export interface RoomModule {
  name: string
  object: Object3D
  /** The module's baked light, and what its brightest value stands for. */
  light?: { map: Texture; range: number }
}

export interface LoadedRoom {
  modules: RoomModule[]
  /** The room as reflected in shiny things, and what its brightest value stands for. */
  reflections: Texture
  /** What is outside the window. */
  sky: Texture
}

type Slot = 'color' | 'normal' | 'roughness'

/** What a module's material may ask for: a shared texture, or a picture file of its own. */
interface Extras {
  texture?: string
  normalScale?: number
  picture?: string
}

/**
 * Load every file of the room. Nothing is cached between calls: each load owns what it creates,
 * and `dispose` cancels what is still on its way and frees the rest, in any order.
 */
export function loadRoom(gl: WebGLRenderer, profile: Profile) {
  const manager = new LoadingManager()
  const { signal } = manager.abortController
  const owned = new Set<{ dispose: () => void }>()
  let disposed = false

  /** Free `item` with the room, or right now if the room is already gone. */
  function own<T extends { dispose: () => void }>(item: T): T {
    if (disposed) {
      item.dispose()
      throw new DOMException('The room was closed', 'AbortError')
    }
    owned.add(item)
    return item
  }

  const ktx2 = own(new KTX2Loader(manager).detectSupport(gl))
  const gltf = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder)

  async function image(name: string, flip: boolean) {
    const url = fileUrl(profile, name)
    if (!url) throw new Error(`The room has no ${name}`)
    const response = await fetch(url, { signal })
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
    const bitmap = await createImageBitmap(await response.blob(), {
      imageOrientation: flip ? 'flipY' : 'none',
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    })
    const texture = new Texture(bitmap)
    texture.addEventListener('dispose', () => bitmap.close())
    texture.colorSpace = SRGBColorSpace
    texture.generateMipmaps = false
    texture.minFilter = LinearFilter
    texture.needsUpdate = true
    return own(texture)
  }

  const textures = new Map<string, Promise<Texture | undefined>>()
  function texture(name: string, slot: Slot) {
    const file = `${name}-${slot}.ktx2`
    let pending = textures.get(file)
    if (!pending) {
      const url = fileUrl(profile, file)
      pending = url ? ktx2.loadAsync(url).then((map) => prepare(own(map))) : Promise.resolve(undefined)
      textures.set(file, pending)
    }
    return pending

    function prepare(map: Texture) {
      map.colorSpace = slot === 'color' ? SRGBColorSpace : ''
      map.wrapS = map.wrapT = RepeatWrapping
      map.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy())
      return map
    }
  }

  async function module(name: string): Promise<RoomModule> {
    const [{ scene: object }, map] = await Promise.all([
      gltf.loadAsync(fileUrl(profile, `${name}.glb`)!),
      fileUrl(profile, `${name}.light.avif`) ? image(`${name}.light.avif`, false) : undefined,
    ])
    if (map) map.channel = 1

    // Still and loose objects may share a material, but only the still ones have baked light.
    const still = new Map<Material, MeshStandardMaterial>()
    const loose = new Map<Material, MeshStandardMaterial>()
    let range = 1
    object.traverse((node) => {
      if (!(node instanceof Mesh)) return
      own(node.geometry)
      const baked = findBaked(node)
      if (baked && !map) throw new Error(`The room has no ${name}.light.avif`)
      if (baked) range = baked.userData.lightRange as number
      node.castShadow = node.receiveShadow = true
      if (!baked) node.layers.enable(LOOSE)
      const copies = baked ? still : loose
      if (!copies.has(node.material)) copies.set(node.material, own(node.material.clone()))
      node.material = copies.get(node.material)
    })
    await Promise.all(
      [...still.values(), ...loose.values()].map(async (material, index) => {
        lightMaterial(material, index < still.size ? map : undefined, range)
        const { texture: name, normalScale, picture } = material.userData as Extras
        if (picture) {
          const map = await image(picture, false)
          map.generateMipmaps = true // it is mostly seen from far away
          map.minFilter = LinearMipmapLinearFilter
          map.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy())
          material.map = map
          material.color.set(1, 1, 1) // the bake used a plain color in its place
        }
        if (!name) return
        const [color, normal, roughness] = await Promise.all([
          texture(name, 'color'),
          texture(name, 'normal'),
          texture(name, 'roughness'),
        ])
        if (!color && !normal && !roughness) throw new Error(`The room has no ${name}-*.ktx2`)
        material.map = color ?? null
        material.normalMap = normal ?? null
        material.roughnessMap = roughness ?? null
        // Down is up in glTF textures, so bumps need their Y turned around.
        material.normalScale.set(normalScale ?? 1, -(normalScale ?? 1))
      }),
    )
    return { name, object, light: map && { map, range } }
  }

  async function reflections() {
    const panorama = await image('probe.avif', true)
    panorama.mapping = EquirectangularReflectionMapping
    const generator = new PMREMGenerator(gl)
    const target = own(generator.fromEquirectangular(panorama))
    generator.dispose()
    panorama.dispose()
    return target.texture
  }

  const ready: Promise<LoadedRoom> = Promise.all([Promise.all(moduleNames().map(module)), reflections(), image('sky.avif', true)]).then(
    ([modules, reflections, sky]) => ({ modules, reflections, sky }),
  )

  return {
    ready,
    dispose() {
      disposed = true
      manager.abort()
      for (const item of owned) item.dispose()
      owned.clear()
    },
  }
}

/** A module's still objects are one mesh that carries the lightmap's range; loose ones have none. */
function findBaked(node: Object3D): Object3D | null {
  for (let at: Object3D | null = node; at; at = at.parent) if ('lightRange' in at.userData) return at
  return null
}
