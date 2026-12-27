import { Canvas, useThree } from '@react-three/fiber'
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
  AgXToneMapping,
  HalfFloatType,
  PCFShadowMap,
  Vector3,
  type DirectionalLight,
  type PerspectiveCamera,
  type Texture,
} from 'three'
import type { Profile } from './files'
import { direction, fromBlender } from './lighting'
import { loadRoom, type LoadedRoom, type RoomModule } from './loadRoom'
import scene from './scene.json'

/** Where to look from: metres in Blender's axes, and the vertical field of view in degrees. */
export interface View {
  position: number[]
  target: number[]
  fov: number
}

/** What a module's browser code in parts/ is given. */
export interface PartProps {
  module: RoomModule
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
  /** The complete room has been drawn. */
  onReady?: () => void
  /** The room can't be shown, or stopped working. */
  onError?: (error: unknown) => void
}

/**
 * The 3D room. Import it on demand: it brings three.js and every room file with it. It draws
 * nothing until all of it can be drawn, and releases everything when it unmounts.
 */
export default function Room({ profile, view, onReady, onError }: Props) {
  const [shown, setShown] = useState(false)
  return (
    <Boundary onError={onError}>
      <Canvas
        aria-hidden
        style={{ opacity: shown ? 1 : 0, transition: 'opacity 600ms ease-out' }}
        dpr={[1, profile === 'phone' ? 2 : 1.5]}
        frameloop="demand"
        shadows={{ type: PCFShadowMap }}
        gl={{
          powerPreference: 'high-performance',
          // Blend in linear light and tone map last, so the bright window shows through the curtain
          // the way it would in a camera.
          outputBufferType: HalfFloatType,
          toneMapping: AgXToneMapping,
          toneMappingExposure: scene.exposure,
        }}
      >
        <Contents
          profile={profile}
          view={view}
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

function Contents({ profile, view, onReady, onError }: Props) {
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
      loading.dispose()
    }
  }, [gl, profile])

  return (
    <>
      <Camera view={view} />
      {room && <Furnished room={room} onReady={() => !failed.current && callbacks.current.onReady?.()} onError={fail} />}
    </>
  )
}

/** The room once every file has arrived. */
function Furnished({ room, onReady, onError }: { room: LoadedRoom } & Required<Pick<Props, 'onReady' | 'onError'>>) {
  const { gl, scene: world, camera, invalidate } = useThree()

  useEffect(() => {
    world.environment = room.reflections
    world.environmentIntensity = scene.probe.range
    let open = true
    // Compile first, without blocking the page, so the first frame is complete and on time.
    gl.compileAsync(world, camera).then(() => {
      if (!open) return
      invalidate()
      requestAnimationFrame(() => requestAnimationFrame(() => open && onReady()))
    }, onError)
    return () => {
      open = false
      world.environment = null
    }
  }, [room, gl, world, camera, invalidate])

  return (
    <>
      <Sun />
      <Sky map={room.sky} />
      {room.modules.map((module) => {
        const Part = parts[module.name]
        return (
          <group key={module.name}>
            {/* loadRoom frees these, so React Three Fiber mustn't. */}
            <primitive object={module.object} dispose={null} />
            {Part && <Part module={module} />}
          </group>
        )
      })}
    </>
  )
}

/** Direct sunlight, the one light that isn't baked. */
function Sun() {
  const light = useRef<DirectionalLight>(null)
  const { position, target } = useMemo(() => {
    const target = fromBlender([0, 0.7, 0.8])
    return { target, position: direction(scene.sun).multiplyScalar(4).add(target) }
  }, [])
  useLayoutEffect(() => {
    light.current!.target.position.copy(target)
    light.current!.target.updateMatrixWorld()
  }, [target])
  return (
    <directionalLight
      ref={light}
      position={position}
      color={scene.sun.color as [number, number, number]}
      intensity={scene.sun.strength * scene.sun.throughCurtain}
      castShadow
      shadow-mapSize={[2048, 2048]}
      shadow-bias={-0.0004}
      shadow-normalBias={0.01}
      shadow-radius={5}
    >
      <orthographicCamera attach="shadow-camera" args={[-1.6, 1.6, 1.1, -1.1, 0.5, 8]} />
    </directionalLight>
  )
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
varying vec3 vRay;
void main() {
  gl_FragColor = vec4(texture2D(map, equirectUv(normalize(vRay))).rgb * tint, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

/** Stands where the scene says, picking the view that suits the window's shape. */
function Camera({ view }: { view?: View }) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const { width, height } = useThree((state) => state.size)
  const invalidate = useThree((state) => state.invalidate)
  const { position, target, fov } = view ?? (width < height ? scene.cameras.portrait : scene.cameras.landscape)
  useLayoutEffect(() => {
    camera.position.copy(fromBlender(position))
    camera.lookAt(fromBlender(target))
    camera.fov = fov
    camera.near = 0.05
    camera.far = 30
    camera.updateProjectionMatrix()
    invalidate()
  }, [camera, position, target, fov, width, height, invalidate])
  return null
}
