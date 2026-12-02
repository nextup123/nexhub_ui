// Saved pages on this device (since 1.17): what the hub answered, kept in the browser's IndexedDB, so
// the app opens straight from it next time instead of loading everything again.
//
// One "scope" per hub address and person: someone else signing in on the same phone never sees
// another person's saved pages, and signing out deletes them. Everything here fails quietly: with no
// IndexedDB (private window, full disk) the dashboard simply loads from the hub as before.

const DB = 'nx-hub-saved'
const VER = 1
let opening = null

function open() {
  if (opening) return opening
  opening = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null)
      const req = indexedDB.open(DB, VER)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('pages')) db.createObjectStore('pages', { keyPath: 'id' }).createIndex('scope', 'scope')
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'scope' })
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      req.onblocked = () => resolve(null)
    } catch { resolve(null) }
  })
  return opening
}

const done = (tx) => new Promise((resolve) => { tx.oncomplete = () => resolve(true); tx.onerror = () => resolve(false); tx.onabort = () => resolve(false) })

/** Everything saved for this scope: { pages: [{ key, data, etag, at }], meta } (empty if none). */
export async function loadSaved(scope) {
  const db = await open()
  if (!db) return { pages: [], meta: null }
  try {
    const tx = db.transaction(['pages', 'meta'], 'readonly')
    const pages = new Promise((resolve) => {
      const r = tx.objectStore('pages').index('scope').getAll(scope)
      r.onsuccess = () => resolve(r.result || [])
      r.onerror = () => resolve([])
    })
    const meta = new Promise((resolve) => {
      const r = tx.objectStore('meta').get(scope)
      r.onsuccess = () => resolve(r.result || null)
      r.onerror = () => resolve(null)
    })
    return { pages: await pages, meta: await meta }
  } catch { return { pages: [], meta: null } }
}

/** Write changed pages (and the sync numbers). removed: keys to forget. */
export async function savePages(scope, pages, meta, removed = []) {
  const db = await open()
  if (!db) return false
  try {
    const tx = db.transaction(['pages', 'meta'], 'readwrite')
    const ps = tx.objectStore('pages')
    pages.forEach((p) => ps.put({ id: `${scope}|${p.key}`, scope, key: p.key, data: p.data, etag: p.etag || null, at: p.at }))
    removed.forEach((k) => ps.delete(`${scope}|${k}`))
    if (meta) tx.objectStore('meta').put({ ...meta, scope, savedAt: Date.now() })
    return await done(tx)
  } catch { return false }
}

/** Forget everything saved for this scope (sign-out). */
export async function forgetSaved(scope) {
  const db = await open()
  if (!db) return
  try {
    const tx = db.transaction(['pages', 'meta'], 'readwrite')
    const idx = tx.objectStore('pages').index('scope')
    const r = idx.openKeyCursor(IDBKeyRange.only(scope))
    r.onsuccess = () => { const c = r.result; if (c) { tx.objectStore('pages').delete(c.primaryKey); c.continue() } }
    tx.objectStore('meta').delete(scope)
    await done(tx)
  } catch { /* nothing saved */ }
}
