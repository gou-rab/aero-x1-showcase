/*
 * HudOverlay.jsx — everything HTML: the 500vh scroll track, the five narrative
 * panels (driven by their own scrubbed ScrollTrigger timeline, synced to the 3D
 * timeline in SceneCanvas), top bar, phase rail, the bottom HUD (mode switcher,
 * explode slider, finish customizer) and the Supabase demo-request modal.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import {
  ArrowRight,
  Box,
  ChevronDown,
  CircleCheck,
  CloudOff,
  Database,
  Layers,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Move3d,
  ScrollText,
  Send,
  TriangleAlert,
  X,
} from 'lucide-react'
import { BACKDROPS, FINISHES, PHASES, PROJECT_TYPES } from '../data/defaults'
import { isSupabaseConfigured, submitDemoRequest } from '../lib/supabaseClient'

gsap.registerPlugin(ScrollTrigger)

const JUMP_POINTS = { hero: 0, material: 0.34, explode: 0.62, specs: 0.83, cta: 0.995 }

function phaseIndexFor(progress) {
  const i = PHASES.findIndex((p) => progress >= p.start && progress < p.end)
  return i === -1 ? PHASES.length - 1 : i
}

// ── Small building blocks ─────────────────────────────────────────────────────

function Eyebrow({ children }) {
  return (
    <p className="font-mono text-[11px] uppercase tracking-[0.24em] text-sky-300/80">{children}</p>
  )
}

function StatusPill({ source }) {
  const live = source === 'supabase'
  return (
    <span
      className="glass hidden items-center gap-2 rounded-full px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-300 sm:inline-flex"
      title={live ? 'Spec callouts are loaded from Supabase' : 'Supabase not connected — using built-in data'}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${live ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-amber-400 shadow-[0_0_8px_#f59e0b]'}`} />
      {live ? 'Live specs' : 'Demo data'}
    </span>
  )
}

function FinishSwatches({ finishId, onFinishChange, size = 'md' }) {
  const dim = size === 'sm' ? 'h-6 w-6' : 'h-7 w-7'
  return (
    <div className="flex items-center gap-2" role="radiogroup" aria-label="Chassis finish">
      {FINISHES.map((f) => {
        const active = f.id === finishId
        return (
          <button
            key={f.id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={f.name}
            title={f.name}
            onClick={() => onFinishChange(f.id)}
            className={`${dim} rounded-full transition duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
              active ? 'scale-110 ring-2 ring-sky-400 ring-offset-2 ring-offset-zinc-950' : 'opacity-70 hover:opacity-100'
            }`}
            style={{ background: f.swatch }}
          />
        )
      })}
    </div>
  )
}

// ── Demo request modal ────────────────────────────────────────────────────────

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const EMPTY_FORM = { name: '', email: '', company: '', projectType: '', message: '', website: '' }

function validate(form, finishName) {
  const errors = {}
  const name = form.name.trim()
  if (name.length < 2) errors.name = 'Please enter your name.'
  else if (name.length > 120) errors.name = 'Name is too long.'
  const email = form.email.trim()
  if (!EMAIL_RE.test(email) || email.length > 254) errors.email = 'Enter a valid work email.'
  if (form.company.trim().length > 160) errors.company = 'Company name is too long.'
  if (!PROJECT_TYPES.includes(form.projectType)) errors.projectType = 'Choose a project type.'
  if (!FINISHES.some((f) => f.name === finishName)) errors.finish = 'Choose a finish.'
  if (form.message.trim().length > 1000) errors.message = 'Keep the message under 1000 characters.'
  return errors
}

function Field({ id, label, error, optional, children }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 flex items-baseline justify-between text-xs font-medium text-zinc-300">
        <span>{label}</span>
        {optional && <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">Optional</span>}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-xs text-rose-300" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

function DemoModal({ open, onClose, finishId, onFinishChange }) {
  const uid = useId()
  const dialogRef = useRef(null)
  const firstFieldRef = useRef(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [errors, setErrors] = useState({})
  const [status, setStatus] = useState('idle') // idle | submitting | success | error
  const [result, setResult] = useState(null)

  const finish = FINISHES.find((f) => f.id === finishId) ?? FINISHES[0]
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return undefined
    const previouslyFocused = document.activeElement
    document.documentElement.classList.add('modal-lock')
    const focusTimer = setTimeout(() => firstFieldRef.current?.focus(), 60)

    const onKey = (event) => {
      if (event.key === 'Escape') onCloseRef.current()
      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll(
          'button:not([disabled]), input:not([tabindex="-1"]), select, textarea, [href]',
        )
        if (!focusables.length) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      clearTimeout(focusTimer)
      window.removeEventListener('keydown', onKey)
      document.documentElement.classList.remove('modal-lock')
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus()
    }
  }, [open])

  if (!open) return null

  const update = (key) => (event) => {
    const value = event.target.value
    setForm((f) => ({ ...f, [key]: value }))
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }))
  }

  const reset = () => {
    setForm(EMPTY_FORM)
    setErrors({})
    setStatus('idle')
    setResult(null)
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (status === 'submitting') return

    // Honeypot: bots fill hidden fields; pretend success without sending anything.
    if (form.website) {
      setStatus('success')
      setResult({ ok: true, mode: 'live' })
      return
    }

    const nextErrors = validate(form, finish.name)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) {
      const firstKey = Object.keys(nextErrors)[0]
      dialogRef.current?.querySelector(`#${CSS.escape(`${uid}-${firstKey}`)}`)?.focus()
      return
    }

    setStatus('submitting')
    const res = await submitDemoRequest({ ...form, finish: finish.name })
    setResult(res)
    setStatus(res.ok ? 'success' : 'error')
  }

  const inputClass = (key) =>
    `w-full rounded-xl border bg-zinc-950/60 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 outline-none transition focus:border-sky-400/70 focus:ring-2 focus:ring-sky-400/20 ${
      errors[key] ? 'border-rose-400/60' : 'border-white/10'
    }`

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center sm:p-6">
      <button
        type="button"
        aria-label="Close dialog"
        tabIndex={-1}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-[fade-in_200ms_ease-out]"
        onClick={onClose}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${uid}-title`}
        className="glass-strong relative max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-3xl p-6 shadow-2xl shadow-sky-950/40 animate-[rise-in_320ms_cubic-bezier(0.2,0.8,0.2,1)] sm:p-8"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full p-2 text-zinc-400 transition hover:bg-white/5 hover:text-zinc-100"
          aria-label="Close"
        >
          <X size={18} />
        </button>

        {status === 'success' && result ? (
          <div className="py-6 text-center">
            <div
              className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full ${
                result.mode === 'live' ? 'bg-emerald-400/10 text-emerald-300' : 'bg-amber-400/10 text-amber-300'
              }`}
            >
              {result.mode === 'live' ? <CircleCheck size={28} /> : <CloudOff size={26} />}
            </div>
            <h2 id={`${uid}-title`} className="mt-5 font-display text-2xl font-semibold text-zinc-50">
              {result.mode === 'live' ? 'Request received' : 'Demo mode — looks good!'}
            </h2>
            <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-zinc-400">
              {result.mode === 'live' &&
                `Thanks${form.name ? `, ${form.name.trim().split(' ')[0]}` : ''}. An applications engineer will reach out within one business day to schedule your AERO-X1 demo in ${finish.name}.`}
              {result.mode === 'demo' &&
                result.reason === 'unconfigured' &&
                'This preview is not connected to a database, so nothing was stored. Connect Supabase (see README) and this form saves real leads.'}
              {result.mode === 'demo' &&
                result.reason === 'unreachable' &&
                'The database could not be reached just now, so this request was not stored. Please try again in a few minutes.'}
            </p>
            {result.mode === 'demo' && (
              <span className="mt-4 inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.18em] text-amber-200">
                Simulated confirmation
              </span>
            )}
            <div className="mt-7 flex justify-center gap-3">
              <button type="button" onClick={reset} className="btn-ghost">
                Send another
              </button>
              <button type="button" onClick={onClose} className="btn-primary">
                Back to the showcase
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            <Eyebrow>Technical demo · consultation</Eyebrow>
            <h2 id={`${uid}-title`} className="mt-2 font-display text-2xl font-semibold text-zinc-50 sm:text-3xl">
              Request a technical demo
            </h2>
            <p className="mt-2 text-sm text-zinc-400">
              Tell us about your site and we will plan a live flight with an applications engineer.
            </p>

            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <Field id={`${uid}-name`} label="Name" error={errors.name}>
                <input
                  ref={firstFieldRef}
                  id={`${uid}-name`}
                  type="text"
                  autoComplete="name"
                  maxLength={120}
                  value={form.name}
                  onChange={update('name')}
                  className={inputClass('name')}
                  placeholder="Ada Lovelace"
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={errors.name ? `${uid}-name-error` : undefined}
                />
              </Field>
              <Field id={`${uid}-email`} label="Work email" error={errors.email}>
                <input
                  id={`${uid}-email`}
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  maxLength={254}
                  value={form.email}
                  onChange={update('email')}
                  className={inputClass('email')}
                  placeholder="ada@company.com"
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={errors.email ? `${uid}-email-error` : undefined}
                />
              </Field>
              <Field id={`${uid}-company`} label="Company" error={errors.company} optional>
                <input
                  id={`${uid}-company`}
                  type="text"
                  autoComplete="organization"
                  maxLength={160}
                  value={form.company}
                  onChange={update('company')}
                  className={inputClass('company')}
                  placeholder="Analytical Engines Ltd."
                />
              </Field>
              <Field id={`${uid}-projectType`} label="Project type" error={errors.projectType}>
                <select
                  id={`${uid}-projectType`}
                  value={form.projectType}
                  onChange={update('projectType')}
                  className={`${inputClass('projectType')} appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%2371717a%22 stroke-width=%222%22><path d=%22m6 9 6 6 6-6%22/></svg>')] bg-[right_0.9rem_center] bg-no-repeat pr-9`}
                  aria-invalid={Boolean(errors.projectType)}
                  aria-describedby={errors.projectType ? `${uid}-projectType-error` : undefined}
                >
                  <option value="" disabled>
                    Select…
                  </option>
                  {PROJECT_TYPES.map((p) => (
                    <option key={p} value={p} className="bg-zinc-900">
                      {p}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <fieldset className="mt-4">
              <legend className="mb-2 text-xs font-medium text-zinc-300">Hardware finish</legend>
              <div className="grid grid-cols-3 gap-2">
                {FINISHES.map((f) => {
                  const active = f.id === finishId
                  return (
                    <label
                      key={f.id}
                      className={`flex cursor-pointer flex-col items-center gap-2 rounded-xl border px-2 py-3 text-center text-[11px] leading-tight transition ${
                        active
                          ? 'border-sky-400/60 bg-sky-400/10 text-zinc-50'
                          : 'border-white/10 bg-zinc-950/40 text-zinc-400 hover:border-white/20'
                      }`}
                    >
                      <input
                        type="radio"
                        name={`${uid}-finish`}
                        value={f.id}
                        checked={active}
                        onChange={() => onFinishChange(f.id)}
                        className="sr-only"
                      />
                      <span className="h-6 w-6 rounded-full ring-1 ring-white/15" style={{ background: f.swatch }} />
                      {f.name}
                    </label>
                  )
                })}
              </div>
              {errors.finish && <p className="mt-1.5 text-xs text-rose-300">{errors.finish}</p>}
            </fieldset>

            <div className="mt-4">
              <Field id={`${uid}-message`} label="Message" error={errors.message} optional>
                <textarea
                  id={`${uid}-message`}
                  rows={3}
                  maxLength={1000}
                  value={form.message}
                  onChange={update('message')}
                  className={`${inputClass('message')} resize-none`}
                  placeholder="Site type, inspection targets, timeline…"
                />
              </Field>
              <p className="mt-1 text-right font-mono text-[10px] text-zinc-600">{form.message.length}/1000</p>
            </div>

            {/* Honeypot — hidden from people and assistive tech */}
            <div className="absolute -left-[9999px] h-px w-px overflow-hidden" aria-hidden="true">
              <label>
                Website
                <input type="text" tabIndex={-1} autoComplete="off" value={form.website} onChange={update('website')} />
              </label>
            </div>

            {status === 'error' && result?.error && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200" role="alert">
                <TriangleAlert size={16} className="mt-0.5 shrink-0" />
                {result.error}
              </div>
            )}

            <div className="mt-6 flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-500">
                <Database size={12} />
                {isSupabaseConfigured ? 'Secured by Supabase RLS' : 'Demo mode · not stored'}
              </p>
              <button type="submit" className="btn-primary justify-center" disabled={status === 'submitting'}>
                {status === 'submitting' ? (
                  <>
                    <LoaderCircle size={16} className="animate-spin" /> Sending…
                  </>
                ) : (
                  <>
                    <Send size={15} /> Submit request
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}

// ── Main overlay ──────────────────────────────────────────────────────────────

export default function HudOverlay({
  storyRef,
  mode,
  onModeChange,
  explode,
  onExplodeChange,
  finishId,
  onFinishChange,
  specsSource,
  backdrop,
  onBackdropChange,
}) {
  const rootRef = useRef(null)
  const stRef = useRef(null)
  const heroRef = useRef(null)
  const cueRef = useRef(null)
  const materialRef = useRef(null)
  const explodeRef = useRef(null)
  const specsRef = useRef(null)
  const ctaRef = useRef(null)
  const barRef = useRef(null)
  const [phase, setPhase] = useState(0)
  const [modalOpen, setModalOpen] = useState(false)
  const closeModal = useCallback(() => setModalOpen(false), [])

  const finish = FINISHES.find((f) => f.id === finishId) ?? FINISHES[0]
  const inspect = mode === 'inspect'

  // Narrative panels timeline — same trigger, start, end and scrub as the 3D timeline.
  useEffect(() => {
    const trigger = storyRef.current
    if (!trigger) return undefined
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const ctx = gsap.context(() => {
      const panelsIn = [materialRef.current, explodeRef.current, specsRef.current, ctaRef.current]
      gsap.set(panelsIn, { autoAlpha: 0, y: 36 })

      const tl = gsap.timeline({
        defaults: { ease: 'power2.out' },
        scrollTrigger: {
          trigger,
          start: 'top top',
          end: 'bottom bottom',
          scrub: reduceMotion ? true : 1,
          invalidateOnRefresh: true,
          onUpdate: (self) => {
            const next = phaseIndexFor(self.progress)
            setPhase((prev) => (prev === next ? prev : next))
          },
        },
      })
      stRef.current = tl.scrollTrigger

      tl.fromTo(barRef.current, { scaleX: 0 }, { scaleX: 1, duration: 1, ease: 'none' }, 0)

      // 1 · Hero fades as soon as scrolling begins
      tl.to(heroRef.current, { autoAlpha: 0, y: -60, duration: 0.09, ease: 'power1.in' }, 0.015)
      tl.to(cueRef.current, { autoAlpha: 0, duration: 0.04 }, 0.005)

      // 2 · Material focus
      tl.to(materialRef.current, { autoAlpha: 1, y: 0, duration: 0.05 }, 0.215)
      tl.to(materialRef.current, { autoAlpha: 0, y: -36, duration: 0.04, ease: 'power2.in' }, 0.405)

      // 3 · Exploded architecture
      tl.to(explodeRef.current, { autoAlpha: 1, y: 0, duration: 0.05 }, 0.48)
      tl.to(explodeRef.current, { autoAlpha: 0, y: -36, duration: 0.04, ease: 'power2.in' }, 0.7)

      // 4 · Spec annotations caption
      tl.to(specsRef.current, { autoAlpha: 1, y: 0, duration: 0.03 }, 0.765)
      tl.to(specsRef.current, { autoAlpha: 0, y: -24, duration: 0.02, ease: 'power2.in' }, 0.875)

      // 5 · CTA
      tl.to(ctaRef.current, { autoAlpha: 1, y: 0, duration: 0.05 }, 0.935)
      tl.set({}, {}, 1)
    }, rootRef)

    return () => {
      stRef.current = null
      ctx.revert()
    }
  }, [storyRef])

  const jumpTo = (id) => {
    const st = stRef.current
    if (!st) return
    const target = st.start + (st.end - st.start) * JUMP_POINTS[id]
    window.scrollTo({ top: target, behavior: 'smooth' })
  }

  return (
    <div ref={rootRef}>
      {/* 500vh scroll track. In story mode it captures touches so mobile scrolling works over the canvas. */}
      <div
        ref={storyRef}
        id="story"
        className="relative z-10 h-[500vh] w-full"
        style={{ pointerEvents: inspect ? 'none' : 'auto' }}
        aria-hidden="true"
      />

      {/* Vignette + film grain for depth */}
      <div className="vignette pointer-events-none fixed inset-0 z-[5]" aria-hidden="true" />

      {/* ── Top bar ── */}
      <header className="fixed inset-x-0 top-0 z-30 flex items-center justify-between px-4 py-3 sm:px-8 sm:py-5">
        <button type="button" onClick={() => jumpTo('hero')} className="flex items-center gap-2.5" aria-label="Back to top">
          <svg width="26" height="26" viewBox="0 0 64 64" aria-hidden="true">
            <path d="M32 8 53 20v24L32 56 11 44V20Z" fill="none" stroke="#a1a1aa" strokeWidth="3.5" strokeLinejoin="round" />
            <circle cx="32" cy="32" r="8" fill="#38bdf8" />
            <circle cx="32" cy="32" r="3.5" fill="#f59e0b" />
          </svg>
          <span className="font-mono text-sm font-semibold tracking-[0.2em] text-zinc-100">AERO-X1</span>
        </button>
        <div className="flex items-center gap-2 sm:gap-3">
          <StatusPill source={specsSource} />
          <button type="button" onClick={() => setModalOpen(true)} className="btn-primary !px-4 !py-2 text-xs sm:text-sm">
            Request demo
          </button>
        </div>
        <div className="absolute inset-x-0 bottom-0 h-px bg-white/5" aria-hidden="true">
          <div
            ref={barRef}
            className={`h-full origin-left bg-gradient-to-r from-sky-400 via-sky-300 to-amber-400 transition-opacity ${inspect ? 'opacity-0' : ''}`}
            style={{ transform: 'scaleX(0)' }}
          />
        </div>
      </header>

      {/* ── Story layer ── */}
      <div
        className={`pointer-events-none fixed inset-0 z-20 transition-opacity duration-500 ${inspect ? 'invisible opacity-0' : 'opacity-100'}`}
      >
        {/* Phase rail (desktop) */}
        <nav className="pointer-events-auto absolute left-6 top-1/2 hidden -translate-y-1/2 flex-col gap-3 lg:flex" aria-label="Story chapters">
          {PHASES.map((p, i) => (
            <button
              key={p.id}
              type="button"
              onClick={() => jumpTo(p.id)}
              className="group flex items-center gap-3 text-left"
              aria-current={phase === i ? 'step' : undefined}
            >
              <span
                className={`h-px transition-all duration-500 ${phase === i ? 'w-8 bg-sky-400' : 'w-4 bg-zinc-600 group-hover:w-6 group-hover:bg-zinc-400'}`}
              />
              <span
                className={`font-mono text-[10px] uppercase tracking-[0.2em] transition-colors ${phase === i ? 'text-zinc-100' : 'text-zinc-500 group-hover:text-zinc-300'}`}
              >
                {String(i + 1).padStart(2, '0')} {p.label}
              </span>
            </button>
          ))}
        </nav>

        {/* 1 · Hero */}
        <section ref={heroRef} className="absolute inset-x-0 top-[13vh] px-6 text-center sm:top-[14vh]">
          <Eyebrow>Autonomous inspection platform</Eyebrow>
          <h1 className="mt-4 font-display font-bold leading-[0.88] tracking-tight text-zinc-50">
            <span className="block text-[clamp(3.4rem,13vw,9.5rem)] text-chrome">AERO-X1</span>
            <span className="mt-3 block font-mono text-[clamp(0.85rem,2.2vw,1.35rem)] font-medium tracking-[0.32em] text-zinc-300">
              <span className="text-sky-400">//</span> AUTONOMOUS CORE
            </span>
          </h1>
        </section>
        <div
          ref={cueRef}
          className="absolute inset-x-0 bottom-28 flex flex-col items-center gap-3 px-6 text-center sm:bottom-32"
        >
          <p className="max-w-md text-sm leading-relaxed text-zinc-400 sm:text-base">
            A self-flying sensor pod that maps, inspects and reasons on-board — no pilot, no cloud.
          </p>
          <span className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.24em] text-zinc-500">
            Scroll to disassemble <ChevronDown size={14} className="animate-bounce text-sky-400" />
          </span>
        </div>

        {/* 2 · Material focus */}
        <section
          ref={materialRef}
          className="absolute inset-x-4 top-20 sm:inset-x-auto sm:left-10 sm:top-1/2 sm:max-w-sm sm:-translate-y-1/2 lg:left-40"
        >
          <div className="glass rounded-3xl p-5 sm:p-7">
            <Eyebrow>01 — Chassis</Eyebrow>
            <h2 className="mt-3 font-display text-2xl font-semibold leading-tight text-zinc-50 sm:text-4xl">
              One billet.
              <br />
              Zero compromise.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-zinc-400">
              The shell is CNC-machined from aerospace aluminium, bead-blasted and anodized, then sealed with a
              ceramic clearcoat that shrugs off grit, spray and UV.
            </p>
            <dl className="mt-5 grid grid-cols-3 gap-3 border-t border-white/10 pt-4">
              {[
                ['1.18 kg', 'Take-off'],
                ['IP55', 'Sealed'],
                ['−20/50°', 'Operating °C'],
              ].map(([v, l]) => (
                <div key={l}>
                  <dt className="font-mono text-[9px] uppercase tracking-[0.18em] text-zinc-500">{l}</dt>
                  <dd className="mt-1 font-mono text-sm font-semibold text-zinc-100">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* 3 · Exploded view */}
        <section
          ref={explodeRef}
          className="absolute inset-x-4 top-20 sm:inset-x-auto sm:right-10 sm:top-1/2 sm:max-w-sm sm:-translate-y-1/2 lg:right-16"
        >
          <div className="glass rounded-3xl p-5 sm:p-7">
            <Eyebrow>02 — Architecture</Eyebrow>
            <h2 className="mt-3 font-display text-2xl font-semibold leading-tight text-zinc-50 sm:text-4xl">
              Six modules.
              <br />
              Tool-free service.
            </h2>
            <p className="mt-3 hidden text-sm leading-relaxed text-zinc-400 sm:block">
              Every sub-assembly is keyed, magnetically latched and hot-swappable in the field — from the LiDAR dome
              down to the power cell.
            </p>
            <ul className="mt-4 flex flex-wrap gap-1.5">
              {['LiDAR dome', 'Top shell', 'Optics', 'Compute core', 'Power cell', 'Base shell'].map((m) => (
                <li key={m} className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-zinc-300">
                  {m}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 4 · Specs caption */}
        <section
          ref={specsRef}
          className="absolute inset-x-4 top-20 sm:inset-x-auto sm:bottom-36 sm:left-10 sm:top-auto sm:max-w-xs lg:left-40"
        >
          <div className="glass rounded-2xl p-4 sm:p-5">
            <Eyebrow>03 — Live specs</Eyebrow>
            <p className="mt-2 font-display text-lg font-semibold leading-snug text-zinc-50">
              Callouts stream from the database.
            </p>
            <p className="mt-1.5 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-500">
              <Database size={12} />
              {specsSource === 'supabase' ? 'Source: Supabase · product_specs' : 'Source: built-in defaults'}
            </p>
          </div>
        </section>

        {/* 5 · CTA */}
        <section
          ref={ctaRef}
          className="absolute inset-x-4 bottom-28 sm:inset-x-auto sm:bottom-auto sm:left-10 sm:top-1/2 sm:max-w-md sm:-translate-y-1/2 lg:left-40"
        >
          <div className="glass rounded-3xl p-5 sm:p-8">
            <Eyebrow>04 — Deploy</Eyebrow>
            <h2 className="mt-3 font-display text-2xl font-semibold leading-tight text-zinc-50 sm:text-5xl">
              See it fly over <span className="text-chrome">your site.</span>
            </h2>
            <p className="mt-3 hidden text-sm leading-relaxed text-zinc-400 sm:block">
              Book a live technical demo or a scoping consultation with our applications team. We'll bring an AERO-X1
              in the finish you configure.
            </p>
            <p className="mt-4 flex items-center gap-2 text-xs text-zinc-400">
              <span className="h-3 w-3 rounded-full ring-1 ring-white/20" style={{ background: finish.swatch }} />
              Configured in <span className="font-medium text-zinc-100">{finish.name}</span>
            </p>
            <div className="pointer-events-auto mt-5 flex flex-wrap gap-3">
              <button type="button" onClick={() => setModalOpen(true)} className="btn-primary">
                Request technical demo <ArrowRight size={16} />
              </button>
              <button type="button" onClick={() => onModeChange('inspect')} className="btn-ghost">
                <Move3d size={16} /> Inspect in 360°
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* ── Inspect hint ── */}
      {inspect && (
        <div className="pointer-events-none fixed inset-x-0 top-20 z-20 flex justify-center px-4">
          <p className="glass rounded-full px-4 py-2 font-mono text-[10px] uppercase tracking-[0.2em] text-zinc-300 animate-[fade-in_400ms_ease-out]">
            Drag to orbit · Pinch or scroll to zoom
          </p>
        </div>
      )}

      {/* ── Bottom HUD ── */}
      <div className="fixed inset-x-0 bottom-0 z-40 flex flex-col items-center gap-2 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-5">
        {inspect && (
          <div
            className="glass flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1 animate-[rise-in_300ms_ease-out]"
            role="radiogroup"
            aria-label="Backdrop"
          >
            <span className="hidden px-3 font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-500 sm:inline">
              Backdrop
            </span>
            {BACKDROPS.map((b) => (
              <button
                key={b.id}
                type="button"
                role="radio"
                aria-checked={backdrop === b.id}
                title={b.hint}
                onClick={() => onBackdropChange(b.id)}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                  backdrop === b.id ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-300 hover:bg-white/10'
                }`}
              >
                {b.id !== 'studio' && (
                  <span className={`h-1.5 w-1.5 rounded-full ${backdrop === b.id ? 'bg-emerald-500' : 'bg-emerald-400/70'}`} />
                )}
                {b.label}
              </button>
            ))}
          </div>
        )}
        {inspect && (
          <div className="glass flex w-full max-w-md items-center gap-3 rounded-2xl px-4 py-3 animate-[rise-in_300ms_ease-out]">
            <button
              type="button"
              onClick={() => onExplodeChange(0)}
              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/5 hover:text-zinc-100"
              aria-label="Assemble"
              title="Assemble"
            >
              <Minimize2 size={16} />
            </button>
            <label className="flex flex-1 flex-col gap-1">
              <span className="flex justify-between font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-400">
                <span>Explode</span>
                <span className="text-sky-300">{Math.round(explode * 100)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={Math.round(explode * 100)}
                onChange={(e) => onExplodeChange(Number(e.target.value) / 100)}
                className="range"
                style={{ '--fill': `${explode * 100}%` }}
                aria-label="Explode amount"
              />
            </label>
            <button
              type="button"
              onClick={() => onExplodeChange(1)}
              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/5 hover:text-zinc-100"
              aria-label="Explode"
              title="Explode"
            >
              <Maximize2 size={16} />
            </button>
          </div>
        )}

        <div className="glass flex items-center gap-1 rounded-full p-1.5 shadow-xl shadow-black/40">
          <div className="flex rounded-full bg-black/30 p-0.5" role="tablist" aria-label="View mode">
            {[
              { id: 'story', label: 'Scroll Story', short: 'Story', Icon: ScrollText },
              { id: 'inspect', label: 'Free 360° Inspect', short: '360°', Icon: Box },
            ].map(({ id, label, short, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={mode === id}
                onClick={() => onModeChange(id)}
                className={`flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-medium transition sm:px-4 ${
                  mode === id ? 'bg-zinc-100 text-zinc-950 shadow' : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Icon size={14} />
                <span className="hidden sm:inline">{label}</span>
                <span className="sm:hidden">{short}</span>
              </button>
            ))}
          </div>
          <span className="mx-2 h-6 w-px bg-white/10" aria-hidden="true" />
          <FinishSwatches finishId={finishId} onFinishChange={onFinishChange} />
          <span className="ml-2 mr-3 hidden min-w-[9.5rem] font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-400 md:inline">
            <Layers size={12} className="mr-1.5 inline -translate-y-px" />
            {finish.name}
          </span>
        </div>
      </div>

      <DemoModal
        open={modalOpen}
        onClose={closeModal}
        finishId={finishId}
        onFinishChange={onFinishChange}
      />
    </div>
  )
}
