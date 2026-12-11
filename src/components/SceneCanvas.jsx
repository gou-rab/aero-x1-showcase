/*
 * SceneCanvas.jsx — renderer, lighting rig, camera choreography and the GSAP
 * ScrollTrigger binding for the scroll story.
 *
 * GSAP never touches three.js objects directly: a scrubbed timeline tweens a plain
 * `anim` object (camera orbit, height, distance, rim intensity, explode amount…),
 * and the <Director> reads it every frame and eases the camera, lights and the
 * shared `motion` ref that HardwareModel consumes. This keeps React out of the
 * hot path and makes Story ↔ Inspect transitions seamless.
 *
 * Realism: lighting and reflections come from real 360° HDR photographs
 * (Poly Haven, CC0, via @pmndrs/assets, lazy-loaded). In Inspect mode one of them
 * can also be shown as the background. Soft shadows, ambient occlusion (N8AO),
 * bloom on the LEDs and filmic tone mapping finish the image.
 */
import { Suspense, useEffect, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Environment, Grid, Lightformer, OrbitControls, PerformanceMonitor } from '@react-three/drei'
import { Bloom, EffectComposer, N8AO, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import * as THREE from 'three'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import HardwareModel from './HardwareModel'

gsap.registerPlugin(ScrollTrigger)

const TAU = Math.PI * 2

const STORY_START = {
  orbit: 0,
  height: 0.55,
  distance: 6.6,
  lookX: 0,
  lookY: 0.25,
  rim: 0.6,
  explode: 0,
  annotations: 0,
  float: 1,
}

function smoothstep(edge0, edge1, x) {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Builds the scrubbed master timeline. Positions are fractions of total scroll (0 → 1). */
function buildStoryTimeline(anim, trigger) {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const tl = gsap.timeline({
    defaults: { ease: 'power2.inOut' },
    scrollTrigger: {
      trigger,
      start: 'top top',
      end: 'bottom bottom',
      scrub: reduceMotion ? true : 1,
      invalidateOnRefresh: true,
    },
  })

  // Section 1 (0 – 0.20): hero reveal, idle levitation calms slightly.
  tl.to(anim, { float: 0.6, duration: 0.2, ease: 'none' }, 0)

  // Section 2 (0.20 – 0.45): 120° orbit, camera rises and tilts down, rim lights swell.
  tl.to(anim, { orbit: TAU / 3, height: 2.5, distance: 7.4, lookY: -0.1, rim: 3.4, duration: 0.25 }, 0.2)

  // Section 3 (0.45 – 0.75): exploded-view separation, camera pulls back to frame the stack.
  tl.to(anim, { explode: 1, distance: 12, height: 1.6, lookY: 0.32, duration: 0.27 }, 0.45)
  tl.to(anim, { orbit: 3.9, duration: 0.3, ease: 'sine.inOut' }, 0.45)

  // Section 4 (0.75 – 0.90): spec callouts draw in while the exploded stack drifts.
  tl.to(anim, { annotations: 1, duration: 0.04, ease: 'power1.out' }, 0.755)
  tl.to(anim, { orbit: 4.5, duration: 0.15, ease: 'none' }, 0.75)
  tl.to(anim, { annotations: 0, duration: 0.02, ease: 'power1.in' }, 0.88)

  // Section 5 (0.90 – 1.00): snap back together, face forward, slide aside for the CTA.
  tl.to(
    anim,
    {
      explode: 0,
      orbit: TAU,
      height: 0.45,
      distance: 8,
      lookX: -1.7,
      lookY: 0,
      rim: 1.4,
      float: 1,
      duration: 0.08,
      ease: 'power3.inOut',
    },
    0.9,
  )
  tl.set({}, {}, 1) // pad the timeline to exactly 1.0
  return tl
}

function Director({ anim, motion, modeRef, explodeTargetRef, inspectIntro, realRef, rimCyan, rimAmber }) {
  const { camera, size } = useThree()
  const lookAt = useRef(new THREE.Vector3(0, 0, 0))
  const desired = useRef(new THREE.Vector3())
  const desiredLook = useRef(new THREE.Vector3())
  const right = useRef(new THREE.Vector3())
  const wasInspect = useRef(false)

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    const a = anim.current
    const m = motion.current
    const inspect = modeRef.current === 'inspect'

    if (inspect !== wasInspect.current) {
      wasInspect.current = inspect
      inspectIntro.current = inspect ? 1.6 : 0
    }

    if (inspect) {
      // Ease out to a framing that fits the exploded stack, then hand over to OrbitControls.
      if (inspectIntro.current > 0) {
        inspectIntro.current -= dt
        const aspect = size.width / Math.max(size.height, 1)
        const fit = aspect < 1 ? THREE.MathUtils.clamp(1.1 / aspect, 1, 2.6) : 1
        desired.current.copy(camera.position).setY(0).normalize()
        if (desired.current.lengthSq() < 0.01) desired.current.set(0, 0, 1)
        // Frame tighter when assembled, wider when exploded.
        const reach = THREE.MathUtils.lerp(6.8, 11.5, explodeTargetRef.current)
        desired.current.multiplyScalar(reach * fit).setY(THREE.MathUtils.lerp(1.4, 1.9, explodeTargetRef.current) * fit)
        camera.position.lerp(desired.current, 1 - Math.exp(-5 * dt))
      }
      m.explode = THREE.MathUtils.damp(m.explode, explodeTargetRef.current, 5, dt)
      m.annotations = smoothstep(0.62, 0.95, m.explode)
      m.float = THREE.MathUtils.damp(m.float, 0.5, 3, dt)
      m.spin = THREE.MathUtils.damp(m.spin, 0, 2.5, dt)
    } else {
      m.explode = a.explode
      m.annotations = a.annotations
      m.float = a.float
      m.spin = THREE.MathUtils.damp(m.spin, 1 - smoothstep(0, 0.1, a.explode), 3, dt)

      // Fit the model on narrow / portrait screens.
      const aspect = size.width / Math.max(size.height, 1)
      const fit = aspect < 1 ? THREE.MathUtils.clamp(1.1 / aspect, 1, 2.6) : aspect < 1.3 ? 1.15 : 1
      const wide = aspect >= 1.1
      const radius = a.distance * fit
      desired.current.set(Math.sin(a.orbit) * radius, a.height * fit, Math.cos(a.orbit) * radius)

      // On wide screens the CTA sits left, so look left to push the model right.
      // On portrait screens the CTA sits at the bottom, so look down to lift the model.
      const ctaShift = Math.abs(a.lookX) / 1.7
      right.current.set(Math.cos(a.orbit), 0, -Math.sin(a.orbit))
      desiredLook.current
        .set(0, a.lookY - (wide ? 0 : ctaShift * 0.75 * fit), 0)
        .addScaledVector(right.current, wide ? a.lookX : 0)

      camera.position.x = THREE.MathUtils.damp(camera.position.x, desired.current.x, 4.5, dt)
      camera.position.y = THREE.MathUtils.damp(camera.position.y, desired.current.y, 4.5, dt)
      camera.position.z = THREE.MathUtils.damp(camera.position.z, desired.current.z, 4.5, dt)
      lookAt.current.lerp(desiredLook.current, 1 - Math.exp(-4.5 * dt))
      camera.lookAt(lookAt.current)
    }

    // Coloured rim lights suit the dark studio; in a real-world backdrop they stay subtle.
    const rim = inspect ? (realRef.current ? 0.35 : 2.2) : a.rim
    if (rimCyan.current) rimCyan.current.intensity = THREE.MathUtils.damp(rimCyan.current.intensity, rim * 2.2, 4, dt)
    if (rimAmber.current) rimAmber.current.intensity = THREE.MathUtils.damp(rimAmber.current.intensity, rim * 1.6, 4, dt)
  })

  return null
}

function ModelRig({ motion, finish, specs, modelUrl, htmlPortal }) {
  const compact = useThree((state) => state.size.width < 640)
  return (
    <HardwareModel
      motion={motion}
      finish={finish}
      specs={specs}
      modelUrl={modelUrl}
      compact={compact}
      htmlPortal={htmlPortal}
    />
  )
}

// Real 360° HDR photographs (Poly Haven, CC0), code-split so each loads only when used.
const HDRI_LOADERS = {
  studio: () => import('@pmndrs/assets/hdri/studio.exr.js'),
  hangar: () => import('@pmndrs/assets/hdri/warehouse.exr.js'),
  bridge: () => import('@pmndrs/assets/hdri/bridge.exr.js'),
  workshop: () => import('@pmndrs/assets/hdri/workshop.exr.js'),
}

function useHdri(id) {
  const [loaded, setLoaded] = useState({ id: null, url: null })
  useEffect(() => {
    let cancelled = false
    const load = HDRI_LOADERS[id]
    if (!load) return undefined
    load()
      .then((mod) => {
        if (!cancelled) setLoaded({ id, url: mod.default })
      })
      .catch((error) => console.warn('[AERO-X1] HDRI failed to load; using studio lighting.', error))
    return () => {
      cancelled = true
    }
  }, [id])
  return loaded.id === id ? loaded.url : null
}

/** Dark product-photography studio: a real studio HDRI plus softbox Lightformers. */
function StudioEnvironment({ hdri }) {
  return (
    <Environment key={hdri ? 'studio-hdri' : 'studio-plain'} files={hdri ?? undefined} resolution={256} frames={1} environmentIntensity={0.85}>
      {!hdri && <color attach="background" args={['#050507']} />}
      <Lightformer form="rect" intensity={3} position={[0, 6, 0]} scale={[10, 10, 1]} />
      <Lightformer form="rect" intensity={1.6} position={[-6, 1.5, 0]} scale={[3, 8, 1]} />
      <Lightformer form="rect" intensity={1.2} position={[6, 1, 2]} scale={[3, 8, 1]} />
      <Lightformer form="rect" intensity={0.8} position={[0, 0.5, 7]} scale={[8, 1.2, 1]} />
      <Lightformer form="ring" color="#38bdf8" intensity={4} position={[-4, 2, -6]} scale={2.5} />
      <Lightformer form="ring" color="#f59e0b" intensity={2.5} position={[5, -1, -6]} scale={2} />
      <Lightformer form="rect" color="#38bdf8" intensity={1.2} position={[0, -4, -3]} scale={[6, 0.4, 1]} />
    </Environment>
  )
}

/** Picks studio lighting or a real-world photographic backdrop. */
function SceneEnvironment({ backdropId }) {
  const real = backdropId !== 'studio'
  const studioHdri = useHdri('studio')
  const backdropHdri = useHdri(real ? backdropId : 'studio')
  const plain = <StudioEnvironment hdri={null} />

  if (real && backdropHdri) {
    return (
      <Suspense fallback={plain}>
        <Environment
          key={backdropId}
          files={backdropHdri}
          background
          backgroundBlurriness={0.18}
          backgroundIntensity={0.95}
          environmentIntensity={1.1}
        />
      </Suspense>
    )
  }
  return <Suspense fallback={plain}>{studioHdri ? <StudioEnvironment hdri={studioHdri} /> : plain}</Suspense>
}

/** Post-processing: ambient occlusion, bloom on emissive LEDs, filmic tone mapping. */
function Effects({ quality }) {
  if (quality === 'low') {
    return (
      <EffectComposer multisampling={0} enableNormalPass={false}>
        <Bloom mipmapBlur intensity={0.3} luminanceThreshold={1.5} luminanceSmoothing={0.25} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>
    )
  }
  return (
    <EffectComposer multisampling={quality === 'high' ? 4 : 0} enableNormalPass={false}>
      <N8AO
        halfRes
        aoRadius={0.45}
        distanceFalloff={0.5}
        intensity={2.2}
        quality={quality === 'high' ? 'medium' : 'performance'}
      />
      <Bloom mipmapBlur intensity={0.35} luminanceThreshold={1.5} luminanceSmoothing={0.25} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  )
}

export default function SceneCanvas({ storyRef, mode, explodeTarget, finish, specs, modelUrl, backdrop = 'hangar' }) {
  const anim = useRef({ ...STORY_START })
  const motion = useRef({ explode: 0, annotations: 0, float: 1, spin: 1 })
  const modeRef = useRef(mode)
  const explodeTargetRef = useRef(explodeTarget)
  const rimCyan = useRef(null)
  const rimAmber = useRef(null)
  const inspectIntro = useRef(0)
  const calloutLayer = useRef(null)
  const [dpr, setDpr] = useState([1, 2])
  const [quality, setQuality] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'medium' : 'high',
  )
  const [autoRotate, setAutoRotate] = useState(true)

  // Real-world photo backdrops appear in Inspect mode; the story stays in the dark studio.
  const backdropId = mode === 'inspect' ? backdrop : 'studio'
  const realBackdrop = backdropId !== 'studio'
  const realRef = useRef(realBackdrop)
  realRef.current = realBackdrop

  modeRef.current = mode
  explodeTargetRef.current = explodeTarget

  // GSAP ScrollTrigger binding: scroll progress over the 500vh story → anim values.
  useEffect(() => {
    const trigger = storyRef.current
    if (!trigger) return undefined
    const ctx = gsap.context(() => {
      buildStoryTimeline(anim.current, trigger)
    })
    return () => ctx.revert()
  }, [storyRef])

  // When returning to story mode, re-measure the (possibly re-enabled) scroll area.
  useEffect(() => {
    if (mode === 'inspect') setAutoRotate(true)
    if (mode === 'story') {
      const id = requestAnimationFrame(() => ScrollTrigger.refresh())
      return () => cancelAnimationFrame(id)
    }
    return undefined
  }, [mode])

  return (
    <div
      className="fixed inset-0 z-0"
      style={{ touchAction: mode === 'inspect' ? 'none' : 'auto' }}
      aria-label="Interactive 3D model of the AERO-X1 drone"
      role="img"
    >
      <Canvas
        dpr={dpr}
        shadows="percentage"
        camera={{ position: [0, 0.55, 6.6], fov: 35, near: 0.1, far: 100 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => {
          gl.toneMappingExposure = 1.05
        }}
        style={{ touchAction: mode === 'inspect' ? 'none' : 'auto' }}
      >
        <PerformanceMonitor
          onDecline={() => {
            setDpr(1)
            setQuality('low')
          }}
          onIncline={() => setDpr([1, 2])}
        />
        {!realBackdrop && <color attach="background" args={['#09090b']} />}
        {!realBackdrop && <fog attach="fog" args={['#09090b', 14, 30]} />}

        <ambientLight intensity={0.12} />
        <directionalLight
          position={[3, 7, 5]}
          intensity={realBackdrop ? 0.7 : 1.2}
          castShadow
          shadow-mapSize={[1024, 1024]}
          shadow-bias={-0.0004}
          shadow-normalBias={0.02}
          shadow-radius={6}
          shadow-camera-left={-4.5}
          shadow-camera-right={4.5}
          shadow-camera-top={4.5}
          shadow-camera-bottom={-4.5}
          shadow-camera-near={1}
          shadow-camera-far={22}
        />
        <directionalLight ref={rimCyan} position={[-5, 2.5, -4]} intensity={1.2} color="#38bdf8" />
        <directionalLight ref={rimAmber} position={[5, 1, -4.5]} intensity={0.9} color="#f59e0b" />
        <SceneEnvironment backdropId={backdropId} />

        <ModelRig motion={motion} finish={finish} specs={specs} modelUrl={modelUrl} htmlPortal={calloutLayer} />

        {!realBackdrop && (
          <mesh position={[0, -2.79, 0]} rotation-x={-Math.PI / 2} receiveShadow>
            <planeGeometry args={[30, 30]} />
            <shadowMaterial transparent opacity={0.45} />
          </mesh>
        )}

        {!realBackdrop && (
        <Grid
          position={[0, -2.8, 0]}
          args={[40, 40]}
          cellSize={0.5}
          cellThickness={0.6}
          cellColor="#1c1c21"
          sectionSize={2.5}
          sectionThickness={1}
          sectionColor="#0e4a5f"
          fadeDistance={24}
          fadeStrength={1.6}
          infiniteGrid
        />
        )}

        <Director
          anim={anim}
          motion={motion}
          modeRef={modeRef}
          explodeTargetRef={explodeTargetRef}
          inspectIntro={inspectIntro}
          realRef={realRef}
          rimCyan={rimCyan}
          rimAmber={rimAmber}
        />

        {mode === 'inspect' && (
          <OrbitControls
            makeDefault
            target={[0, 0.25, 0]}
            enableDamping
            autoRotate={autoRotate}
            autoRotateSpeed={0.7}
            onStart={() => {
              inspectIntro.current = 0
              setAutoRotate(false)
            }}
            dampingFactor={0.08}
            enablePan={false}
            minDistance={3.6}
            maxDistance={16}
            minPolarAngle={0.15}
            maxPolarAngle={Math.PI - 0.15}
          />
        )}

        <Effects quality={quality} />
      </Canvas>
      {/* Layer that hosts the drei <Html> spec callouts */}
      <div ref={calloutLayer} className="pointer-events-none absolute inset-0 overflow-hidden" />
    </div>
  )
}
