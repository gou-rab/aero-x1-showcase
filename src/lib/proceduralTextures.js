/*
 * proceduralTextures.js — surface detail drawn on <canvas> at runtime, so the
 * model gets real-world texture (brushed metal, carbon fibre, a printed circuit
 * board, printed labels and laser etching) without downloading any image files.
 * Each texture is created once and cached.
 */
import * as THREE from 'three'

const cache = new Map()

function seeded(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

function canvasTexture(key, width, height, draw, { color = true, repeat = [1, 1] } = {}) {
  if (cache.has(key)) return cache.get(key)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  draw(ctx, width, height)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(repeat[0], repeat[1])
  texture.anisotropy = 8
  cache.set(key, texture)

  // Redraw once web fonts are ready so printed text uses the brand typeface.
  if (document.fonts?.ready) {
    document.fonts.ready.then(() => {
      ctx.clearRect(0, 0, width, height)
      draw(ctx, width, height)
      texture.needsUpdate = true
    })
  }
  return texture
}

/** Fine directional streaks, used as a roughness and bump map on machined metal. */
export function brushedMetalTexture() {
  return canvasTexture(
    'brushed',
    512,
    512,
    (ctx, w, h) => {
      const rand = seeded(7)
      ctx.fillStyle = 'rgb(232,232,232)'
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 3200; i++) {
        const y = rand() * h
        const shade = 195 + rand() * 60
        ctx.strokeStyle = `rgba(${shade},${shade},${shade},${0.15 + rand() * 0.3})`
        ctx.lineWidth = 0.4 + rand() * 0.8
        const x = rand() * w
        const len = 60 + rand() * 380
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x + len, y + (rand() - 0.5) * 1.5)
        ctx.stroke()
        if (x + len > w) {
          ctx.beginPath()
          ctx.moveTo(x - w, y)
          ctx.lineTo(x + len - w, y)
          ctx.stroke()
        }
      }
    },
    { color: false, repeat: [4, 4] },
  )
}

/** 2×2 twill weave, as on real carbon-fibre drone arms. */
export function carbonFiberTexture() {
  return canvasTexture(
    'carbon',
    256,
    256,
    (ctx, w) => {
      const cell = w / 16
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const horizontal = (x + y) % 4 < 2
          const g = horizontal
            ? ctx.createLinearGradient(x * cell, y * cell, x * cell, (y + 1) * cell)
            : ctx.createLinearGradient(x * cell, y * cell, (x + 1) * cell, y * cell)
          g.addColorStop(0, '#0b0b0d')
          g.addColorStop(0.5, horizontal ? '#2c2d31' : '#222327')
          g.addColorStop(1, '#0b0b0d')
          ctx.fillStyle = g
          ctx.fillRect(x * cell, y * cell, cell, cell)
        }
      }
    },
    { repeat: [6, 1] },
  )
}

/** Printed circuit board: solder mask, copper traces, vias, pads and silkscreen. */
export function pcbTexture() {
  return canvasTexture('pcb', 1024, 1024, (ctx, w, h) => {
    const rand = seeded(42)
    ctx.fillStyle = '#0a3324'
    ctx.fillRect(0, 0, w, h)

    // ground-plane hatching
    ctx.strokeStyle = 'rgba(20, 80, 56, 0.35)'
    ctx.lineWidth = 1
    for (let i = -h; i < w; i += 14) {
      ctx.beginPath()
      ctx.moveTo(i, 0)
      ctx.lineTo(i + h, h)
      ctx.stroke()
    }

    // traces: orthogonal runs with 45° jogs
    for (let i = 0; i < 170; i++) {
      let x = Math.round((rand() * w) / 8) * 8
      let y = Math.round((rand() * h) / 8) * 8
      const centre = Math.hypot(x - w / 2, y - h / 2) < 150
      if (centre) continue
      ctx.strokeStyle = rand() > 0.82 ? '#b8862f' : '#1d7350'
      ctx.lineWidth = rand() > 0.85 ? 6 : 2.5
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      ctx.moveTo(x, y)
      const segments = 2 + Math.floor(rand() * 4)
      for (let s = 0; s < segments; s++) {
        const len = 30 + rand() * 160
        const dir = Math.floor(rand() * 4)
        if (rand() > 0.6) {
          x += len * 0.6 * (dir % 2 ? 1 : -1)
          y += len * 0.6 * (dir > 1 ? 1 : -1)
        } else if (dir % 2) x += dir > 1 ? len : -len
        else y += dir > 1 ? len : -len
        ctx.lineTo(x, y)
      }
      ctx.stroke()
      ctx.fillStyle = '#c9a24a'
      ctx.beginPath()
      ctx.arc(x, y, 5, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#05140e'
      ctx.beginPath()
      ctx.arc(x, y, 2, 0, Math.PI * 2)
      ctx.fill()
    }

    // SoC escape-routing fan-out around the centre
    ctx.strokeStyle = '#1d7350'
    ctx.lineWidth = 2
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2
      ctx.beginPath()
      ctx.moveTo(w / 2 + Math.cos(a) * 150, h / 2 + Math.sin(a) * 150)
      ctx.lineTo(w / 2 + Math.cos(a) * (190 + rand() * 60), h / 2 + Math.sin(a) * (190 + rand() * 60))
      ctx.stroke()
    }

    // gold edge connector fingers
    ctx.fillStyle = '#d4a841'
    for (let i = 0; i < 40; i++) ctx.fillRect(140 + i * 18.5, h - 46, 11, 40)

    // component outlines + reference designators
    ctx.strokeStyle = 'rgba(235,240,235,0.75)'
    ctx.fillStyle = 'rgba(235,240,235,0.8)'
    ctx.lineWidth = 2
    ctx.font = '600 15px "JetBrains Mono", monospace'
    const parts = [
      [120, 130, 'U3'],
      [800, 130, 'U4'],
      [120, 760, 'U7'],
      [800, 760, 'U8'],
      [470, 120, 'J1'],
      [130, 470, 'C12'],
      [860, 470, 'L2'],
    ]
    parts.forEach(([x, y, label]) => {
      ctx.strokeRect(x - 12, y - 12, 110, 70)
      ctx.fillText(label, x - 10, y - 20)
    })
    ctx.strokeRect(w / 2 - 140, h / 2 - 140, 280, 280)
    ctx.font = '700 22px "JetBrains Mono", monospace'
    ctx.fillText('AERO-X1 CORE  REV C', 330, 980)
    ctx.font = '500 14px "JetBrains Mono", monospace'
    ctx.fillText('AX1-CC-275T  ©2027  PROTOTYPE', 330, 1004)
    ctx.beginPath()
    ctx.arc(60, 60, 26, 0, Math.PI * 2)
    ctx.arc(w - 60, 60, 26, 0, Math.PI * 2)
    ctx.stroke()
  })
}

/** Printed label wrapped on the battery pack. */
export function batteryLabelTexture() {
  return canvasTexture('battery', 1024, 640, (ctx, w, h) => {
    ctx.fillStyle = '#141518'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#f59e0b'
    ctx.fillRect(0, 0, 26, h)

    ctx.fillStyle = '#f4f4f5'
    ctx.font = '700 72px "Space Grotesk", Arial, sans-serif'
    ctx.fillText('AERO-X1', 70, 120)
    ctx.fillStyle = '#a1a1aa'
    ctx.font = '500 30px "JetBrains Mono", monospace'
    ctx.fillText('SOLID-STATE POWER CELL', 72, 168)

    ctx.strokeStyle = '#3f3f46'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(70, 205)
    ctx.lineTo(w - 50, 205)
    ctx.stroke()

    const specs = [
      ['VOLTAGE', '22.2 V  6S'],
      ['CAPACITY', '7800 mAh'],
      ['ENERGY', '173 Wh'],
      ['CHARGE', '25.2 V MAX'],
    ]
    specs.forEach(([k, v], i) => {
      const x = 72 + (i % 2) * 430
      const y = 270 + Math.floor(i / 2) * 95
      ctx.fillStyle = '#71717a'
      ctx.font = '500 22px "JetBrains Mono", monospace'
      ctx.fillText(k, x, y)
      ctx.fillStyle = '#fafafa'
      ctx.font = '600 38px "JetBrains Mono", monospace'
      ctx.fillText(v, x, y + 42)
    })

    // warning triangle
    ctx.strokeStyle = '#f59e0b'
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.moveTo(110, 600)
    ctx.lineTo(150, 530)
    ctx.lineTo(190, 600)
    ctx.closePath()
    ctx.stroke()
    ctx.fillStyle = '#f59e0b'
    ctx.font = '800 44px Arial'
    ctx.fillText('!', 141, 592)
    ctx.fillStyle = '#71717a'
    ctx.font = '500 18px "JetBrains Mono", monospace'
    ctx.fillText('DO NOT PUNCTURE · KEEP AWAY FROM HEAT', 215, 560)
    ctx.fillText('SN AX1-PC-2027-004186', 215, 590)

    // barcode
    const rand = seeded(99)
    let x = 760
    ctx.fillStyle = '#e4e4e7'
    ctx.fillRect(750, 515, 230, 95)
    ctx.fillStyle = '#09090b'
    while (x < 970) {
      const bw = 2 + Math.floor(rand() * 4)
      if (rand() > 0.4) ctx.fillRect(x, 525, bw, 75)
      x += bw + 1
    }
  })
}

/** Laser-etched logo and serial for the top shell (transparent background). */
export function etchTexture() {
  return canvasTexture('etch', 1024, 512, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = 'rgba(255,255,255,1)'
    ctx.textAlign = 'center'
    ctx.font = '700 150px "Space Grotesk", Arial, sans-serif'
    ctx.fillText('AERO-X1', w / 2, h / 2 + 20)
    ctx.font = '500 34px "JetBrains Mono", monospace'
    ctx.fillText('AUTONOMOUS CORE  ·  SN AX1-2027-00418', w / 2, h / 2 + 100)
    ctx.lineWidth = 3
    ctx.strokeStyle = 'rgba(255,255,255,1)'
    ctx.strokeRect(40, 60, w - 80, h - 120)
  })
}
