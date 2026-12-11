import { createClient } from '@supabase/supabase-js'
import { DEFAULT_SPECS, SPEC_ANCHORS } from '../data/defaults'

const url = (import.meta.env.VITE_SUPABASE_URL ?? '').trim()
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim()

function looksValid(value, key) {
  if (!value || !key) return false
  if (value.includes('your-project-ref') || key.includes('your-anon')) return false
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
  } catch {
    return false
  }
}

export const isSupabaseConfigured = looksValid(url, anonKey)

const REQUEST_TIMEOUT_MS = 6000

// fetch wrapper with a hard timeout, so a paused free-tier project can never
// leave the UI waiting on a hanging request.
function fetchWithTimeout(input, init = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  if (init.signal) {
    init.signal.addEventListener('abort', () => controller.abort(), { once: true })
  }
  return fetch(input, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer))
}

let client = null
if (isSupabaseConfigured) {
  try {
    client = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: fetchWithTimeout },
    })
  } catch (error) {
    console.warn('[AERO-X1] Supabase client could not be created; running in demo mode.', error)
    client = null
  }
}

export const supabase = client

/**
 * Loads the 3 annotation specs. Always resolves; never throws.
 * @returns {Promise<{ specs: Array, source: 'supabase' | 'fallback' }>}
 */
export async function fetchProductSpecs() {
  if (!supabase) return { specs: DEFAULT_SPECS, source: 'fallback' }

  try {
    const { data, error } = await supabase
      .from('product_specs')
      .select('anchor, title, description, metric_value, metric_label, sort_order')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })

    if (error) throw error
    if (!Array.isArray(data) || data.length === 0) {
      return { specs: DEFAULT_SPECS, source: 'fallback' }
    }

    // Merge by anchor so a missing or partial row never removes a callout.
    const byAnchor = new Map(data.map((row) => [row.anchor, row]))
    const merged = SPEC_ANCHORS.map((anchor) => {
      const fallback = DEFAULT_SPECS.find((spec) => spec.anchor === anchor)
      const row = byAnchor.get(anchor)
      if (!row) return fallback
      return {
        anchor,
        title: row.title || fallback.title,
        description: row.description || fallback.description,
        metric_value: row.metric_value || fallback.metric_value,
        metric_label: row.metric_label || fallback.metric_label,
        sort_order: row.sort_order ?? fallback.sort_order,
      }
    })
    return { specs: merged, source: byAnchor.size > 0 ? 'supabase' : 'fallback' }
  } catch (error) {
    console.info('[AERO-X1] Spec fetch failed; using local defaults.', error?.message ?? error)
    return { specs: DEFAULT_SPECS, source: 'fallback' }
  }
}

function isNetworkFailure(error) {
  if (!error) return false
  const text = `${error.name ?? ''} ${error.message ?? ''} ${error.details ?? ''}`.toLowerCase()
  return (
    error.name === 'AbortError' ||
    text.includes('failed to fetch') ||
    text.includes('networkerror') ||
    text.includes('network request failed') ||
    text.includes('load failed') ||
    text.includes('aborted') ||
    text.includes('fetch')
  )
}

/**
 * Inserts a demo request. Always resolves.
 * @returns {Promise<{ ok: boolean, mode: 'live' | 'demo', reason?: 'unconfigured' | 'unreachable', error?: string }>}
 */
export async function submitDemoRequest(payload) {
  const row = {
    name: payload.name.trim(),
    email: payload.email.trim().toLowerCase(),
    company: payload.company.trim() || null,
    project_type: payload.projectType,
    finish: payload.finish,
    message: payload.message.trim() || null,
    source: 'web-showcase',
  }

  if (!supabase) {
    await new Promise((resolve) => setTimeout(resolve, 900))
    return { ok: true, mode: 'demo', reason: 'unconfigured' }
  }

  try {
    // No .select() after insert: RLS deliberately gives the public no SELECT on this table.
    const { error } = await supabase.from('demo_requests').insert(row)
    if (error) {
      if (isNetworkFailure(error) || error.code === undefined || error.code === '') {
        return { ok: true, mode: 'demo', reason: 'unreachable' }
      }
      return {
        ok: false,
        mode: 'live',
        error:
          error.code === '23514'
            ? 'One of the fields was rejected by the server. Please check your entries.'
            : 'The request could not be saved. Please try again in a moment.',
      }
    }
    return { ok: true, mode: 'live' }
  } catch (error) {
    if (isNetworkFailure(error)) return { ok: true, mode: 'demo', reason: 'unreachable' }
    return { ok: false, mode: 'live', error: 'Something went wrong. Please try again.' }
  }
}
