// Talks to the release hub. After sign-in the session (server address, token, the person and
// what their role allows) is kept for this browser tab, or on this computer with "Remember me".

import { MOBILE, saveFile, printPdf } from './native'

const STORE = 'nx-hub-session'

// Where the hub (the API on Render) is. The dashboard runs on your own computer, so the address
// comes from VITE_HUB_URL in .env or .env.local, or the one last used on the sign-in screen.
// Changing VITE_HUB_URL (and restarting) wins over an address remembered from before.
const HUB_KEY = 'nx-hub-url'
const HUB_FROM_KEY = 'nx-hub-url-env'
// Forgiving about what is pasted: quotes, a trailing slash or /api/v1, or no https://.
export function cleanHubUrl(u) {
  const v = String(u || '').trim().replace(/^["']|["']$/g, '').replace(/\/+$/, '').replace(/\/api\/v1$/, '').replace(/\/+$/, '')
  if (!v || /^https?:\/\//i.test(v)) return v
  return (/^(localhost|127\.|192\.168\.|10\.)/.test(v) ? 'http://' : 'https://') + v
}
const FROM_BUILD = cleanHubUrl(import.meta.env.VITE_HUB_URL)
export function defaultHubUrl() {
  // The phone app always uses the address it was built with; it is never typed or shown.
  if (MOBILE) return FROM_BUILD
  try {
    const saved = localStorage.getItem(HUB_KEY)
    if (saved && (localStorage.getItem(HUB_FROM_KEY) || '') === FROM_BUILD) return saved
  } catch { /* private mode */ }
  return FROM_BUILD || 'http://localhost:4060'
}
export function rememberHubUrl(url) {
  if (MOBILE) return
  try { localStorage.setItem(HUB_KEY, cleanHubUrl(url)); localStorage.setItem(HUB_FROM_KEY, FROM_BUILD) } catch { /* private mode */ }
}

export function loadSession() {
  try {
    const raw = sessionStorage.getItem(STORE) || localStorage.getItem(STORE)
    const s = raw ? JSON.parse(raw) : null
    // A new app version may point at a new address: a session from another server is dropped.
    if (s && MOBILE && s.hub !== FROM_BUILD) return null
    return s
  } catch { return null }
}
export function saveSession(s) {
  try {
    const raw = JSON.stringify(s)
    sessionStorage.setItem(STORE, raw)
    if (s.remember) localStorage.setItem(STORE, raw)
    else localStorage.removeItem(STORE)
  } catch { /* private mode: lives in memory only */ }
}
export function clearSession() {
  try { sessionStorage.removeItem(STORE); localStorage.removeItem(STORE) } catch { /* ignore */ }
}

export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data }
}

const qs = (o = {}) => {
  const p = new URLSearchParams()
  Object.entries(o || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '' && v !== false) p.set(k, v) })
  const s = p.toString()
  return s ? `?${s}` : ''
}

/** Calls without a session (sign-in, first setup). */
export async function publicCall(hub, method, path, body) {
  let res
  try {
    res = await fetch(`${hub.replace(/\/$/, '')}/api/v1${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
  } catch {
    throw new ApiError('Cannot reach the server. On the free Render plan it may be waking up: try again in a minute.', 0)
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(data.error || `The server answered ${res.status}`, res.status, data)
  return data
}

// The hub's three areas of change (same rules as the API's src/app.js), so a change in one only
// re-checks the pages it can affect.
const ROBOT_AREA = /^\/(apps|bugs|attachments)(\/|\?|$)/
const EVENTS_AREA = /^\/(tickets|project-events|event-photos|ticket-photos|notifications\/inbox)(\/|\?|$)|^\/projects\/[^/]+\/(events|tickets)(\/|\?|$)|^\/units\/[^/]+\/tickets(\/|\?|$)/
export const areaOf = (key) => (ROBOT_AREA.test(key) ? 'robot' : EVENTS_AREA.test(key) ? 'events' : 'main')
// Pages that also show tickets or robot reports (counts, timelines), so they are checked for those too.
const TOUCHED_BY = { robot: /^\/home(\?|$)/, events: /^\/(home|projects|units|assets|production)(\/|\?|$)/ }
// Pages that depend on the time of day or on what you read: always checked when the app opens.
const ALWAYS = /^\/(home|auth\/me|attendance\/today|notifications\/)/
const affected = (key, areas) => areas.includes('main') || areas.some((a) => areaOf(key) === a || (TOUCHED_BY[a] && TOUCHED_BY[a].test(key)))

export function createClient({ hub, token, userId, saved = null }) {
  const base = `${hub.replace(/\/$/, '')}/api/v1`
  async function call(method, path, body, etag) {
    let res
    try {
      res = await fetch(base + path, {
        method,
        // The ETag goes as X-If-None-Match: browsers turn a request with If-None-Match into "no-cache".
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(etag ? { 'X-If-None-Match': etag } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
      })
    } catch {
      throw new ApiError('Cannot reach the server. On the free Render plan it may be waking up: try again in a minute.', 0)
    }
    if (res.status === 304) return { notModified: true }
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new ApiError(data.error || `The server answered ${res.status}`, res.status, data)
    return etag !== undefined ? { data, etag: res.headers.get('ETag') } : data
  }
  // Answers are kept in memory, and (in the app, since 1.17) saved on the device, so the app opens at
  // once from what it had last time. Each answer has a state:
  //   fresh   : shown as it is
  //   stale   : something may have changed (a live "change", the sync numbers moved, or older than
  //             FRESH_MS): shown at once and checked in the background; redrawn if it really changed
  //   dirty   : you just saved something: the next read waits for the hub (falls back to what is
  //             saved if the hub cannot be reached), so you always see your own edits
  // A check sends the ETag of what we have: the hub answers "304, same" with no data when nothing changed.
  const FRESH_MS = 5 * 60000
  const cache = new Map() // key -> { data, etag, at, state }
  const images = new Map() // photo path -> Promise<blob: url>
  const inflight = new Map() // key -> promise
  const listeners = new Set()
  let gen = 0
  const scope = userId ? `${hub}|${userId}` : null
  let syncMeta = null // { epoch, areas, server } the saved pages are up to date with
  // Saving to the device: changed keys are written together, a moment after the last change.
  const dirtyKeys = new Set()
  let saveT = null
  const persist = (key) => {
    if (!saved || !scope) return
    if (key) dirtyKeys.add(key)
    clearTimeout(saveT)
    saveT = setTimeout(() => {
      const keys = [...dirtyKeys]
      dirtyKeys.clear()
      const pages = keys.map((k) => { const e = cache.get(k); return e && { key: k, data: e.data, etag: e.etag, at: e.at } }).filter(Boolean)
      saved.savePages(scope, pages, syncMeta)
    }, 1200)
  }
  const fetchInto = (key) => {
    if (inflight.has(key)) return inflight.get(key)
    const g = gen
    const before = cache.get(key)
    const p = call('GET', key, null, before?.etag || null).then((r) => {
      if (g !== gen) return r.notModified ? before?.data : r.data
      if (r.notModified && before) {
        cache.set(key, { ...before, at: Date.now(), state: 'fresh' })
        persist(key)
        return before.data
      }
      const data = r.notModified ? before?.data : r.data
      cache.set(key, { data, etag: r.etag || null, at: Date.now(), state: 'fresh' })
      persist(key)
      if (before && JSON.stringify(before.data) !== JSON.stringify(data)) listeners.forEach((fn) => fn(key))
      return data
    }).catch((err) => {
      // You saved something and the hub cannot be reached now: show what is saved rather than nothing.
      if (before && err.status === 0) { cache.set(key, { ...before, state: 'stale' }); return before.data }
      throw err
    }).finally(() => inflight.delete(key))
    inflight.set(key, p)
    return p
  }
  const get = (path, query) => {
    const key = path + qs(query)
    const hit = cache.get(key)
    if (!hit || hit.state === 'dirty') return fetchInto(key)
    if (hit.state === 'stale' || Date.now() - hit.at > FRESH_MS) fetchInto(key).catch(() => {})
    return Promise.resolve(hit.data)
  }
  const mark = (state, test = () => true) => { cache.forEach((v, k) => { if (test(k) && (state === 'dirty' || v.state !== 'dirty')) v.state = state }) }
  const write = (method) => (path, body) => { gen += 1; mark('dirty'); return call(method, path, body) }

  /**
   * Ask the hub what changed since the saved pages were last checked (GET /sync: three numbers).
   * Nothing changed: no page is downloaded. Something changed: only pages of that area are marked to be
   * checked; the ones in `eager` (the main pages) are checked now, the rest when they are opened.
   * Returns { changed: [areas], checked } or null when the hub could not be asked.
   */
  async function sync(eager = []) {
    let now
    try { now = await call('GET', '/sync') } catch (err) {
      // An older hub without /sync: check everything the old way.
      if (err.status === 404) { mark('stale'); return { changed: ['main'], checked: 0 } }
      return null
    }
    const old = syncMeta
    let changed
    if (!old || old.epoch !== now.epoch || old.server !== now.server) changed = ['main', 'robot', 'events']
    else changed = Object.keys(now.areas || {}).filter((a) => (now.areas[a] || 0) !== (old.areas?.[a] || 0))
    const stale = []
    cache.forEach((v, k) => {
      if (v.state === 'dirty') return
      if (affected(k, changed) || ALWAYS.test(k)) { v.state = 'stale'; stale.push(k) } else if (v.state !== 'stale') { v.state = 'fresh'; v.at = Date.now() }
    })
    syncMeta = { epoch: now.epoch, areas: now.areas, server: now.server }
    // Check the main pages now (6 at a time); each costs a tiny "304, same" if it did not change.
    const want = new Set(eager)
    const first = stale.filter((k) => want.has(k) || ALWAYS.test(k))
    let i = 0
    await Promise.all(Array.from({ length: 6 }, async () => { while (i < first.length) { const k = first[i++]; try { await fetchInto(k) } catch { /* opened later */ } } }))
    persist()
    return { changed, checked: first.length }
  }

  const c = {
    get,
    post: (path, body) => write('POST')(path, body || {}),
    patch: write('PATCH'),
    put: write('PUT'),
    del: (path, body) => write('DELETE')(path, body),
    /** Load these into the store now, if they are not there yet (the start-up screen does this). */
    prefetch: (keys) => Promise.allSettled(keys.map((k) => (cache.has(k) ? Promise.resolve() : fetchInto(k)))),
    has: (key) => cache.has(key),
    /** A call that is not a change to the hub's data and is never kept (push sign-up, sync). */
    raw: (method, path, body) => call(method, path, body),
    /** Something changed on the hub (live "change"): what is shown stays, and is checked in the background. */
    markStale: (area) => mark('stale', area ? (k) => affected(k, [area]) : undefined),
    /** Check everything again (the Refresh button). What is shown stays until the answers arrive. */
    clear: () => { gen += 1; mark('dirty') },
    onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn) },
    keys: () => [...cache.keys()],
    sync,
    /**
     * Fill the memory from what was saved on this device. Returns how many pages there were.
     * They count as "not checked yet" until sync() has asked the hub.
     */
    async restore() {
      if (!saved || !scope) return 0
      const { pages, meta } = await saved.loadSaved(scope)
      pages.forEach((p) => { if (!cache.has(p.key)) cache.set(p.key, { data: p.data, etag: p.etag || null, at: Date.now(), state: 'fresh' }) })
      syncMeta = meta ? { epoch: meta.epoch, areas: meta.areas, server: meta.server } : null
      return pages.length
    },
    /** Signing out: forget this person's saved pages on this device. */
    forget: () => (saved && scope ? saved.forgetSaved(scope) : Promise.resolve()),
    /** The full address of a hub path. */
    url: (path) => base + path,
    /**
     * A ticket photo as a local blob: address (since 1.19 photos need the sign-in token, so a plain
     * <img src> to the hub no longer works). Kept in memory for this session.
     */
    image(path) {
      if (!images.has(path)) {
        const p = fetch(base + path, { headers: { Authorization: `Bearer ${token}` } })
          .then((res) => { if (!res.ok) throw new ApiError('Photo not available', res.status); return res.blob() })
          .then((b) => URL.createObjectURL(b))
        p.catch(() => images.delete(path))
        images.set(path, p)
      }
      return images.get(path)
    },
    async download(path, query, filename) {
      const res = await fetch(base + path + qs(query), { headers: { Authorization: `Bearer ${token}` } })
      if (!res.ok) throw new ApiError('Download failed', res.status)
      await saveFile(filename, await res.blob())
    },
    /** A hub PDF to print: the phone's print screen in the app, a download in a browser. */
    async printPdf(path, filename) {
      const res = await fetch(base + path, { headers: { Authorization: `Bearer ${token}` } })
      if (!res.ok) throw new ApiError('Download failed', res.status)
      return printPdf(filename, await res.blob())
    },
  }
  // Website enquiries (used by Overview, Inbox and Detail).
  c.enquiries = {
    list: (filters) => c.get('/contact-submissions', filters),
    summary: (days = 30) => c.get('/contact-submissions/summary', { days, tzOffset: new Date().getTimezoneOffset() }),
    get: (id) => c.get(`/contact-submissions/${id}`),
    patch: (id, body) => c.patch(`/contact-submissions/${id}`, body),
    note: (id, text) => c.post(`/contact-submissions/${id}/notes`, { text }),
    remove: (id) => c.del(`/contact-submissions/${id}`),
    exportCsv: (filters) => c.download('/contact-submissions/export.csv', filters, `nextup-enquiries-${new Date().toISOString().slice(0, 10)}.csv`),
  }
  return c
}

/**
 * Live updates from the hub (GET /api/v1/stream, server-sent events). Read with fetch so the token
 * stays in the Authorization header. Reconnects by itself (Render may restart or wake the server).
 * onEvent(name, data): 'change' (something changed: reload), 'notify' (a new enquiry or bug report).
 * onState('live' | 'connecting' | 'signed-out'). Returns a function that stops it.
 */
export function openStream({ hub, token, onEvent, onState }) {
  let stopped = false
  let ctrl = null
  let wait = 1000
  async function run() {
    while (!stopped) {
      onState('connecting')
      ctrl = new AbortController()
      try {
        const res = await fetch(`${hub.replace(/\/$/, '')}/api/v1/stream`, { headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' }, signal: ctrl.signal })
        if (res.status === 401) { onState('signed-out'); return }
        if (!res.ok || !res.body) throw new Error(`stream ${res.status}`)
        const reader = res.body.getReader()
        const dec = new TextDecoder()
        let buf = ''
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buf += dec.decode(value, { stream: true })
          let i
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i)
            buf = buf.slice(i + 2)
            const name = (block.match(/^event: (.*)$/m) || [])[1]
            const data = (block.match(/^data: (.*)$/m) || [])[1]
            if (!name) continue
            if (name === 'hello') { wait = 1000; onState('live'); continue }
            try { onEvent(name, data ? JSON.parse(data) : {}) } catch { /* a bad event is skipped */ }
          }
        }
      } catch { /* network gone, server asleep or restarting: try again below */ }
      if (stopped) return
      onState('connecting')
      await new Promise((r) => setTimeout(r, wait))
      wait = Math.min(wait * 2, 30000)
    }
  }
  run()
  return () => { stopped = true; if (ctrl) ctrl.abort() }
}
