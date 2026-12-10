import { useCallback, useEffect, useState } from 'react'
import { Icon, Modal } from './ui'
import { fmtDistance, getLocation, mapLink, parseLatLng } from './location'
import './reimburse.css'

// HR's check-in rules (hub 1.19): which internet addresses are the office Wi-Fi, whether check-ins
// outside need the phone's location, and the known places (office, customer sites) with a radius.
// Saved into the HR policy on the hub (PUT /hr/policy { attendance }), so an address change from the
// internet provider is fixed here in the app, not in Render.

const KIND = { office: 'Office', site: 'Customer site' }

export function AttendanceRulesPanel({ client, onClose, onError, notify }) {
  const [rules, setRules] = useState(null)
  const [net, setNet] = useState(null)
  const [busy, setBusy] = useState(false)
  const [newNet, setNewNet] = useState({ ip: '', label: '' })
  const [newPlace, setNewPlace] = useState({ name: '', kind: 'site', where: '', radiusM: 300 })
  const [locating, setLocating] = useState(false)
  const [showDebug, setShowDebug] = useState(false)

  const load = useCallback(() => Promise.all([client.get('/hr/policy'), client.raw('GET', '/attendance/network')]).then(([p, n]) => {
    setRules(structuredClone(p.policy.attendance || {})); setNet(n)
  }, onError), [client, onError])
  useEffect(() => { load() }, [load])

  if (!rules || !net) return <Modal title="Check-in rules" onClose={onClose} wide><div className="loading">Loading…</div></Modal>
  const nets = rules.officeNetworks || []
  const places = rules.places || []
  const set = (patch) => setRules((r) => ({ ...r, ...patch }))
  const hereListed = net.ip && nets.some((n) => n.ip === net.ip)

  const addNet = (ip, label) => {
    if (!ip) return
    if (nets.some((n) => n.ip === ip)) return notify('That address is already in the list')
    set({ officeNetworks: [...nets, { ip: ip.trim(), label: label.trim() }] })
    setNewNet({ ip: '', label: '' })
  }
  const addPlace = (lat, lng) => {
    if (!newPlace.name.trim()) return onError(new Error('Give the place a name first, e.g. Kumar Pharma, Pimpri'))
    set({ places: [...places, { name: newPlace.name.trim(), kind: newPlace.kind, lat, lng, radiusM: Number(newPlace.radiusM) || 300 }] })
    setNewPlace({ name: '', kind: 'site', where: '', radiusM: 300 })
  }
  const addPlaceHere = async () => {
    if (!newPlace.name.trim()) return onError(new Error('Give the place a name first, e.g. Nextup office'))
    setLocating(true)
    try {
      const l = await getLocation({ maxAge: 0 })
      addPlace(Math.round(l.lat * 1e6) / 1e6, Math.round(l.lng * 1e6) / 1e6)
      notify(`Added where you are now (±${fmtDistance(l.accuracy)})`)
    } catch (err) { onError(err) } finally { setLocating(false) }
  }
  const addPlaceTyped = () => {
    const ll = parseLatLng(newPlace.where)
    if (!ll) return onError(new Error('Paste the place as "18.5204, 73.8567" (in Google Maps, press and hold the spot and copy the numbers)'))
    addPlace(ll.lat, ll.lng)
  }
  const save = async () => {
    setBusy(true)
    try {
      const body = { attendance: { ...rules, maxAccuracyM: Number(rules.maxAccuracyM) || 1000, places: places.map((p) => ({ ...p, radiusM: Number(p.radiusM) || 300 })) } }
      const r = await client.put('/hr/policy', body)
      setRules(structuredClone(r.policy.attendance))
      setNet(await client.raw('GET', '/attendance/network'))
      notify('Check-in rules saved')
    } catch (err) { onError(err) } finally { setBusy(false) }
  }

  return (
    <Modal title="Check-in rules" onClose={onClose} wide>
      <div className="pol">
        <section className="pol-sec">
          <h4><Icon.wifi /> Office Wi-Fi</h4>
          <p className="muted small">A check-in marked Office is accepted only from these internet addresses (the office line's public address, not the 192.168… address inside the office). If your provider changes it, add the new one here.</p>
          <div className={`att-here${net.onOfficeNetwork ? ' ok' : ''}`}>
            <span>This device reaches the hub from <b className="att-ip">{net.ip || 'an unknown address'}</b>{net.onOfficeNetwork ? ` · office Wi-Fi (${net.network})` : ''}</span>
            {net.ip && !hereListed && <button type="button" className="btn sm" onClick={() => addNet(net.ip, newNet.label || 'Office Wi-Fi')}><Icon.plus />Add this as office Wi-Fi</button>}
          </div>
          <p className="muted small">Do this from a phone or computer connected to the office Wi-Fi (mobile data off), then press Save.</p>
          {nets.length === 0 ? <p className="empty-s">No office address yet: until you add one, Office check-ins are accepted from anywhere and marked “Wi-Fi not set up”.</p> : (
            <ul className="att-list">
              {nets.map((n, i) => (
                <li key={n.ip}>
                  <b className="att-ip">{n.ip}</b>
                  <input value={n.label} placeholder="Name, e.g. Jio fibre" aria-label="Name" onChange={(e) => set({ officeNetworks: nets.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
                  {n.ip === net.ip && <span className="pill tone-good"><i />You are here</span>}
                  <button type="button" className="icon-btn" aria-label={`Remove ${n.ip}`} onClick={() => set({ officeNetworks: nets.filter((_, j) => j !== i) })}><Icon.trash /></button>
                </li>
              ))}
            </ul>
          )}
          <form className="pol-row" onSubmit={(e) => { e.preventDefault(); addNet(newNet.ip, newNet.label) }}>
            <input value={newNet.ip} onChange={(e) => setNewNet({ ...newNet, ip: e.target.value })} placeholder="49.36.120.7 or 49.36.120.0/29" aria-label="Address" />
            <input value={newNet.label} onChange={(e) => setNewNet({ ...newNet, label: e.target.value })} placeholder="Name (optional)" aria-label="Name" />
            <button className="btn sm" disabled={!newNet.ip.trim()}><Icon.plus />Add address</button>
          </form>
          <label className="check"><input type="checkbox" checked={rules.officeNeedsNetwork !== false} onChange={(e) => set({ officeNeedsNetwork: e.target.checked })} /><span>Refuse an Office check-in from any other address</span></label>
        </section>

        <section className="pol-sec">
          <h4><Icon.pin /> Outside the office</h4>
          <p className="muted small">Customer site and Work from home check-ins use the phone's location. It is kept with the day, with the nearest place below and how far it was. The person, their lead and HR can see it.</p>
          <div className="pol-row">
            <label className="check"><input type="checkbox" checked={rules.outsideNeedsLocation !== false} onChange={(e) => set({ outsideNeedsLocation: e.target.checked })} /><span>Location is required</span></label>
            <label className="pol-num"><span>When far from every place</span>
              <select value={rules.gpsRule || 'log'} onChange={(e) => set({ gpsRule: e.target.value })}>
                <option value="log">Accept and flag it for HR</option>
                <option value="near_place" disabled={!places.length}>Refuse the check-in</option>
              </select>
            </label>
            <label className="pol-num"><span>Flag a location less accurate than</span><input type="number" min="10" max="100000" value={rules.maxAccuracyM ?? 1000} onChange={(e) => set({ maxAccuracyM: e.target.value })} /><span>m</span></label>
          </div>
        </section>

        <section className="pol-sec">
          <h4>Known places</h4>
          <p className="muted small">The office and customer sites. A place marked Office also lets people check in as Office from the phone when the Wi-Fi is down.</p>
          {places.length === 0 ? <p className="empty-s">No places yet. Check-ins outside are still logged with their location.</p> : (
            <ul className="att-list">
              {places.map((p, i) => (
                <li key={`${p.name}-${i}`}>
                  <b>{p.name}</b>
                  <span className="muted small">{KIND[p.kind] || p.kind}</span>
                  <a className="att-ip small" href={mapLink(p)} target="_blank" rel="noreferrer">{p.lat.toFixed(5)}, {p.lng.toFixed(5)}</a>
                  <label className="pol-num"><input type="number" min="25" max="50000" value={p.radiusM} onChange={(e) => set({ places: places.map((x, j) => (j === i ? { ...x, radiusM: e.target.value } : x)) })} /><span>m</span></label>
                  <button type="button" className="icon-btn" aria-label={`Remove ${p.name}`} onClick={() => set({ places: places.filter((_, j) => j !== i) })}><Icon.trash /></button>
                </li>
              ))}
            </ul>
          )}
          <div className="pol-row">
            <input value={newPlace.name} onChange={(e) => setNewPlace({ ...newPlace, name: e.target.value })} placeholder="Name, e.g. Kumar Pharma, Pimpri" aria-label="Place name" />
            <select value={newPlace.kind} onChange={(e) => setNewPlace({ ...newPlace, kind: e.target.value })} aria-label="Kind"><option value="site">Customer site</option><option value="office">Office</option></select>
            <label className="pol-num"><span>Radius</span><input type="number" min="25" max="50000" value={newPlace.radiusM} onChange={(e) => setNewPlace({ ...newPlace, radiusM: e.target.value })} /><span>m</span></label>
          </div>
          <div className="pol-row">
            <button type="button" className="btn sm" disabled={locating} onClick={addPlaceHere}><Icon.pin />{locating ? 'Finding you…' : 'Add where I am now'}</button>
            <span className="muted small">or</span>
            <input value={newPlace.where} onChange={(e) => setNewPlace({ ...newPlace, where: e.target.value })} placeholder="18.5204, 73.8567" aria-label="Latitude, longitude" />
            <button type="button" className="btn sm" disabled={!newPlace.where.trim()} onClick={addPlaceTyped}><Icon.plus />Add</button>
          </div>
        </section>

        {net.debug && (
          <section className="pol-sec">
            <button type="button" className="link-btn" onClick={() => setShowDebug(!showDebug)}>{showDebug ? 'Hide' : 'Show'} how the hub reads your address</button>
            {showDebug && (
              <div className="muted small att-debug">
                <div>Using: {net.debug.source} (setting ATTENDANCE_IP_FROM={net.debug.setting}, TRUST_PROXY={net.debug.trustProxy})</div>
                <div>CF-Connecting-IP: {net.debug.candidates.cfConnectingIp || '–'}</div>
                <div>True-Client-IP: {net.debug.candidates.trueClientIp || '–'}</div>
                <div>req.ip: {net.debug.candidates.reqIp || '–'}</div>
                <div>X-Forwarded-For: {(net.debug.candidates.forwardedFor || []).join(', ') || '–'}</div>
                <p>On the office Wi-Fi, the address in “This device reaches the hub from” should match what whatismyip.com shows on the same device. If it does not, pick the right one with ATTENDANCE_IP_FROM on Render.</p>
              </div>
            )}
          </section>
        )}

        <footer className="modal-actions">
          <span className="grow" />
          <button type="button" className="btn sm" onClick={onClose}>Close</button>
          <button type="button" className="btn primary sm" disabled={busy} onClick={save}>Save</button>
        </footer>
      </div>
    </Modal>
  )
}
