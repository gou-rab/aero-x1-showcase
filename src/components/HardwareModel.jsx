/*
 * HardwareModel.jsx — the AERO-X1 centerpiece.
 *
 * Two interchangeable implementations share one interface:
 *   <HardwareModel motion={ref} finish={finishObj} specs={[...]} modelUrl={url?} compact={bool} htmlPortal={domRef} />
 *
 *   motion.current = { explode: 0..1, annotations: 0..1, float: 0..1 }
 *   is written every frame by SceneCanvas (scroll story or inspect slider) and only
 *   *read* here, so the model never re-renders React while animating.
 *
 * ── Swapping in your own .glb ──────────────────────────────────────────────────
 * 1. Export your model (Blender → glTF 2.0 binary) at roughly 4 units across, centred
 *    on the origin, facing +Z.
 * 2. Make the explodable sub-assemblies direct children of the scene root and give
 *    them these object names (see GLB_NODE_MAP below):
 *        Lidar, ShellTop, Optics, ComputeCore, Battery, ShellBottom
 *    Name any material that should follow the finish customizer with "Chassis" in it
 *    (e.g. "Chassis_Aluminium").
 * 3. Compress it: npx gltf-transform optimize in.glb aero-x1.glb --compress draco
 * 4. Either drop it in /public and set VITE_MODEL_URL=/aero-x1.glb, or upload it to a
 *    public Supabase Storage bucket and set VITE_MODEL_URL to its public URL:
 *        https://<ref>.supabase.co/storage/v1/object/public/models/aero-x1.glb
 *    Draco decoding uses drei's hosted decoder automatically (useGLTF(url, true)).
 * If the file fails to load, the procedural model below is rendered instead.
 */
import { Component, Suspense, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html, RoundedBox, useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import {
  batteryLabelTexture,
  brushedMetalTexture,
  carbonFiberTexture,
  etchTexture,
  pcbTexture,
} from '../lib/proceduralTextures'

const CYAN = '#38bdf8'
const AMBER = '#f59e0b'

// Exploded-view choreography: local offsets at full explode + a stagger delay.
export const EXPLODE_LAYOUT = {
  lidar: { offset: [0, 1.95, 0], delay: 0 },
  topShell: { offset: [0, 1.2, 0], delay: 0.04 },
  optics: { offset: [0, 0.04, 1.25], delay: 0.14 },
  core: { offset: [0, 0.32, 0], delay: 0.2 },
  battery: { offset: [0, -0.95, -0.1], delay: 0.16 },
  bottomShell: { offset: [0, -1.9, 0], delay: 0.06 },
}
const ARM_PUSH = 0.55
const ARM_DELAY = 0.26
const MAX_DELAY = 0.3

// Object names expected in a custom .glb → keys of EXPLODE_LAYOUT.
export const GLB_NODE_MAP = {
  Lidar: 'lidar',
  ShellTop: 'topShell',
  Optics: 'optics',
  ComputeCore: 'core',
  Battery: 'battery',
  ShellBottom: 'bottomShell',
}

const CALLOUT_LAYOUT = {
  lidar: { side: 'right', dy: 26 },
  core: { side: 'left', dy: -10 },
  battery: { side: 'right', dy: 34 },
}

function staged(explode, delay) {
  const t = THREE.MathUtils.clamp((explode - delay) / (1 - MAX_DELAY), 0, 1)
  return t * t * (3 - 2 * t)
}

function smoothstep(edge0, edge1, x) {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

// ── Geometry helpers ──────────────────────────────────────────────────────────

function roundedRectPath(path, w, d, r) {
  const x = -w / 2
  const y = -d / 2
  path.moveTo(x + r, y)
  path.lineTo(x + w - r, y)
  path.quadraticCurveTo(x + w, y, x + w, y + r)
  path.lineTo(x + w, y + d - r)
  path.quadraticCurveTo(x + w, y + d, x + w - r, y + d)
  path.lineTo(x + r, y + d)
  path.quadraticCurveTo(x, y + d, x, y + d - r)
  path.lineTo(x, y + r)
  path.quadraticCurveTo(x, y, x + r, y)
  return path
}

// Extrudes a 2D footprint upward along +Y, with beveled edges.
function extrudeUp(shape, depth, bevel = 0.02) {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 20,
  })
  geometry.rotateX(-Math.PI / 2)
  geometry.computeVertexNormals()
  return geometry
}

function plateGeometry({ w, r, depth, holeRadius = 0 }) {
  const shape = roundedRectPath(new THREE.Shape(), w, w, r)
  if (holeRadius > 0) {
    const hole = new THREE.Path()
    hole.absarc(0, 0, holeRadius, 0, Math.PI * 2, true)
    shape.holes.push(hole)
  }
  return extrudeUp(shape, depth)
}

function ringGeometry({ w, r, wall, depth, bevel = 0.015 }) {
  const shape = roundedRectPath(new THREE.Shape(), w, w, r)
  const inner = roundedRectPath(new THREE.Path(), w - wall * 2, w - wall * 2, Math.max(r - wall, 0.01))
  shape.holes.push(inner)
  return extrudeUp(shape, depth, bevel)
}

// Tapered, rounded propeller blade lying along +X (root at the hub).
function bladeGeometry() {
  const s = new THREE.Shape()
  s.moveTo(0.04, -0.03)
  s.bezierCurveTo(0.18, -0.05, 0.34, -0.035, 0.43, -0.012)
  s.quadraticCurveTo(0.455, 0, 0.43, 0.014)
  s.bezierCurveTo(0.33, 0.03, 0.18, 0.04, 0.04, 0.026)
  s.quadraticCurveTo(0.02, 0, 0.04, -0.03)
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.006,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 16,
  })
  g.rotateX(-Math.PI / 2)
  g.computeVertexNormals()
  return g
}

// ── Materials ─────────────────────────────────────────────────────────────────

function useMaterials(finish) {
  const materials = useMemo(() => {
    const brushed = brushedMetalTexture()
    const carbon = carbonFiberTexture()
    const etch = etchTexture()
    return {
      // Machined, anodised shell: brushed streaks drive roughness and micro-bump.
      chassis: new THREE.MeshPhysicalMaterial({
        color: finish.color,
        metalness: finish.metalness,
        roughness: finish.roughness,
        roughnessMap: brushed,
        bumpMap: brushed,
        bumpScale: 0.1,
        anisotropy: 0.4,
        clearcoat: finish.clearcoat,
        clearcoatRoughness: finish.clearcoatRoughness,
        envMapIntensity: 1.15,
      }),
      gunmetal: new THREE.MeshPhysicalMaterial({
        color: '#2b2c31',
        metalness: 0.92,
        roughness: 0.42,
        roughnessMap: brushed,
        bumpMap: brushed,
        bumpScale: 0.08,
        anisotropy: 0.3,
        clearcoat: 0.3,
        clearcoatRoughness: 0.35,
      }),
      carbon: new THREE.MeshPhysicalMaterial({
        map: carbon,
        bumpMap: carbon,
        bumpScale: 0.5,
        metalness: 0.25,
        roughness: 0.38,
        clearcoat: 1,
        clearcoatRoughness: 0.06,
      }),
      polymer: new THREE.MeshPhysicalMaterial({
        color: '#121316',
        metalness: 0.05,
        roughness: 0.58,
        clearcoat: 0.25,
        clearcoatRoughness: 0.5,
      }),
      rubber: new THREE.MeshStandardMaterial({ color: '#0a0a0b', metalness: 0, roughness: 0.92 }),
      copper: new THREE.MeshStandardMaterial({ color: '#b8723a', metalness: 1, roughness: 0.3 }),
      chrome: new THREE.MeshStandardMaterial({ color: '#d4d4d8', metalness: 1, roughness: 0.12 }),
      pcb: new THREE.MeshStandardMaterial({ map: pcbTexture(), metalness: 0.15, roughness: 0.42 }),
      chip: new THREE.MeshStandardMaterial({ color: '#0c0c0f', metalness: 0.35, roughness: 0.32 }),
      gold: new THREE.MeshStandardMaterial({ color: '#d6a73a', metalness: 1, roughness: 0.22 }),
      label: new THREE.MeshStandardMaterial({ map: batteryLabelTexture(), metalness: 0.05, roughness: 0.55 }),
      etch: new THREE.MeshStandardMaterial({
        map: etch,
        color: '#2a2b30',
        transparent: true,
        opacity: 0.55,
        metalness: 0.6,
        roughness: 0.75,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
      // Real refraction for the LiDAR dome.
      glass: new THREE.MeshPhysicalMaterial({
        color: '#ffffff',
        metalness: 0,
        roughness: 0.04,
        transmission: 1,
        thickness: 0.05,
        ior: 1.5,
        clearcoat: 1,
        clearcoatRoughness: 0.02,
        attenuationColor: new THREE.Color('#bfe7ff'),
        attenuationDistance: 1.2,
      }),
      lens: new THREE.MeshPhysicalMaterial({
        color: '#05070a',
        metalness: 0.2,
        roughness: 0.02,
        clearcoat: 1,
        iridescence: 1,
        iridescenceIOR: 1.6,
      }),
      // LEDs: values above 1 feed the bloom pass, like a real light source.
      cyan: new THREE.MeshBasicMaterial({ color: new THREE.Color(CYAN).multiplyScalar(2.2), toneMapped: false }),
      amber: new THREE.MeshBasicMaterial({ color: new THREE.Color(AMBER).multiplyScalar(2), toneMapped: false }),
      seam: new THREE.MeshBasicMaterial({ color: new THREE.Color(CYAN).multiplyScalar(1.15), toneMapped: false }),
      propBlur: new THREE.MeshBasicMaterial({
        color: '#a1a1aa',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    }
    // Created once; finish changes are eased in useFrame instead of rebuilding.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials])
  return materials
}

const tmpColor = new THREE.Color()

function easeFinish(material, finish, delta) {
  const k = 1 - Math.exp(-5 * delta)
  tmpColor.set(finish.color)
  material.color.lerp(tmpColor, k)
  material.metalness += (finish.metalness - material.metalness) * k
  material.roughness += (finish.roughness - material.roughness) * k
  if ('clearcoat' in material) {
    material.clearcoat += (finish.clearcoat - material.clearcoat) * k
    material.clearcoatRoughness += (finish.clearcoatRoughness - material.clearcoatRoughness) * k
  }
}

// ── Spec callout (drei <Html>) ────────────────────────────────────────────────

function SpecCallout({ spec, motion, compact, portal }) {
  const layout = CALLOUT_LAYOUT[spec.anchor] ?? { side: 'right', dy: 0 }
  const rootRef = useRef(null)
  const lineRef = useRef(null)
  const cardRef = useRef(null)

  const reach = compact ? 34 : 92
  const dx = layout.side === 'right' ? reach : -reach
  const dy = compact ? layout.dy * 0.6 : layout.dy
  const elbowX = dx * 0.45
  const lineLength = Math.hypot(elbowX, dy) + Math.abs(dx - elbowX)

  useFrame(() => {
    const v = motion.current.annotations
    if (rootRef.current) {
      rootRef.current.style.opacity = v > 0.001 ? '1' : '0'
      rootRef.current.style.visibility = v > 0.001 ? 'visible' : 'hidden'
    }
    if (lineRef.current) lineRef.current.style.strokeDashoffset = `${lineLength * (1 - smoothstep(0, 0.55, v))}`
    if (cardRef.current) {
      const c = smoothstep(0.35, 1, v)
      cardRef.current.style.opacity = `${c}`
      cardRef.current.style.translate = `${(1 - c) * (layout.side === 'right' ? -10 : 10)}px 0`
    }
  })

  return (
    // A stable `portal` target keeps drei from re-mounting the HTML root when R3F's
    // event layer connects after the first frame.
    <Html portal={portal} zIndexRange={[30, 10]} wrapperClass={`callout-anchor callout-anchor--${spec.anchor}`} style={{ pointerEvents: "none" }}>
      <div ref={rootRef} className="callout" style={{ opacity: 0, visibility: 'hidden' }}>
        <span className="callout-dot" />
        <svg className="callout-line" width="1" height="1" aria-hidden="true">
          <polyline
            ref={lineRef}
            points={`0,0 ${elbowX},${dy} ${dx},${dy}`}
            style={{ strokeDasharray: lineLength, strokeDashoffset: lineLength }}
          />
        </svg>
        <div
          ref={cardRef}
          className={`callout-card ${compact ? 'callout-card--compact' : ''}`}
          style={{
            left: dx,
            top: dy,
            transform: layout.side === 'right' ? 'translate(8px, -50%)' : 'translate(calc(-100% - 8px), -50%)',
            opacity: 0,
          }}
        >
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-sky-300/80">
              {spec.metric_label}
            </span>
            <span className="font-mono text-sm font-semibold text-amber-300">{spec.metric_value}</span>
          </div>
          <p className="mt-1.5 font-display text-[15px] font-semibold leading-tight text-zinc-50">{spec.title}</p>
          {!compact && <p className="mt-1 text-[12px] leading-snug text-zinc-400">{spec.description}</p>}
        </div>
      </div>
    </Html>
  )
}

// ── Procedural AERO-X1 ────────────────────────────────────────────────────────

const ARM_ANGLES = [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4]
const NO_SHADOW = new Set(['cyan', 'amber', 'seam', 'propBlur', 'etch', 'glass'])

function Screw({ position, materials }) {
  return (
    <group position={position}>
      <mesh material={materials.gunmetal}>
        <cylinderGeometry args={[0.028, 0.03, 0.012, 20]} />
      </mesh>
      <mesh position={[0, 0.004, 0]} material={materials.rubber}>
        <cylinderGeometry args={[0.012, 0.012, 0.008, 6]} />
      </mesh>
    </group>
  )
}

function Arm({ angle, materials, blade, armRef, propRef }) {
  const front = Math.sin(angle) > 0 // +Z is the nose
  return (
    <group ref={armRef} userData={{ angle }}>
      <group rotation-y={-angle}>
        {/* carbon-fibre tube with machined clamps */}
        <mesh position={[1.52, 0, 0]} rotation-z={Math.PI / 2} material={materials.carbon}>
          <cylinderGeometry args={[0.042, 0.042, 1.04, 24]} />
        </mesh>
        {[1.06, 1.94].map((x) => (
          <mesh key={x} position={[x, 0, 0]} rotation-z={Math.PI / 2} material={materials.chassis}>
            <cylinderGeometry args={[0.058, 0.058, 0.08, 24]} />
          </mesh>
        ))}
        <mesh position={[1.52, -0.05, 0]} material={materials.rubber}>
          <boxGeometry args={[0.5, 0.012, 0.02]} />
        </mesh>

        {/* brushless motor */}
        <group position={[2.05, 0, 0]}>
          <mesh position={[0, 0.05, 0]} material={materials.chassis}>
            <cylinderGeometry args={[0.165, 0.17, 0.028, 40]} />
          </mesh>
          <mesh position={[0, 0.1, 0]} material={materials.copper}>
            <cylinderGeometry args={[0.128, 0.128, 0.07, 36]} />
          </mesh>
          {Array.from({ length: 14 }, (_, i) => (i / 14) * Math.PI * 2).map((a) => (
            <mesh key={a} position={[Math.cos(a) * 0.129, 0.1, Math.sin(a) * 0.129]} rotation-y={-a} material={materials.rubber}>
              <boxGeometry args={[0.006, 0.072, 0.012]} />
            </mesh>
          ))}
          <mesh position={[0, 0.17, 0]} material={materials.gunmetal}>
            <cylinderGeometry args={[0.15, 0.155, 0.075, 40]} />
          </mesh>
          {Array.from({ length: 6 }, (_, i) => (i / 6) * Math.PI * 2).map((a) => (
            <mesh key={a} position={[Math.cos(a) * 0.09, 0.209, Math.sin(a) * 0.09]} rotation-y={-a} material={materials.rubber}>
              <boxGeometry args={[0.07, 0.004, 0.025]} />
            </mesh>
          ))}
          <mesh position={[0, -0.045, 0]} material={front ? materials.cyan : materials.amber}>
            <sphereGeometry args={[0.028, 16, 16]} />
          </mesh>

          {/* folding propeller */}
          <group ref={propRef} position={[0, 0.235, 0]}>
            <mesh material={materials.gunmetal}>
              <cylinderGeometry args={[0.045, 0.05, 0.04, 24]} />
            </mesh>
            <mesh position={[0, 0.03, 0]} material={materials.chrome}>
              <cylinderGeometry args={[0.018, 0.024, 0.025, 6]} />
            </mesh>
            {[0, Math.PI].map((r) => (
              <group key={r} rotation-y={r}>
                <mesh geometry={blade} rotation-x={0.2} material={materials.polymer} />
              </group>
            ))}
          </group>
          <mesh position={[0, 0.24, 0]} rotation-x={-Math.PI / 2} material={materials.propBlur}>
            <ringGeometry args={[0.06, 0.45, 48]} />
          </mesh>

          {/* prop guard */}
          <mesh position={[0, 0.235, 0]} rotation-x={Math.PI / 2} material={materials.chassis}>
            <torusGeometry args={[0.52, 0.016, 12, 72]} />
          </mesh>
          {[0.6, 2.2, 3.8, 5.4].map((a) => (
            <mesh key={a} position={[Math.cos(a) * 0.345, 0.19, Math.sin(a) * 0.345]} rotation-y={-a} rotation-z={0.25} material={materials.chassis}>
              <boxGeometry args={[0.36, 0.012, 0.018]} />
            </mesh>
          ))}
        </group>
      </group>
    </group>
  )
}

function ProceduralHardware({ motion, finish, specs, compact, htmlPortal }) {
  const materials = useMaterials(finish)
  const finishRef = useRef(finish)
  finishRef.current = finish

  const root = useRef(null)
  const parts = {
    lidar: useRef(null),
    topShell: useRef(null),
    optics: useRef(null),
    core: useRef(null),
    battery: useRef(null),
    bottomShell: useRef(null),
  }
  const lidarSpinner = useRef(null)
  const armRefs = useRef([])
  const propRefs = useRef([])

  const geo = useMemo(
    () => ({
      topPlate: plateGeometry({ w: 2.0, r: 0.45, depth: 0.06, holeRadius: 0.36 }),
      bottomPlate: plateGeometry({ w: 2.0, r: 0.45, depth: 0.06 }),
      skirt: ringGeometry({ w: 2.0, r: 0.45, wall: 0.06, depth: 0.26 }),
      frame: ringGeometry({ w: 2.0, r: 0.45, wall: 0.1, depth: 0.22, bevel: 0.01 }),
      seam: ringGeometry({ w: 2.024, r: 0.46, wall: 0.016, depth: 0.008, bevel: 0 }),
      blade: bladeGeometry(),
    }),
    [],
  )
  useEffect(() => () => Object.values(geo).forEach((g) => g.dispose()), [geo])

  // Solid parts cast and receive soft shadows; lights, glass and decals do not.
  useEffect(() => {
    const skip = new Set([...NO_SHADOW].map((k) => materials[k]))
    root.current?.traverse((obj) => {
      if (obj.isMesh && !skip.has(obj.material)) {
        obj.castShadow = true
        obj.receiveShadow = true
      }
    })
  }, [materials])

  const specByAnchor = useMemo(() => new Map(specs.map((s) => [s.anchor, s])), [specs])

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05)
    const { explode, float, spin = 0 } = motion.current
    const t = state.clock.elapsedTime

    if (root.current) {
      root.current.position.y = Math.sin(t * 1.1) * 0.07 * float
      root.current.rotation.z = Math.sin(t * 0.7) * 0.025 * float
      root.current.rotation.x = Math.cos(t * 0.55) * 0.018 * float
    }

    for (const [key, ref] of Object.entries(parts)) {
      const obj = ref.current
      if (!obj) continue
      const { offset, delay } = EXPLODE_LAYOUT[key]
      const p = staged(explode, delay)
      obj.position.set(offset[0] * p, offset[1] * p, offset[2] * p)
    }

    const armP = staged(explode, ARM_DELAY)
    armRefs.current.forEach((arm) => {
      if (!arm) return
      const a = arm.userData.angle
      arm.position.set(Math.cos(a) * ARM_PUSH * armP, 0.04 * armP, Math.sin(a) * ARM_PUSH * armP)
    })

    // Props spin up while hovering and come to rest when the drone is opened up.
    const speed = spin * 34 * dt
    propRefs.current.forEach((prop, i) => {
      if (prop) prop.rotation.y += i % 2 === 0 ? speed : -speed
    })
    materials.propBlur.opacity = 0.09 * spin
    if (lidarSpinner.current) lidarSpinner.current.rotation.y += dt * 2.4

    easeFinish(materials.chassis, finishRef.current, dt)
  })

  const calloutFor = (anchor) => {
    const spec = specByAnchor.get(anchor)
    return spec ? <SpecCallout spec={spec} motion={motion} compact={compact} portal={htmlPortal} /> : null
  }

  const corners = [
    [-0.78, -0.78],
    [0.78, -0.78],
    [-0.78, 0.78],
    [0.78, 0.78],
  ]

  return (
    <group ref={root} dispose={null}>
      {/* ── Central frame + arms (stays put, arms push outward) ── */}
      <group name="Frame">
        <mesh geometry={geo.frame} position={[0, -0.11, 0]} material={materials.gunmetal} />
        <mesh geometry={geo.seam} position={[0, -0.004, 0]} material={materials.seam} />
        {ARM_ANGLES.map((angle, i) => (
          <Arm
            key={angle}
            angle={angle}
            materials={materials}
            blade={geo.blade}
            armRef={(el) => {
              armRefs.current[i] = el
            }}
            propRef={(el) => {
              propRefs.current[i] = el
            }}
          />
        ))}
      </group>

      {/* ── Top shell ── */}
      <group ref={parts.topShell} name="ShellTop">
        <mesh geometry={geo.skirt} position={[0, 0.12, 0]} material={materials.chassis} />
        <mesh geometry={geo.topPlate} position={[0, 0.38, 0]} material={materials.chassis} />
        <mesh position={[0, 0.4625, -0.6]} rotation-x={-Math.PI / 2} material={materials.etch}>
          <planeGeometry args={[0.8, 0.4]} />
        </mesh>
        {[-0.3, -0.18, -0.06, 0.06, 0.18, 0.3].map((x) => (
          <mesh key={x} position={[x, 0.463, 0.66]} material={materials.rubber}>
            <boxGeometry args={[0.07, 0.008, 0.3]} />
          </mesh>
        ))}
        {corners.map(([x, z]) => (
          <Screw key={`t${x}${z}`} position={[x, 0.466, z]} materials={materials} />
        ))}
        <mesh position={[0.62, 0.463, -0.86]} material={materials.cyan}>
          <boxGeometry args={[0.1, 0.006, 0.014]} />
        </mesh>
      </group>

      {/* ── LiDAR dome ── */}
      <group ref={parts.lidar} name="Lidar">
        <mesh position={[0, 0.5, 0]} material={materials.gunmetal}>
          <cylinderGeometry args={[0.34, 0.35, 0.1, 64]} />
        </mesh>
        <mesh position={[0, 0.552, 0]} rotation-x={Math.PI / 2} material={materials.rubber}>
          <torusGeometry args={[0.324, 0.009, 8, 64]} />
        </mesh>
        <group ref={lidarSpinner} position={[0, 0.55, 0]}>
          <mesh position={[0, 0.09, 0]} material={materials.chip}>
            <cylinderGeometry args={[0.12, 0.13, 0.18, 40]} />
          </mesh>
          <mesh position={[0, 0.1, 0.123]} material={materials.lens}>
            <boxGeometry args={[0.09, 0.06, 0.012]} />
          </mesh>
          <mesh position={[0, 0.1, 0.13]} material={materials.cyan}>
            <boxGeometry args={[0.06, 0.008, 0.004]} />
          </mesh>
          <mesh position={[0, 0.1, -0.123]} material={materials.lens}>
            <boxGeometry args={[0.06, 0.06, 0.012]} />
          </mesh>
          <mesh position={[0, 0.19, 0]} material={materials.chassis}>
            <cylinderGeometry args={[0.08, 0.12, 0.03, 40]} />
          </mesh>
        </group>
        <mesh position={[0, 0.55, 0]} material={materials.glass}>
          <sphereGeometry args={[0.32, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </mesh>
        <group position={[0.32, 0.78, 0]}>{calloutFor('lidar')}</group>
      </group>

      {/* ── Front optics module ── */}
      <group ref={parts.optics} name="Optics">
        <RoundedBox args={[0.56, 0.22, 0.16]} radius={0.04} smoothness={4} position={[0, 0, 1.02]} material={materials.gunmetal} />
        <mesh position={[0, 0, 1.12]} rotation-x={Math.PI / 2} material={materials.chassis}>
          <cylinderGeometry args={[0.095, 0.1, 0.06, 48]} />
        </mesh>
        <mesh position={[0, 0, 1.15]} rotation-x={Math.PI / 2} material={materials.rubber}>
          <cylinderGeometry args={[0.08, 0.08, 0.006, 48]} />
        </mesh>
        <mesh position={[0, 0, 1.152]} rotation-x={Math.PI / 2} material={materials.lens}>
          <sphereGeometry args={[0.068, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </mesh>
        {[-0.19, 0.19].map((x) => (
          <group key={x}>
            <mesh position={[x, 0.02, 1.101]} material={materials.lens}>
              <circleGeometry args={[0.028, 24]} />
            </mesh>
            <mesh position={[x, 0.02, 1.102]} material={materials.cyan}>
              <circleGeometry args={[0.008, 16]} />
            </mesh>
          </group>
        ))}
        {[-0.21, 0.21].map((x) => (
          <Screw key={x} position={[x, -0.075, 1.101]} materials={materials} />
        ))}
      </group>

      {/* ── AI compute core ── */}
      <group ref={parts.core} name="ComputeCore">
        <mesh position={[0, -0.02, 0]} material={materials.pcb}>
          <boxGeometry args={[1.55, 0.04, 1.55]} />
        </mesh>
        <mesh position={[0, 0.02, 0]} material={materials.chip}>
          <boxGeometry args={[0.44, 0.05, 0.44]} />
        </mesh>
        <mesh position={[0, 0.055, 0]} material={materials.gunmetal}>
          <boxGeometry args={[0.38, 0.02, 0.38]} />
        </mesh>
        {Array.from({ length: 11 }, (_, i) => -0.17 + i * 0.034).map((x) => (
          <mesh key={x} position={[x, 0.13, 0]} material={materials.gunmetal}>
            <boxGeometry args={[0.012, 0.13, 0.36]} />
          </mesh>
        ))}
        {/* heat-pipes */}
        {[-0.08, 0.08].map((z) => (
          <mesh key={z} position={[0, 0.09, z]} rotation-z={Math.PI / 2} material={materials.copper}>
            <cylinderGeometry args={[0.016, 0.016, 0.62, 16]} />
          </mesh>
        ))}
        {[
          [-0.46, -0.3],
          [-0.46, 0.3],
          [0.46, -0.3],
          [0.46, 0.3],
        ].map(([x, z]) => (
          <mesh key={`${x}${z}`} position={[x, 0.015, z]} material={materials.chip}>
            <boxGeometry args={[0.2, 0.03, 0.13]} />
          </mesh>
        ))}
        {[
          [0.3, 0.5],
          [0.42, 0.5],
          [-0.3, 0.5],
          [-0.42, 0.5],
          [0.62, 0.05],
          [-0.62, 0.05],
        ].map(([x, z]) => (
          <group key={`c${x}${z}`} position={[x, 0.035, z]}>
            <mesh material={materials.gunmetal}>
              <cylinderGeometry args={[0.035, 0.035, 0.07, 20]} />
            </mesh>
            <mesh position={[0, 0.036, 0]} material={materials.chrome}>
              <cylinderGeometry args={[0.033, 0.033, 0.003, 20]} />
            </mesh>
          </group>
        ))}
        {/* board-to-board connector */}
        <mesh position={[0, 0.02, -0.62]} material={materials.polymer}>
          <boxGeometry args={[0.5, 0.04, 0.08]} />
        </mesh>
        <mesh position={[0.55, 0.012, 0.55]} material={materials.amber}>
          <boxGeometry args={[0.03, 0.015, 0.03]} />
        </mesh>
        <group position={[-0.62, 0.12, 0.2]}>{calloutFor('core')}</group>
      </group>

      {/* ── Solid-state battery ── */}
      <group ref={parts.battery} name="Battery">
        <RoundedBox args={[1.25, 0.18, 0.86]} radius={0.04} smoothness={4} position={[0, -0.24, -0.05]} material={materials.gunmetal} />
        <mesh position={[0, -0.1495, -0.05]} rotation-x={-Math.PI / 2} material={materials.label}>
          <planeGeometry args={[1.12, 0.7]} />
        </mesh>
        <mesh position={[0, -0.24, 0.383]} material={materials.amber}>
          <boxGeometry args={[0.5, 0.01, 0.006]} />
        </mesh>
        <mesh position={[0, -0.24, -0.49]} material={materials.polymer}>
          <boxGeometry args={[0.32, 0.08, 0.04]} />
        </mesh>
        {[-0.1, 0, 0.1].map((x) => (
          <mesh key={x} position={[x, -0.24, -0.511]} material={materials.gold}>
            <boxGeometry args={[0.04, 0.03, 0.004]} />
          </mesh>
        ))}
        <group position={[0.64, -0.24, 0.2]}>{calloutFor('battery')}</group>
      </group>

      {/* ── Bottom shell ── */}
      <group ref={parts.bottomShell} name="ShellBottom">
        <mesh geometry={geo.skirt} position={[0, -0.38, 0]} material={materials.chassis} />
        <mesh geometry={geo.bottomPlate} position={[0, -0.44, 0]} material={materials.chassis} />
        {corners.map(([x, z]) => (
          <mesh key={`${x}${z}`} position={[x * 0.8, -0.5, z * 0.8]} material={materials.rubber}>
            <cylinderGeometry args={[0.09, 0.1, 0.05, 32]} />
          </mesh>
        ))}
        <mesh position={[0, -0.472, 0]} rotation-x={Math.PI / 2} material={materials.lens}>
          <circleGeometry args={[0.12, 40]} />
        </mesh>
        <mesh position={[0, -0.468, 0]} rotation-x={Math.PI / 2} material={materials.chassis}>
          <torusGeometry args={[0.13, 0.012, 8, 48]} />
        </mesh>
      </group>
    </group>
  )
}

// ── Custom .glb implementation ────────────────────────────────────────────────

function AnchorFollower({ target, root, children }) {
  const ref = useRef(null)
  const world = useMemo(() => new THREE.Vector3(), [])
  useFrame(() => {
    if (!ref.current || !target || !root.current) return
    target.getWorldPosition(world)
    root.current.worldToLocal(world)
    ref.current.position.copy(world)
  })
  return <group ref={ref}>{children}</group>
}

function GLBHardware({ url, motion, finish, specs, compact, htmlPortal }) {
  const { scene } = useGLTF(url, true)
  const model = useMemo(() => scene.clone(true), [scene])
  const root = useRef(null)
  const finishRef = useRef(finish)
  finishRef.current = finish

  const parts = useMemo(() => {
    const list = []
    model.traverse((obj) => {
      const key = GLB_NODE_MAP[obj.name]
      if (key) list.push({ obj, key, base: obj.position.clone() })
    })
    return list
  }, [model])

  const chassisMaterials = useMemo(() => {
    const set = new Set()
    model.traverse((obj) => {
      if (!obj.isMesh) return
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      mats.forEach((m) => {
        if (m?.isMeshStandardMaterial && m.name.toLowerCase().includes('chassis')) set.add(m)
      })
    })
    return [...set]
  }, [model])

  const specByAnchor = useMemo(() => new Map(specs.map((s) => [s.anchor, s])), [specs])

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05)
    const { explode, float } = motion.current
    if (root.current) root.current.position.y = Math.sin(state.clock.elapsedTime * 1.1) * 0.07 * float
    parts.forEach(({ obj, key, base }) => {
      const { offset, delay } = EXPLODE_LAYOUT[key]
      const p = staged(explode, delay)
      obj.position.set(base.x + offset[0] * p, base.y + offset[1] * p, base.z + offset[2] * p)
    })
    chassisMaterials.forEach((m) => easeFinish(m, finishRef.current, dt))
  })

  return (
    <group ref={root}>
      <primitive object={model} />
      {['lidar', 'core', 'battery'].map((anchor) => {
        const part = parts.find((p) => p.key === anchor)
        const spec = specByAnchor.get(anchor)
        if (!part || !spec) return null
        return (
          <AnchorFollower key={anchor} target={part.obj} root={root}>
            <SpecCallout spec={spec} motion={motion} compact={compact} portal={htmlPortal} />
          </AnchorFollower>
        )
      })}
    </group>
  )
}

class ModelErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error) {
    console.warn('[AERO-X1] Custom .glb failed to load; using the procedural model.', error)
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

export default function HardwareModel({ modelUrl, ...props }) {
  const procedural = <ProceduralHardware {...props} />
  if (!modelUrl) return procedural
  return (
    <ModelErrorBoundary fallback={procedural}>
      <Suspense fallback={null}>
        <GLBHardware url={modelUrl} {...props} />
      </Suspense>
    </ModelErrorBoundary>
  )
}
