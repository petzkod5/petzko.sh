import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo } from 'react'
import {
  Color,
  CubeCamera,
  HalfFloatType,
  LinearMipmapLinearFilter,
  MeshPhysicalMaterial,
  NoColorSpace,
  Vector2,
  WebGLCubeRenderTarget,
  type Scene,
  type Texture,
  type WebGLRenderer,
} from 'three'
import { UNDO_AGX } from '../agx'
import { glass, powerOf, type Screen } from '../crt'
import { fromBlender, lightMaterial } from '../lighting'
import type { RoomModule } from '../loadRoom'
import type { PartProps } from '../Room'
import scene from '../scene.json'
import { meshesOf, useHardware } from './hardware'

/** The monitor: a tube that can be dark, a plain color or an image, behind glass that mirrors the room. */
export default function Monitor({ module, screen }: PartProps) {
  useHardware(module, powerOf(screen))
  const { gl, scene: world, invalidate } = useThree()
  const tube = useMemo(() => createTube(module), [module])

  useLayoutEffect(() => {
    tube.show(screen)
    invalidate()
  }, [tube, screen, invalidate])

  useEffect(() => {
    tube.mount()
    invalidate()
    return tube.dispose
  }, [tube, invalidate])

  useFrame(() => tube.reflect(gl, world))
  return null
}

function createTube(module: RoomModule) {
  const meshes = meshesOf(module, 'glass')
  const exported = meshes[0].material
  const uniforms = {
    power: { value: 0 },
    exposure: { value: scene.exposure },
    screenColor: { value: new Color() },
    screenImage: { value: null as Texture | null },
    hasImage: { value: false },
    imageIsEncoded: { value: false },
    picture: { value: new Vector2(glass.picture.width, glass.picture.height) },
    pictureCorner: { value: glass.picture.corner },
    curvatureCenter: { value: glass.curvatureCenter },
    glassCenter: { value: glass.center },
    trueColors: { value: new Vector2(glass.trueColors.within, glass.trueColors.fadeFrom) },
    mirrored: { value: null as Texture | null },
    mirroredFrom: { value: glass.center.clone().addScaledVector(glass.normal, 0.03) },
    probe: { value: fromBlender(scene.probe.position) },
  }

  // The phosphor, lit by the room, under a polished clear coat: the glass.
  const material = new MeshPhysicalMaterial({
    color: exported.color,
    roughness: 1,
    specularIntensity: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
  })
  lightMaterial(material, module.light!.map, module.light!.range)
  const light = material.onBeforeCompile
  material.onBeforeCompile = (shader, gl) => {
    light(shader, gl)
    Object.assign(shader.uniforms, uniforms)
    const patch = (stage: 'vertexShader' | 'fragmentShader', from: string, to: string) => {
      if (!shader[stage].includes(from)) throw new Error(`The room's shader no longer contains: ${from}`)
      shader[stage] = shader[stage].replace(from, to)
    }
    // In glTF, V runs downwards.
    patch('vertexShader', 'void main() {', 'varying vec2 vPicture;\nvoid main() {\nvPicture = vec2(uv.x, 1.0 - uv.y);')
    patch('fragmentShader', 'void main() {', `${UNDO_AGX}${SCREEN}\nvoid main() {`)
    patch('fragmentShader', '#include <color_fragment>', 'diffuseColor.rgb *= mix(0.25, 1.0, insidePicture()) * roomOnGlass();')
    patch(
      'fragmentShader',
      '#include <lights_physical_fragment>',
      '#include <lights_physical_fragment>\nmaterial.clearcoat *= roomOnGlass();',
    )
    // Exact, because the smallest error in a mirror shows.
    patch(
      'fragmentShader',
      '#include <clearcoat_normal_fragment_begin>',
      'vec3 clearcoatNormal = normalize((viewMatrix * vec4(vRoomPosition - curvatureCenter, 0.0)).xyz);',
    )
    patch('fragmentShader', '#include <emissivemap_fragment>', 'totalEmissiveRadiance = screenLight();')
    patch(
      'fragmentShader',
      'clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );',
      'clearcoatRadiance += mirroredRoom(geometryViewDir, geometryClearcoatNormal);',
    )
  }
  material.customProgramCacheKey = () => 'room:glass'

  let mirror: WebGLCubeRenderTarget | undefined
  return {
    show(screen: Screen) {
      const { color, image } = screen
      uniforms.power.value = powerOf(screen)
      uniforms.screenColor.value.set(color)
      uniforms.screenImage.value = image ?? null
      uniforms.hasImage.value = !!image
      uniforms.imageIsEncoded.value = image?.colorSpace === NoColorSpace
    },
    mount() {
      for (const mesh of meshes) mesh.material = material as never
    },
    /** Photograph the room once from the glass. The shared panorama is too coarse for a mirror. */
    reflect(gl: WebGLRenderer, world: Scene) {
      if (mirror) return
      const size = Math.min(512, 2 ** Math.round(Math.log2(gl.domElement.height / 2)))
      mirror = new WebGLCubeRenderTarget(size, {
        type: HalfFloatType,
        generateMipmaps: true,
        minFilter: LinearMipmapLinearFilter,
      })
      const camera = new CubeCamera(0.02, 12, mirror)
      camera.position.copy(uniforms.mirroredFrom.value)
      const { autoUpdate } = gl.shadowMap
      gl.shadowMap.autoUpdate = false // once is enough for all six sides
      gl.shadowMap.needsUpdate = true
      module.object.visible = false
      camera.update(gl, world)
      module.object.visible = true
      gl.shadowMap.autoUpdate = autoUpdate
      gl.shadowMap.needsUpdate = true
      uniforms.mirrored.value = mirror.texture
    },
    dispose() {
      for (const mesh of meshes) mesh.material = exported
      uniforms.mirrored.value = null
      mirror?.dispose()
      mirror = undefined
      material.dispose()
    },
  }
}

const SCREEN = /* glsl */ `
uniform float power;
uniform float exposure;
uniform vec3 screenColor;
uniform sampler2D screenImage;
uniform bool hasImage;
uniform bool imageIsEncoded;
uniform vec2 picture;
uniform float pictureCorner;
uniform vec3 curvatureCenter;
uniform vec3 glassCenter;
uniform vec2 trueColors;
uniform samplerCube mirrored;
uniform vec3 mirroredFrom;
uniform vec3 probe;
varying vec2 vPicture;

/** Metres to the edge of the picture; negative inside. */
float toEdge() {
  vec2 corner = abs(vPicture - 0.5) * picture - 0.5 * picture + pictureCorner;
  return length(max(corner, 0.0)) + min(max(corner.x, corner.y), 0.0) - pictureCorner;
}
float insidePicture() {
  float edge = toEdge();
  float blur = max(fwidth(edge), 0.0003);
  return 1.0 - smoothstep(-blur, blur, edge);
}
/** How much of the room's light the glass shows: none to an eye right in front of a lit picture. */
float roomOnGlass() {
  return mix(1.0, smoothstep(trueColors.x, trueColors.y, distance(cameraPosition, glassCenter)), power);
}
vec3 screenLight() {
  if (power == 0.0) return vec3(0.0);
  vec4 image = texture2D(screenImage, vPicture);
  if (imageIsEncoded) image = sRGBTransferEOTF(image);
  vec3 light = hasImage ? image.rgb : screenColor;
  // Electrons reach the corners at an angle, and some light spreads through the glass at the edge.
  vec2 off = vPicture * 2.0 - 1.0;
  light *= 1.0 - 0.05 * dot(off, off) * roomOnGlass();
  float spill = 0.05 * exp(-max(toEdge(), 0.0) / 0.0015);
  return undoAgx(power * mix(screenColor * spill, light, insidePicture())) / exposure;
}
vec3 mirroredRoom(vec3 towardsEye, vec3 normal) {
  vec3 ray = transformDirectionByInverseViewMatrix(reflect(-towardsEye, normal), viewMatrix);
  return textureCube(mirrored, aimAtWalls(ray) + probe - mirroredFrom, 0.4).rgb;
}
`
