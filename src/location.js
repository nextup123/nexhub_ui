// The phone's location for check-ins outside the office (hub 1.19). In the Android app the WebView asks
// Android for the location permission the first time; in a browser the browser asks. Browsers only give
// a location to https pages and to http://localhost, not to http://192.168.x.x addresses.

const MESSAGES = {
  1: 'Location is blocked for the Nextup app. Allow it (Android Settings → Apps → Nextup Hub → Permissions → Location) and try again.',
  2: 'Your phone could not find where you are. Turn on Location (GPS) and try again, ideally near a window or outside.',
  3: 'Finding your location took too long. Turn on Location (GPS) and try again.',
}

export class LocationError extends Error {
  constructor(message, code) { super(message); this.code = code; this.locationError = true }
}

/** { lat, lng, accuracy, at } from the phone, or throws a LocationError with a message people understand. */
export function getLocation({ timeout = 20000, maxAge = 60000, highAccuracy = true } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new LocationError('This device or browser cannot share its location. Use the Nextup app on your phone.', 0))
      return
    }
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      reject(new LocationError('Location only works in the Nextup app, on https, or on http://localhost. This page was opened on a plain http address.', 0))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy || 0), at: new Date(pos.timestamp || Date.now()).toISOString() }),
      (err) => reject(new LocationError(MESSAGES[err.code] || err.message || 'Could not get your location', err.code)),
      { enableHighAccuracy: highAccuracy, timeout, maximumAge: maxAge },
    )
  })
}

/** "1.2 km" / "350 m" */
export const fmtDistance = (m) => (m === null || m === undefined ? '' : m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km` : `${Math.round(m)} m`)

/** A link that opens the point in the phone's maps app. */
export const mapLink = (l) => `https://www.google.com/maps/search/?api=1&query=${l.lat},${l.lng}`

/** Short words for how a day's check-in proved where it came from. */
export function methodText(c) {
  if (!c) return ''
  if (c.method === 'office_ip') return `Office Wi-Fi${c.network ? ` (${c.network})` : ''}`
  if (c.method === 'gps' && c.location) {
    const l = c.location
    if (l.place) return `GPS · ${l.inside ? 'at' : `${fmtDistance(l.distanceM)} from`} ${l.place}`
    return `GPS${l.accuracyM ? ` ±${fmtDistance(l.accuracyM)}` : ''}`
  }
  if (c.method === 'unverified') return 'Office (Wi-Fi not set up yet)'
  if (c.method === 'not_checked') return 'Office (not checked)'
  if (c.method === 'hr') return 'Entered by HR'
  return ''
}

/** True when HR should look at this day: far from every known place, or a rough fix. */
export const flagged = (c) => !!(c && c.location && (c.location.away || c.location.lowAccuracy))

/** "18.5204, 73.8567" or a Google Maps link with @lat,lng → { lat, lng } */
export function parseLatLng(text) {
  const s = String(text || '')
  const m = s.match(/@?(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/)
  if (!m) return null
  const lat = Number(m[1]); const lng = Number(m[2])
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null
}
