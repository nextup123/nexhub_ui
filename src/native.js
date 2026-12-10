// The Android app (folder android/) shows this same dashboard. It is built with `npm run android`,
// which builds in "mobile" mode: the hub address is fixed at build time (VITE_HUB_URL in .env.mobile)
// and never shown or editable on screen.
//
// Inside the app, window.NextupApp is a small bridge to Android: saving files to Downloads,
// phone notifications and the status-bar colour. In a normal browser none of this runs.

export const MOBILE = import.meta.env.MODE === 'mobile'
const bridge = typeof window !== 'undefined' ? window.NextupApp : undefined
export const IN_APP = !!bridge

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] || '')
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}

/** Save a file: Downloads on the phone, a normal download in a browser. */
export async function saveFile(name, blob) {
  if (bridge) {
    bridge.saveFile(name, blob.type || 'application/octet-stream', await blobToBase64(blob))
    return
  }
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

/**
 * Print a PDF. In the app: Android's own print screen (printers + "Save as PDF"), and a copy in
 * Downloads. Older apps without printPdf, and browsers, save it like any download.
 */
export async function printPdf(name, blob) {
  if (bridge && typeof bridge.printPdf === 'function') {
    bridge.printPdf(name, await blobToBase64(blob))
    return 'printed'
  }
  await saveFile(name, blob)
  return 'saved'
}

/**
 * In the app: phone notifications behind the browser's Notification API, and "hidden" while the app is
 * in the background, so App.jsx and Settings work unchanged. Called once, before the first render.
 */
export function installAppBridge() {
  if (!bridge) return
  document.documentElement.classList.add('in-app')

  let background = false
  try {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => background })
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (background ? 'hidden' : 'visible') })
    document.hasFocus = () => !background
  } catch { /* keep the WebView's own values */ }
  window.__nxSetBackground = (on) => {
    if (background === !!on) return
    background = !!on
    document.dispatchEvent(new Event('visibilitychange'))
  }

  let seq = 0
  const shown = new Map()
  const waiting = []
  class AppNotification {
    constructor(title, opts = {}) {
      this.id = ++seq
      this.onclick = null
      shown.set(this.id, this)
      if (shown.size > 20) shown.delete(shown.keys().next().value)
      bridge.notify(this.id, String(title || 'Nextup'), String(opts.body || ''))
    }
    close() { shown.delete(this.id); bridge.cancel(this.id) }
    static get permission() { return bridge.notificationPermission() }
    static requestPermission() {
      return new Promise((resolve) => { waiting.push(resolve); bridge.requestNotificationPermission() })
    }
  }
  window.Notification = AppNotification
  window.__nxPermission = (p) => { waiting.splice(0).forEach((r) => r(p)) }
  window.__nxNotificationClick = (id) => { const n = shown.get(Number(id)); if (n && n.onclick) n.onclick() }

  // Copy goes through Android (the WebView's own clipboard is not always allowed).
  if (bridge.copy) {
    const writeText = (t) => { bridge.copy(String(t ?? '')); return Promise.resolve() }
    try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { ...(navigator.clipboard || {}), writeText } }) } catch { /* keep the WebView's */ }
  }

  // Status and navigation bars follow the light / dark theme.
  const bars = () => {
    const dark = document.documentElement.dataset.theme === 'dark'
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || (dark ? '#12161e' : '#f3f5f8')
    try { bridge.setBars(bg, !dark) } catch { /* older app */ }
  }
  new MutationObserver(bars).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bars)
  else bars()
}

/**
 * Push notifications (app 1.5.0+). The app signs up with Google (Firebase Cloud Messaging) using the
 * public settings the hub gives (GET /push/config) and hands back this phone's push token, which the
 * hub keeps (POST /push/devices). Alerts then arrive through Google even with the app closed and the
 * screen off; the app shows them itself.
 */
export const push = {
  available: () => !!(bridge && bridge.pushRegister),
  /** Resolves { token } or { error }. Takes a few seconds the first time. */
  register(config) {
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve({ error: 'Google Play services did not answer in time' }), 60000)
      window.__nxPushResult = (token, error) => { clearTimeout(t); resolve(token ? { token } : { error: error || 'unknown error' }) }
      try { bridge.pushRegister(JSON.stringify(config)) } catch (e) { clearTimeout(t); resolve({ error: String(e) }) }
    })
  },
  token: () => { try { return bridge.pushToken() || '' } catch { return '' } },
  /** { registered, error } as this phone last tried. */
  status: () => { try { return JSON.parse(bridge.pushStatus()) } catch { return {} } },
  device: () => { try { return JSON.parse(bridge.deviceInfo()) } catch { return {} } },
  /** A notification tapped while the app was closed: what it was about ({ kind, id }), once. */
  takeOpen: () => { try { const v = bridge.takePendingOpen(); return v ? JSON.parse(v) : null } catch { return null } },
  /** Light up the screen for a new alert (on by default). */
  wakeScreen: (on) => { try { if (on === undefined) return bridge.getWakeScreen(); bridge.setWakeScreen(!!on); return !!on } catch { return false } },
  forget: () => { try { bridge.pushForget() } catch { /* older app */ } },
}

/**
 * Client updates (app 1.9.0+): hand the message and its photos to WhatsApp or the mail app on the phone.
 * photos: [{ name, data (base64 JPEG) }]. In a browser: false (the page then uses wa.me / mailto links,
 * or the browser's own share sheet where it can share files).
 */
export const share = {
  whatsAppWithPhotos: () => !!(bridge && bridge.shareWhatsApp),
  emailWithPhotos: () => !!(bridge && bridge.shareEmail),
  whatsApp(phone, text, photos = []) {
    if (!bridge || !bridge.shareWhatsApp) return false
    try { return bridge.shareWhatsApp(String(phone || ''), String(text || ''), JSON.stringify(photos)) !== 'error' } catch { return false }
  },
  email(to, subject, text, photos = []) {
    if (!bridge || !bridge.shareEmail) return false
    try { return bridge.shareEmail(JSON.stringify(to || []), String(subject || ''), String(text || ''), JSON.stringify(photos)) !== 'error' } catch { return false }
  },
  /** The browser's share sheet with files (Chrome on Android, Safari on iPhone). */
  async web(text, photos = []) {
    if (typeof navigator === 'undefined' || !navigator.share) return false
    try {
      const files = photos.map((p) => new File([Uint8Array.from(atob(p.data), (c) => c.charCodeAt(0))], p.name || 'photo.jpg', { type: 'image/jpeg' }))
      const data = files.length && navigator.canShare && navigator.canShare({ files }) ? { text, files } : { text }
      await navigator.share(data)
      return true
    } catch { return false }
  },
}
