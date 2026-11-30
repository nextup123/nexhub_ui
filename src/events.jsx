// Project events (hub 1.14): Jira-like work items inside a project. Commissioning, a problem, a repair,
// a service visit… with the person in charge, the people assigned, a timeline of updates with photos,
// and tags that notify a person or a whole department.
//
// Kept calm on purpose: a list shows one line per event; the event opens with only what you act on
// (status, who is on it, the composer, the timeline). Everything else sits behind "Details".

import { useCallback, useEffect, useRef, useState } from 'react'
import './events.css'
import { Avatar, Icon, Modal, fmtDateTime, fmtDay, plural, timeAgo, todayStr } from './ui'

export const TYPE = { commissioning: 'Commissioning', problem: 'Problem', repair: 'Repair', service: 'Service', installation: 'Installation', inspection: 'Inspection', training: 'Training', custom: 'Other' }
export const EV_STATUS = { open: 'Open', in_progress: 'In progress', waiting: 'Waiting', resolved: 'Resolved', closed: 'Closed' }
const EV_STATUS_LONG = { open: 'Open', in_progress: 'In progress', waiting: 'Waiting (parts, customer)', resolved: 'Resolved', closed: 'Closed' }
const EV_TONE = { open: 'bad', in_progress: 'new', waiting: 'progress', resolved: 'good', closed: 'muted' }
const PRIO = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' }
export const OPEN_EV = ['open', 'in_progress', 'waiting']

export const typeName = (e) => (e.type === 'custom' ? e.typeLabel || 'Other' : TYPE[e.type] || e.type)
export const EvStatus = ({ s }) => <span className={`pill tone-${EV_TONE[s] || 'muted'}`}><i />{EV_STATUS[s] || s}</span>
const Prio = ({ p }) => (p === 'high' || p === 'urgent' ? <span className={`ev-prio p-${p}`}>{PRIO[p]}</span> : null)
export const TypeChip = ({ e }) => <span className={`ev-type t-${e.type}`}>{typeName(e)}</span>

export const EvIcon = {
  bolt: () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M13 3L5 13.5h6L10 21l8-10.5h-6z" /></svg>,
  camera: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13.5" r="3.5" /></svg>,
  at: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="4" /><path d="M16 8v5a2.5 2.5 0 0 0 5 0v-1a9 9 0 1 0-3.5 7.1" /></svg>,
  bell: () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></svg>,
  chevron: () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>,
}

// ── photos: made small in the browser before they are sent ─────
async function loadImage(file) {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch { /* fall back below */ }
  }
  const url = URL.createObjectURL(file)
  try {
    return await new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = () => reject(new Error(`${file.name} is not a photo this browser can read`)); im.src = url })
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000) }
}
function toJpeg(img, max, quality) {
  const w0 = img.width; const h0 = img.height
  const k = Math.min(1, max / Math.max(w0, h0))
  const w = Math.max(1, Math.round(w0 * k)); const h = Math.max(1, Math.round(h0 * k))
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h)
  return { data: c.toDataURL('image/jpeg', quality).split(',')[1], w, h }
}
/** A photo from the phone (often 4-8 MB) becomes about 200-400 KB, plus a preview of about 15 KB. */
export async function shrinkPhoto(file) {
  const img = await loadImage(file)
  let big = toJpeg(img, 1600, 0.78)
  if (big.data.length > 1400000) big = toJpeg(img, 1280, 0.7)
  const small = toJpeg(img, 360, 0.7)
  return { name: file.name.replace(/\.[^.]+$/, '') + '.jpg', type: 'image/jpeg', data: big.data, thumb: small.data, width: big.w, height: big.h, preview: `data:image/jpeg;base64,${small.data}`, kb: Math.round(big.data.length * 0.75 / 1024) }
}
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`)
/** One photo per request; on a weak connection it is tried again (the hub ignores a repeat). */
async function uploadPhoto(client, eventId, p) {
  const body = { name: p.name, type: p.type, data: p.data, thumb: p.thumb, width: p.width, height: p.height, clientPhotoId: p.clientId }
  let last
  for (let i = 0; i < 3; i++) {
    try { return (await client.post(`/project-events/${eventId}/photos`, body)).photo } catch (err) { last = err; if (err.status && err.status < 500) break; await new Promise((r) => setTimeout(r, 800 * (i + 1))) }
  }
  throw last
}

function Thumb({ client, photo, onOpen }) {
  return (
    <button type="button" className="ev-thumb" onClick={() => onOpen(photo)} title={photo.name}>
      <img src={client.url(`/event-photos/${photo.id}?size=thumb`)} alt={photo.name} loading="lazy" />
    </button>
  )
}
function PhotoViewer({ client, photo, onClose }) {
  return (
    <Modal title={photo.name} onClose={onClose} wide>
      <div className="ev-viewer"><img src={client.url(`/event-photos/${photo.id}`)} alt={photo.name} /></div>
      <footer className="modal-actions"><span className="grow" /><a className="btn sm" href={client.url(`/event-photos/${photo.id}`)} target="_blank" rel="noreferrer">Open full size</a></footer>
    </Modal>
  )
}

// ── people and departments ─────────────────────────────────────
/** A searchable list to pick people (and, if given, whole departments). */
function Picker({ meta, people = [], teams = [], onPeople, onTeams, showTeams, exclude = [], title = 'People' }) {
  const [q, setQ] = useState('')
  const ql = q.trim().toLowerCase()
  // Calm by default: only the people already picked; the rest appear as you type.
  const list = (meta?.people || []).filter((p) => !exclude.includes(p._id) && (ql ? [p.name, p.team, p.title].some((x) => String(x || '').toLowerCase().includes(ql)) : people.includes(p._id)))
  const tlist = (meta?.teams || []).filter((t) => !ql || t.name.toLowerCase().includes(ql))
  const toggle = (arr, x, set) => set(arr.includes(x) ? arr.filter((y) => y !== x) : [...arr, x])
  return (
    <div className="ev-picker">
      <div className="search small"><Icon.search /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a name or department" aria-label="Search people" autoFocus /></div>
      {showTeams && tlist.length > 0 && (
        <div className="ev-pick-group">
          <span className="mono muted">Departments: everyone in it is notified</span>
          <div className="ev-team-chips">
            {tlist.map((t) => <button type="button" key={t.name} className={`chip${teams.includes(t.name) ? ' on' : ''}`} onClick={() => toggle(teams, t.name, onTeams)}>{t.name} <span className="muted">· {t.count}</span></button>)}
          </div>
        </div>
      )}
      <div className="ev-pick-group">
        <span className="mono muted">{title}</span>
        <ul className="ev-pick-list">
          {list.map((p) => (
            <li key={p._id}>
              <label className={people.includes(p._id) ? 'on' : ''}>
                <input type="checkbox" checked={people.includes(p._id)} onChange={() => toggle(people, p._id, onPeople)} />
                <Avatar name={p.name} size={26} />
                <span><b>{p.name}</b><small>{[p.team, p.title].filter(Boolean).join(' · ') || '–'}</small></span>
              </label>
            </li>
          ))}
          {!list.length && <li className="muted small ev-pick-hint">{ql ? 'Nobody matches' : 'Type a name, team or job title to find someone'}</li>}
        </ul>
      </div>
    </div>
  )
}

const Faces = ({ list, max = 4 }) => (
  <span className="ev-faces" title={list.map((a) => a.name).join(', ')}>
    {list.slice(0, max).map((a) => <Avatar key={a.userId} name={a.name} size={24} />)}
    {list.length > max && <span className="ev-more">+{list.length - max}</span>}
  </span>
)

// ── new event / edit ───────────────────────────────────────────
export function EventForm({ client, project, units = [], meta, user, event, onClose, onSaved, onError }) {
  const [f, setF] = useState(event
    ? { type: event.type, typeLabel: event.typeLabel || '', title: event.title, description: event.description || '', priority: event.priority, dueDate: event.dueDate || '' }
    : { type: 'problem', typeLabel: '', title: '', description: '', priority: 'normal', dueDate: '', unitId: '', ownerId: user._id })
  const [assignees, setAssignees] = useState([])
  const [tagTeams, setTagTeams] = useState([])
  const [tagPeople, setTagPeople] = useState([])
  const [photos, setPhotos] = useState([])
  const [more, setMore] = useState(!!event)
  const fileRef = useRef(null)
  const [busy, setBusy] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const addPhotos = async (files) => {
    for (const file of files) {
      try { const p = await shrinkPhoto(file); setPhotos((l) => [...l, { ...p, clientId: uid() }].slice(0, 8)) } catch (err) { onError(err) }
    }
  }
  const save = async (e) => {
    e.preventDefault()
    try {
      if (event) {
        setBusy('Saving…')
        const r = await client.patch(`/project-events/${event._id}`, { ...f, typeLabel: f.type === 'custom' ? f.typeLabel : '' })
        return onSaved(r.event)
      }
      setBusy('Saving…')
      // Photos need the event first: it is created, then the photos go up, then they join the first update.
      const r = await client.post(`/projects/${project._id}/events`, { ...f, typeLabel: f.type === 'custom' ? f.typeLabel : '', assigneeIds: assignees, tagUserIds: tagPeople, tagTeams })
      if (photos.length) {
        const ids = []
        for (let i = 0; i < photos.length; i++) { setBusy(`Sending photo ${i + 1} of ${photos.length}…`); ids.push((await uploadPhoto(client, r.event._id, photos[i])).id) }
        await client.post(`/project-events/${r.event._id}/log`, { text: '', photoIds: ids })
      }
      onSaved(r.event)
    } catch (err) { onError(err); setBusy('') }
  }
  return (
    <Modal title={event ? `Edit ${event.ref}` : `New event · ${project.ref}`} onClose={onClose} wide>
      <form className="form-grid" onSubmit={save}>
        <div className="span2 ev-type-pick" role="radiogroup" aria-label="Type">
          {Object.entries(TYPE).map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={f.type === k} className={`ev-type t-${k}${f.type === k ? ' on' : ''}`} onClick={() => setF({ ...f, type: k })}>{l}</button>)}
        </div>
        {f.type === 'custom' && <label className="span2"><span className="mono">Name the type</span><input value={f.typeLabel} onChange={set('typeLabel')} placeholder="e.g. Calibration, Customer audit, Software update" required /></label>}
        <label className="span2"><span className="mono">What happened, or what needs doing</span><input value={f.title} onChange={set('title')} placeholder={f.type === 'problem' ? 'e.g. Proximity sensor on fixture 2 damaged' : f.type === 'commissioning' ? 'e.g. Initial commissioning, cell 1' : 'A short title'} required autoFocus /></label>
        {!event && (
          <>
            <label><span className="mono">Person in charge</span>
              <select value={f.ownerId} onChange={set('ownerId')}>{(meta?.people || []).map((p) => <option key={p._id} value={p._id}>{p.name}{p._id === user._id ? ' (you)' : ''}{p.team ? ` · ${p.team}` : ''}</option>)}</select>
            </label>
            <label><span className="mono">Priority</span><select value={f.priority} onChange={set('priority')}>{Object.entries(PRIO).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <div className="span2 ev-photo-row">
              <button type="button" className="btn sm" onClick={() => fileRef.current?.click()}><EvIcon.camera />Add photos</button>
              <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addPhotos([...e.target.files]); e.target.value = '' }} />
              {photos.map((p) => <span key={p.clientId} className="ev-chosen"><img src={p.preview} alt="" /><button type="button" aria-label="Remove photo" onClick={() => setPhotos((l) => l.filter((x) => x.clientId !== p.clientId))}><Icon.close /></button></span>)}
              {photos.length > 0 && <span className="muted small">{photos.reduce((n, p) => n + p.kb, 0)} KB in total, made small for the site’s connection</span>}
            </div>
          </>
        )}
        {!event && <button type="button" className="span2 ev-more-btn" onClick={() => setMore(!more)} aria-expanded={more}><EvIcon.chevron />{more ? 'Fewer options' : 'Assign people, tag a department, description, due date'}</button>}
        {more && (
          <>
            <label className="span2"><span className="mono">Description</span><textarea rows={3} value={f.description} onChange={set('description')} placeholder="What you see, what was tried, what is needed" /></label>
            {event && <label><span className="mono">Priority</span><select value={f.priority} onChange={set('priority')}>{Object.entries(PRIO).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
            <label><span className="mono">Due date</span><input type="date" value={f.dueDate} min={event ? undefined : todayStr()} onChange={set('dueDate')} /></label>
            {!event && units.length > 0 && (
              <label><span className="mono">Robot (optional)</span><select value={f.unitId} onChange={set('unitId')}><option value="">None</option>{units.map((u) => <option key={u._id} value={u._id}>{u.serial} · {u.model}</option>)}</select></label>
            )}
            {!event && (
              <div className="span2 ev-form-pick">
                <span className="mono muted">Assign people</span>
                <Picker meta={meta} people={assignees} onPeople={setAssignees} exclude={[f.ownerId]} title="Who works on it" />
                <span className="mono muted">Tag (they are notified, nothing more)</span>
                <Picker meta={meta} people={tagPeople} onPeople={setTagPeople} teams={tagTeams} onTeams={setTagTeams} showTeams exclude={[f.ownerId, ...assignees]} title="People to tag" />
              </div>
            )}
          </>
        )}
        <footer className="span2 modal-actions">
          <span className="grow" />{busy && <span className="muted small">{busy}</span>}
          <button type="button" className="btn sm" onClick={onClose}>Cancel</button>
          <button className="btn primary sm" disabled={!!busy}>{event ? 'Save' : 'Raise event'}</button>
        </footer>
      </form>
    </Modal>
  )
}

function AssignForm({ client, event, meta, onClose, onSaved, onError }) {
  const [ids, setIds] = useState((event.assignees || []).map((a) => a.userId))
  const [owner, setOwner] = useState(event.ownerId)
  const save = async () => {
    const before = new Set((event.assignees || []).map((a) => a.userId))
    try {
      const r = await client.post(`/project-events/${event._id}/assign`, { add: ids.filter((x) => !before.has(x)), remove: [...before].filter((x) => !ids.includes(x)), ownerId: owner })
      onSaved(r.event)
    } catch (err) { onError(err) }
  }
  return (
    <Modal title={`People on ${event.ref}`} onClose={onClose}>
      <div className="form-grid">
        <label className="span2"><span className="mono">Person in charge</span>
          <select value={owner} onChange={(e) => setOwner(e.target.value)}>{(meta?.people || []).map((p) => <option key={p._id} value={p._id}>{p.name}{p.team ? ` · ${p.team}` : ''}</option>)}</select>
        </label>
        <div className="span2"><Picker meta={meta} people={ids} onPeople={setIds} exclude={[owner]} title="Assigned" /></div>
        <footer className="span2 modal-actions"><span className="grow" /><button className="btn sm" onClick={onClose}>Cancel</button><button className="btn primary sm" onClick={save}>Save</button></footer>
      </div>
    </Modal>
  )
}

// ── the composer: an update, photos, tags ──────────────────────
function Composer({ client, event, meta, onPosted, onError }) {
  const [text, setText] = useState('')
  const [photos, setPhotos] = useState([])
  const [tagPeople, setTagPeople] = useState([])
  const [tagTeams, setTagTeams] = useState([])
  const [tagOpen, setTagOpen] = useState(false)
  const [busy, setBusy] = useState('')
  const fileRef = useRef(null)
  const addPhotos = async (files) => {
    setBusy('Preparing photos…')
    for (const file of files) {
      try { const p = await shrinkPhoto(file); setPhotos((l) => [...l, { ...p, clientId: uid() }].slice(0, 8)) } catch (err) { onError(err) }
    }
    setBusy('')
  }
  const names = (meta?.people || []).filter((p) => tagPeople.includes(p._id)).map((p) => p.name)
  const post = async (e) => {
    e.preventDefault()
    if (!text.trim() && !photos.length) return
    try {
      const ids = []
      for (let i = 0; i < photos.length; i++) { setBusy(`Sending photo ${i + 1} of ${photos.length}…`); ids.push((await uploadPhoto(client, event._id, photos[i])).id) }
      setBusy('Posting…')
      const r = await client.post(`/project-events/${event._id}/log`, { text, photoIds: ids, tagUserIds: tagPeople, tagTeams })
      setText(''); setPhotos([]); setTagPeople([]); setTagTeams([]); setTagOpen(false)
      onPosted(r)
    } catch (err) { onError(err) } finally { setBusy('') }
  }
  return (
    <form className="ev-composer" onSubmit={post}>
      <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write an update: what you found, what you need, what was done" aria-label="Update" />
      {photos.length > 0 && (
        <div className="ev-photo-row">
          {photos.map((p) => <span key={p.clientId} className="ev-chosen"><img src={p.preview} alt="" /><button type="button" aria-label="Remove photo" onClick={() => setPhotos((l) => l.filter((x) => x.clientId !== p.clientId))}><Icon.close /></button></span>)}
        </div>
      )}
      {(names.length > 0 || tagTeams.length > 0) && (
        <div className="ev-tags-line">
          <span className="muted small">Notifies</span>
          {names.map((n) => <span key={n} className="ev-tag">@{n}</span>)}
          {tagTeams.map((t) => <span key={t} className="ev-tag team">@{t} <small>department</small></span>)}
        </div>
      )}
      {tagOpen && <Picker meta={meta} people={tagPeople} onPeople={setTagPeople} teams={tagTeams} onTeams={setTagTeams} showTeams title="People" />}
      <div className="ev-comp-bar">
        <button type="button" className="btn sm ghost" onClick={() => fileRef.current?.click()}><EvIcon.camera />Photo</button>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addPhotos([...e.target.files]); e.target.value = '' }} />
        <button type="button" className={`btn sm ghost${tagOpen ? ' on' : ''}`} onClick={() => setTagOpen(!tagOpen)} aria-expanded={tagOpen}><EvIcon.at />Tag someone</button>
        <span className="grow" />
        {busy && <span className="muted small">{busy}</span>}
        <button className="btn primary sm" disabled={!!busy || (!text.trim() && !photos.length)}>Post</button>
      </div>
    </form>
  )
}

// ── timeline ───────────────────────────────────────────────────
function Entry({ client, l, onPhoto }) {
  const system = l.kind !== 'comment' && l.kind !== 'created'
  if (system) {
    return (
      <li className="ev-sys">
        <i className="hist-dot" />
        <div><span><b>{l.by}</b> <span className="pre">{l.text}</span></span><small className="muted" title={fmtDateTime(l.at)}>{timeAgo(l.at)}</small></div>
      </li>
    )
  }
  return (
    <li className="ev-entry">
      <Avatar name={l.by} size={30} />
      <div className="ev-entry-body">
        <header><b>{l.by}</b>{l.kind === 'created' && <span className="muted"> raised this</span>}<time className="muted" title={fmtDateTime(l.at)}>{timeAgo(l.at)}</time></header>
        {l.text && <p className="pre">{l.text}</p>}
        {l.photos?.length > 0 && <div className="ev-photos">{l.photos.map((p) => <Thumb key={p.id} client={client} photo={p} onOpen={onPhoto} />)}</div>}
        {(l.tags?.users?.length > 0 || l.tags?.teams?.length > 0) && (
          <div className="ev-tags-line">
            {l.tags.users.map((t) => <span key={t.userId} className="ev-tag">@{t.name}</span>)}
            {l.tags.teams.map((t) => <span key={t} className="ev-tag team">@{t} <small>department</small></span>)}
          </div>
        )}
      </div>
    </li>
  )
}

// ── one event ──────────────────────────────────────────────────
export function EventDetail({ client, id, meta, can, onBack, onError, notify, version, onChanged }) {
  const [data, setData] = useState(null)
  const [older, setOlder] = useState([])
  const [more, setMore] = useState(false)
  const [details, setDetails] = useState(false)
  const [form, setForm] = useState(null)
  const [photo, setPhoto] = useState(null)
  const load = useCallback(() => client.get(`/project-events/${id}`).then((r) => { setData(r); setMore(r.more && !older.length) }, onError), [client, id, onError]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [load, version])
  // Opening an event reads its notifications.
  useEffect(() => { client.post('/notifications/inbox/read', { eventId: id }).then(() => onChanged?.(), () => {}) }, [client, id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return <div className="loading">Loading…</div>
  const ev = data.event
  const log = [...data.log, ...older]
  const loadOlder = async () => {
    try { const r = await client.get(`/project-events/${id}/log`, { before: log.at(-1).at }); setOlder((o) => [...o, ...r.log]); setMore(r.more) } catch (err) { onError(err) }
  }
  const setStatus = async (status) => {
    try { await client.patch(`/project-events/${id}`, { status }); notify(`${ev.ref}: ${EV_STATUS_LONG[status]}`); load(); onChanged?.() } catch (err) { onError(err) }
  }
  const del = async () => {
    try { await client.del(`/project-events/${id}`); notify(`${ev.ref} deleted`, 'muted'); onChanged?.(); onBack() } catch (err) { onError(err) }
  }
  const overdue = ev.dueDate && OPEN_EV.includes(ev.status) && ev.dueDate < todayStr()
  return (
    <div className="ev-detail">
      <button className="link-btn back-link" onClick={onBack}><Icon.left />All events</button>
      <header className="ev-head">
        <div>
          <span className="ev-head-meta"><span className="mono muted">{ev.ref}</span><TypeChip e={ev} /><Prio p={ev.priority} />{ev.serial && <span className="tag mono">{ev.serial}</span>}</span>
          <h2>{ev.title}</h2>
        </div>
        <div className="ev-head-side">
          {ev.can.status ? (
            <select className={`chip-select ev-status-sel tone-${EV_TONE[ev.status]}`} value={ev.status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
              {Object.entries(EV_STATUS_LONG).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          ) : <EvStatus s={ev.status} />}
        </div>
      </header>

      <div className="ev-facts">
        <div><span className="mono muted">In charge</span><span className="who-chip"><Avatar name={ev.ownerName} size={22} />{ev.ownerName}</span></div>
        <div><span className="mono muted">Assigned</span>{!ev.assignees.length ? <span className="dim small">Nobody yet</span> : ev.assignees.length <= 2
          ? <span className="ev-names">{ev.assignees.map((a) => <span key={a.userId} className="who-chip"><Avatar name={a.name} size={22} />{a.name}</span>)}</span>
          : <span className="ev-names"><Faces list={ev.assignees} /><span className="small muted">{ev.assignees.map((a) => a.name.split(' ')[0]).join(', ')}</span></span>}</div>
        {ev.dueDate && <div><span className="mono muted">Due</span><span className={overdue ? 'bad-text' : ''}>{fmtDay(ev.dueDate)}</span></div>}
        <div className="ev-fact-actions">
          {ev.can.assign && <button className="btn sm" onClick={() => setForm('assign')}><Icon.users />People</button>}
          <button className="btn sm ghost" onClick={() => setDetails(!details)} aria-expanded={details}><EvIcon.chevron />Details</button>
        </div>
      </div>

      {details && (
        <section className="ev-details">
          {ev.description ? <p className="pre">{ev.description}</p> : <p className="dim small">No description.</p>}
          <dl className="ev-dl">
            <div><dt>Raised</dt><dd>{ev.reporterName} · {fmtDateTime(ev.createdAt)}</dd></div>
            <div><dt>Project</dt><dd>{ev.projectRef} · {ev.projectName}</dd></div>
            {ev.assignees.length > 0 && <div><dt>Assigned</dt><dd>{ev.assignees.map((a) => a.name).join(', ')}</dd></div>}
            {ev.teams?.length > 0 && <div><dt>Departments tagged</dt><dd>{ev.teams.join(', ')}</dd></div>}
            <div><dt>Activity</dt><dd>{plural(ev.logCount, 'entry', 'entries')} · {plural(ev.photoCount, 'photo')}</dd></div>
            {ev.closedAt && <div><dt>Closed</dt><dd>{fmtDateTime(ev.closedAt)}</dd></div>}
          </dl>
          <div className="modal-actions">
            {ev.can.edit && <button className="btn sm" onClick={() => setForm('edit')}><Icon.edit />Edit</button>}
            <span className="grow" />
            {ev.can.delete && <button className="link-btn danger" onClick={del}><Icon.trash />Delete this event</button>}
          </div>
        </section>
      )}

      {can('projects.log') && <Composer client={client} event={ev} meta={meta} onError={onError} onPosted={(r) => { notify(r.notified ? `Posted. ${plural(r.notified, 'person', 'people')} notified.` : 'Posted'); setOlder([]); load() }} />}

      <ol className="ev-timeline">
        {log.map((l) => <Entry key={l._id} client={client} l={l} onPhoto={setPhoto} />)}
      </ol>
      {more && <button className="btn sm ev-older" onClick={loadOlder}>Show older updates</button>}

      {form === 'assign' && <AssignForm client={client} event={ev} meta={meta} onError={onError} onClose={() => setForm(null)} onSaved={() => { setForm(null); notify('People updated'); load(); onChanged?.() }} />}
      {form === 'edit' && <EventForm client={client} event={ev} meta={meta} user={{}} onError={onError} onClose={() => setForm(null)} onSaved={() => { setForm(null); notify('Event saved'); load(); onChanged?.() }} />}
      {photo && <PhotoViewer client={client} photo={photo} onClose={() => setPhoto(null)} />}
    </div>
  )
}

// ── list rows ──────────────────────────────────────────────────
export function EventRow({ e, onOpen, showProject }) {
  const overdue = e.dueDate && OPEN_EV.includes(e.status) && e.dueDate < todayStr()
  return (
    <li className={`ev-row st-${e.status}`}>
      <button onClick={() => onOpen(e)}>
        <span className="ev-row-main">
          <span className="ev-row-top"><TypeChip e={e} /><b>{e.title}</b><Prio p={e.priority} /></span>
          <small className="muted">
            {e.ref}{showProject ? ` · ${e.projectName}` : ''}
            {e.lastLog ? ` · ${e.lastLog.by}: ${e.lastLog.text}` : ''}
          </small>
        </span>
        <span className="ev-row-side">
          {e.photoCount > 0 && <span className="muted small ev-cam"><EvIcon.camera />{e.photoCount}</span>}
          {e.assignees?.length > 0 && <Faces list={e.assignees} max={3} />}
          <span className="ev-row-when">
            <EvStatus s={e.status} />
            <small className={overdue ? 'bad-text' : 'muted'}>{overdue ? `due ${fmtDay(e.dueDate, { day: 'numeric', month: 'short' })}` : timeAgo(e.lastActivityAt)}</small>
          </span>
        </span>
      </button>
    </li>
  )
}

/** The Events tab of a project. */
export function ProjectEvents({ client, project, units, user, can, params, setParams, onError, notify, version }) {
  const [list, setList] = useState(null)
  const [counts, setCounts] = useState(null)
  const [meta, setMeta] = useState(null)
  const [filter, setFilter] = useState('open')
  const [creating, setCreating] = useState(false)
  const openId = params.ev
  const load = useCallback(() => client.get(`/projects/${project._id}/events`, { status: filter }).then((r) => { setList(r.events); setCounts(r.counts) }, onError), [client, project._id, filter, onError])
  useEffect(() => { load() }, [load, version])
  useEffect(() => { client.get('/project-events/meta').then(setMeta, onError) }, [client, onError])
  const open = (e) => setParams({ ...params, ev: e._id })
  if (openId) return <EventDetail client={client} id={openId} meta={meta} can={can} onError={onError} notify={notify} version={version} onChanged={load} onBack={() => setParams({ ...params, ev: undefined })} />
  return (
    <section className="ev-list-wrap">
      <div className="toolbar between">
        <div className="toolbar">
          {[['open', `Open${counts ? ` · ${counts.open}` : ''}`], ['closed', 'Done'], ['all', 'All']].map(([k, l]) => <button key={k} className={`chip${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>{l}</button>)}
        </div>
        {can('projects.log') && <button className="btn primary sm" onClick={() => setCreating(true)}><Icon.plus />New event</button>}
      </div>
      {!list ? <div className="loading">Loading…</div> : list.length === 0 ? (
        <div className="card empty"><EvIcon.bolt /><b>{filter === 'open' ? 'Nothing open on this project' : 'No events yet'}</b><span className="muted">Raise an event for commissioning, a problem, a repair or a service visit. Assign people, post photos, and tag whoever has to act.</span></div>
      ) : <ul className="ev-rows card flush">{list.map((e) => <EventRow key={e._id} e={e} onOpen={open} />)}</ul>}
      {creating && <EventForm client={client} project={project} units={units} meta={meta} user={user} onError={onError} onClose={() => setCreating(false)}
        onSaved={(ev) => { setCreating(false); notify(`${ev.ref} raised`); load(); setParams({ ...params, ev: ev._id }) }} />}
    </section>
  )
}

export function useEventMeta(client, onError) {
  const [meta, setMeta] = useState(null)
  useEffect(() => { client.get('/project-events/meta').then(setMeta, onError) }, [client, onError])
  return meta
}
export const reasonLabel = { tagged: 'Tagged you', assigned: 'Assigned', update: 'Update', status: 'Status' }
