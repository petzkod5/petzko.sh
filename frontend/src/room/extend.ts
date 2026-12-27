import type { Material, WebGLProgramParametersWithUniforms } from 'three'

/**
 * Add to a material's shader, on top of what `lightMaterial` does to it. `key` names the change, for
 * three.js to tell the results apart. Returns a function that undoes it.
 */
export function extend(material: Material, key: string, change: (shader: WebGLProgramParametersWithUniforms) => void) {
  const { onBeforeCompile, customProgramCacheKey } = material
  const before = customProgramCacheKey.call(material)
  material.onBeforeCompile = (shader, gl) => {
    onBeforeCompile.call(material, shader, gl)
    change(shader)
  }
  material.customProgramCacheKey = () => `${before}:${key}`
  material.needsUpdate = true
  return () => {
    material.onBeforeCompile = onBeforeCompile
    material.customProgramCacheKey = customProgramCacheKey
    material.needsUpdate = true
  }
}

/** Swap text in a shader, failing loudly when it isn't there. */
export function swap(source: string, from: string, to: string) {
  if (!source.includes(from)) throw new Error(`The room's shader no longer contains: ${from}`)
  return source.replace(from, to)
}

/**
 * Let sunlight through something thin: `through` is the GLSL for the colour of what comes out on the
 * shaded side. Its own shadow is ignored, by looking for whatever stands a few centimetres nearer.
 */
export function shineThrough(fragment: string, through: string) {
  const shadow = 'vDirectionalShadowCoord[ i ]'
  const lit = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );'
  const [before, after] = fragment.split('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )')
  if (!after) throw new Error("The room's shader no longer spells out its directional lights")
  return `${before}#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )${swap(
    swap(after, shadow, `(${shadow} - vec4(0.0, 0.0, 0.0045, 0.0))`),
    lit,
    `${lit}
     reflectedLight.directDiffuse += directLight.color * saturate(dot(-geometryNormal, directLight.direction)) * RECIPROCAL_PI * ${through};`,
  )}`
}
