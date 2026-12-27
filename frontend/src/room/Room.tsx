import { Canvas, useFrame, useThree } from '@react-three/fiber'
import {
  Component,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react'
import {
  BasicShadowMap,
  Color,
  Vector3,
  type DirectionalLight,
  type PerspectiveCamera,
  type Texture,
} from 'three'
import { powerOf, SCREEN_OFF, type Screen } from './crt'
import { Dust } from './Dust'
import { RoomEffects } from './effects'
import type { Profile } from './files'
import { beam, direction, fromBlender, live } from './lighting'
import { loadRoom, type LoadedRoom, type RoomModule } from './loadRoom'
import { pixelRatio, QUALITY, type Quality } from './quality'
import scene from './scene.json'

/** Where to look from: metres in Blender's axes, and the vertical field of view in degrees. */
export interface View {
  position: number[]
  target: number[]
  fov: number
  /**
   * The shape of window, width over height, that `fov` was chosen for. Narrower ones see more above
   * and below, so that nothing at the sides is cut off. Wider ones see more at the sides, but an
   * upright window always sees the same width.
   */
  aspect?: number
}

/** The vertical field of view that shows a view in a window of any shape. */
export function fitFov({ fov, aspect }: View, width: number, height: number) {
  if (!aspect || !width || !height) return fov
  const taller = (aspect * height) / width
  const half = Math.tan((fov * Math.PI) / 360) * (width < height ? taller : Math.max(1, taller))
  return (Math.atan(half) * 360) / Math.PI
}

/** What a module's browser code in parts/ is given. */
export interface PartProps {
  module: RoomModule
  screen: Screen
}

// A module that does more than stand there has a component in parts/<module>.tsx.
const parts = Object.fromEntries(
  Object.entries(import.meta.glob<ComponentType<PartProps>>('./parts/*.tsx', { import: 'default', eager: true })).map(
    ([path, Part]) => [path.slice('./parts/'.length, -'.tsx'.length), Part],
  ),
)

interface Props {
  profile: Profile
  /** Overrides the standing view. */
  view?: View
  /** What the old monitor shows; off by default. */
  screen?: Screen
  /** Overrides what the profile spends on looks. It may change at any time. */
  quality?: Partial<Quality>
  /** The complete room has been drawn. Another profile is another room. */
  onReady?: () => void
  /** The room can't be shown, or stopped working. */
  onError?: (error: unknown) => void
}

/**
 * The 3D room. Import it on demand: it brings three.js and every room file with it. It draws
 * nothing until all of it can be drawn, and releases everything when it unmounts.
 */
export default function Room({ profile, view, screen, quality, onReady, onError }: Props) {
  const [shown, setShown] = useState(false)
  const [dpr, setDpr] = useState(1)
  const [compiled, setCompiled] = useState(false)
  return (
    <Boundary onError={onError}>
      <Canvas
        aria-hidden
        style={{ opacity: shown ? 1 : 0, transition: 'opacity 600ms ease-out' }}
        dpr={dpr}
        // Until every shader is compiled, no part may draw: that would compile them one by one, and
        // freeze the page.
        frameloop={compiled ? 'demand' : 'never'}
        // The plainest kind keeps distances, which lighting.ts blurs the shadows by.
        shadows={{ type: BasicShadowMap }}
        // effects.ts draws the room, smooths it and maps its tones. The canvas only gets the result.
        flat
        gl={{ powerPreference: 'high-performance', alpha: false, antialias: false, depth: false }}
      >
        <Contents
          // Another profile starts over, so that the old room is never drawn once its files are gone.
          key={profile}
          profile={profile}
          view={view}
          screen={screen}
          quality={{ ...QUALITY[profile], ...quality }}
          onPixelRatio={setDpr}
          onCompiled={setCompiled}
          onReady={() => {
            setShown(true)
            onReady?.()
          }}
          onError={onError}
        />
      </Canvas>
    </Boundary>
  )
}

/** React Three Fiber throws what goes wrong inside it, or when WebGL won't start. */
class Boundary extends Component<Pick<Props, 'onError'> & { children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    this.props.onError?.(error)
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

type ContentsProps = Props & { quality: Quality; onPixelRatio: (ratio: number) => void; onCompiled: (compiled: boolean) => void }

function Contents(props: ContentsProps) {
  const { profile, view, screen = SCREEN_OFF, quality, onPixelRatio, onCompiled, onReady, onError } = props
  const gl = useThree((state) => state.gl)
  const [room, setRoom] = useState<LoadedRoom>()
  const callbacks = useRef({ onReady, onError })
  useLayoutEffect(() => {
    callbacks.current = { onReady, onError }
  })
  // The first failure is final: nothing after it may call the room ready.
  const failed = useRef(false)
  const fail = (error: unknown) => {
    if (failed.current) return
    failed.current = true
    callbacks.current.onError?.(error)
  }

  useEffect(() => {
    let open = true
    const lost = () => fail(new Error('The WebGL context was lost'))
    gl.domElement.addEventListener('webglcontextlost', lost)
    // three.js only logs these, and leaves whatever has the shader out of the picture.
    gl.debug.onShaderError = (context, program, ...shaders) =>
      fail(new Error([context.getProgramInfoLog(program), ...shaders.map((s) => context.getShaderInfoLog(s))].join('\n')))
    const loading = loadRoom(gl, profile)
    loading.ready.then((room) => open && setRoom(room), (error) => open && fail(error))
    return () => {
      open = false
      gl.domElement.removeEventListener('webglcontextlost', lost)
      setRoom(undefined)
      onCompiled(false)
      loading.dispose()
    }
  }, [gl, profile])

  return (
    <>
      <Camera view={view} />
      <Resolution quality={quality} onChange={onPixelRatio} />
      <ScreenGlow screen={screen} />
      {room && (
        <Furnished
          room={room}
          screen={screen}
          quality={quality}
          onCompiled={() => onCompiled(true)}
          onReady={() => !failed.current && callbacks.current.onReady?.()}
          onError={fail}
        />
      )}
    </>
  )
}

type FurnishedProps = { room: LoadedRoom; quality: Quality; onCompiled: () => void } & Required<Pick<Props, 'screen' | 'onReady' | 'onError'>>

/** The room once every file has arrived. */
function Furnished({ room, screen, quality, onCompiled, onReady, onError }: FurnishedProps) {
  const { gl, scene: world, camera, invalidate, size, viewport } = useThree()
  const effects = useRef<RoomEffects>(null)
  const drawn = useRef(false)

  useEffect(() => {
    world.environment = room.reflections
    world.environmentIntensity = scene.probe.range
    let open = true
    let made: RoomEffects | undefined
    try {
      effects.current = made = new RoomEffects(gl, world, camera as PerspectiveCamera)
      made.set(quality)
      // Compile first, without blocking the page, so the first frame is complete and on time.
      made.compile().then(() => open && onCompiled(), onError)
    } catch (error) {
      onError(error)
    }
    return () => {
      open = false
      effects.current = null
      made?.dispose()
      world.environment = null
    }
  }, [room, gl, world, camera])

  useEffect(() => {
    effects.current?.resize()
    invalidate()
  }, [size, viewport.dpr, invalidate])
  useEffect(() => {
    effects.current?.set(quality)
    invalidate()
  }, [...Object.values(quality), invalidate])

  // A priority hands drawing over from React Three Fiber, which would lose an error thrown here.
  useFrame((_, delta) => {
    try {
      effects.current?.render(delta)
      if (!drawn.current) requestAnimationFrame(() => effects.current && onReady())
      drawn.current = true
    } catch (error) {
      effects.current = null
      onError(error)
    }
  }, 1)

  return (
    <>
      <Sun shadows={quality.shadows} />
      <Dust count={quality.dust} />
      <Sky map={room.sky} />
      {room.modules.map((module) => {
        const Part = parts[module.name]
        return (
          <group key={module.name}>
            {/* loadRoom frees these, so React Three Fiber mustn't. */}
            <primitive object={module.object} dispose={null} />
            {Part && <Part module={module} screen={screen} />}
          </group>
        )
      })}
    </>
  )
}

/** Direct sunlight, the one light that isn't baked. */
function Sun({ shadows }: { shadows: number }) {
  const light = useRef<DirectionalLight>(null)
  useLayoutEffect(() => {
    light.current!.target.position.copy(beam.from).sub(beam.towards)
    light.current!.target.updateMatrixWorld()
  }, [])
  const { width, height, near, far } = beam
  return (
    <directionalLight
      ref={light}
      position={beam.from}
      color={scene.sun.color as [number, number, number]}
      intensity={scene.sun.strength * scene.sun.throughCurtain}
      castShadow
      shadow-mapSize={[shadows, shadows]}
      shadow-normalBias={0.004}
    >
      <orthographicCamera
        attach="shadow-camera"
        args={[-width / 2, width / 2, height / 2, -height / 2, near, far]}
      />
    </directionalLight>
  )
}

/** The light that the computer's screen throws on the room. */
function ScreenGlow({ screen }: Pick<PartProps, 'screen'>) {
  const { color } = screen
  const power = powerOf(screen)
  const invalidate = useThree((state) => state.invalidate)
  useLayoutEffect(() => {
    const { r, g, b } = new Color(color)
    live.screenGlow.value.set(r, g, b).multiplyScalar(power * scene.screen.strength)
    invalidate()
  }, [power, color, invalidate])
  return null
}

/** Draws as many pixels as the quality allows. */
function Resolution({ quality, onChange }: { quality: Quality; onChange: (ratio: number) => void }) {
  const { width, height } = useThree((state) => state.size)
  // It changes without a resize when the window moves to another screen.
  const [screenRatio, setScreenRatio] = useState(window.devicePixelRatio)
  useEffect(() => {
    // This only tells when the ratio stops being the current one, so each needs its own.
    const current = matchMedia(`(resolution: ${screenRatio}dppx)`)
    const update = () => setScreenRatio(window.devicePixelRatio)
    current.addEventListener('change', update)
    return () => current.removeEventListener('change', update)
  }, [screenRatio])
  const ratio = width && height ? pixelRatio(quality, width, height) : 1
  useLayoutEffect(() => onChange(ratio), [ratio])
  return null
}

/**
 * The sky, as a pane that fills the window's opening. As a background it would also shine through
 * the hairline gaps that rounding leaves between walls.
 */
function Sky({ map }: { map: Texture }) {
  const { y, z, outside } = scene.window
  const uniforms = useMemo(
    () => ({
      map: { value: map },
      tint: { value: new Vector3().fromArray(scene.sky.seen).multiplyScalar(scene.sky.range) },
      sun: { value: direction(scene.glow) },
    }),
    [map],
  )
  return (
    <mesh position={fromBlender([outside, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2])} rotation-y={-Math.PI / 2}>
      <planeGeometry args={[y[1] - y[0], z[1] - z[0]]} />
      <shaderMaterial uniforms={uniforms} vertexShader={skyVertexShader} fragmentShader={skyFragmentShader} />
    </mesh>
  )
}

const skyVertexShader = /* glsl */ `
varying vec3 vRay;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vRay = world.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const skyFragmentShader = /* glsl */ `
#include <common>
uniform sampler2D map;
uniform vec3 tint;
uniform vec3 sun;
varying vec3 vRay;
void main() {
  vec3 ray = normalize(vRay);
  vec3 color = texture2D(map, equirectUv(ray)).rgb * tint;
  // The disc itself is far too bright for the picture of the sky.
  color += vec3(130.0, 105.0, 66.0) * exp(-30000.0 * dot(ray - sun, ray - sun));
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

/** Stands where the scene says, picking the view that suits the window's shape. */
function Camera({ view }: { view?: View }) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const { width, height } = useThree((state) => state.size)
  const invalidate = useThree((state) => state.invalidate)
  const { position, target, fov, aspect }: View = view ?? (width < height ? scene.cameras.portrait : scene.cameras.landscape)
  useLayoutEffect(() => {
    camera.position.copy(fromBlender(position))
    camera.lookAt(fromBlender(target))
    camera.fov = fitFov({ position, target, fov, aspect }, width, height)
    camera.near = 0.05
    camera.far = 30
    camera.updateProjectionMatrix()
    invalidate()
  }, [camera, position, target, fov, aspect, width, height, invalidate])
  return null
}
