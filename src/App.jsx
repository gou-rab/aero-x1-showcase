import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import SceneCanvas from './components/SceneCanvas'
import HudOverlay from './components/HudOverlay'
import { DEFAULT_SPECS, FINISHES } from './data/defaults'
import { fetchProductSpecs } from './lib/supabaseClient'

const MODEL_URL = (import.meta.env.VITE_MODEL_URL ?? '').trim() || null

export default function App() {
  const storyRef = useRef(null)
  const [mode, setMode] = useState('story') // 'story' | 'inspect'
  const [explode, setExplode] = useState(0) // inspect-mode slider, 0..1
  const [finishId, setFinishId] = useState(FINISHES[1].id)
  const [specs, setSpecs] = useState(DEFAULT_SPECS)
  const [specsSource, setSpecsSource] = useState('fallback')
  const [backdrop, setBackdrop] = useState('hangar')

  // Specs render instantly from defaults, then upgrade to Supabase data if it arrives.
  useEffect(() => {
    let cancelled = false
    fetchProductSpecs().then(({ specs: next, source }) => {
      if (cancelled) return
      setSpecs(next)
      setSpecsSource(source)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Inspect mode freezes page scroll so the wheel and touch gestures drive the orbit.
  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('inspect-lock', mode === 'inspect')
    return () => root.classList.remove('inspect-lock')
  }, [mode])

  const finish = useMemo(() => FINISHES.find((f) => f.id === finishId) ?? FINISHES[0], [finishId])

  const handleModeChange = useCallback((next) => {
    setMode(next)
    // Inspect opens on the fully assembled drone, like a product photo.
    if (next === 'inspect') setExplode(0)
  }, [])

  return (
    <div className="relative min-h-dvh bg-obsidian text-zinc-100 antialiased selection:bg-sky-400/30">
      <SceneCanvas
        storyRef={storyRef}
        mode={mode}
        explodeTarget={explode}
        finish={finish}
        specs={specs}
        modelUrl={MODEL_URL}
        backdrop={backdrop}
      />
      <HudOverlay
        storyRef={storyRef}
        mode={mode}
        onModeChange={handleModeChange}
        explode={explode}
        onExplodeChange={setExplode}
        finishId={finishId}
        onFinishChange={setFinishId}
        specsSource={specsSource}
        backdrop={backdrop}
        onBackdropChange={setBackdrop}
      />
    </div>
  )
}
