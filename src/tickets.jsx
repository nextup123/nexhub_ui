// Tickets (hub 1.15, "project events" before): anything that needs people to act, anywhere in the company.
// A ticket is about one thing: a robot (in the build or delivered), a project, equipment on a project, a
// tagged asset, a stock item, a client, or nothing in particular. HR, leads and founders put someone in
// charge with a team under them; the person in charge builds a task list; the team moves the tasks
// (pending, in progress, on hold, waiting approval, done, not done); photos and updates go on the timeline.
//
// Kept calm on purpose: a list shows one line per ticket; a ticket opens with what you act on first.

import { useCallback, useEffect, useRef, useState } from 'react'
import './events.css'
import { Avatar, Icon, Modal, fmtDateTime, fmtDay, plural, timeAgo, todayStr } from './ui'
import { SendUpdateButton } from './clientUpdates'

export const TYPE = { problem: 'Problem', repair: 'Repair', production: 'Production issue', quality: 'Quality', service: 'Service', commissioning: 'Commissioning', installation: 'Installation', inspection: 'Inspection', training: 'Training', request: 'Request', custom: 'Other' }
export const T_STATUS = { open: 'Open', in_progress: 'In progress', on_hold: 'On hold', waiting_approval: 'Waiting approval', resolved: 'Resolved', closed: 'Closed', waiting: 'On hold' }
const T_TONE = { open: 'bad', in_progress: 'new', on_hold: 'progress', waiting_approval: 'progress', resolved: 'good', closed: 'muted', waiting: 'progress' }
const PRIO = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' }
export const OPEN_T = ['open', 'in_progress', 'on_hold', 'waiting_approval']
export const TASK_ST = { pending: 'Pending', in_progress: 'In progress', on_hold: 'On hold', waiting_approval: 'Waiting approval', done: 'Done', not_done: 'Not done' }
const TASK_TONE = { pending: 'muted', in_progress: 'new', on_hold: 'progress', waiting_approval: 'progress', done: 'good', not_done: 'bad' }
export const SUBJECT = { robot: 'Robot', project: 'Project', equipment: 'Equipment', asset: 'Tagged asset', item: 'Stock item', client: 'Client', general: 'General' }

export const typeName = (e) => (e.type === 'custom' ? e.typeLabel || 'Other' : TYPE[e.type] || e.type)
export const TStatus = ({ s }) => <span className={`pill tone-${T_TONE[s] || 'muted'}`}><i />{T_STATUS[s] || s}</span>
export const EvStatus = TStatus
const Prio = ({ p }) => (p === 'high' || p === 'urgent' ? <span className={`ev-prio p-${p}`}>{PRIO[p]}</span> : null)
export const TypeChip = ({ e }) => <span className={`ev-type t-${e.type}`}>{typeName(e)}</span>

export const TIcon = {
  ticket: () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v3a2 2 0 0 0 0 4v3a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-3a2 2 0 0 0 0-4z" /><path d="M14.5 6v12" strokeDasharray="1.6 2.4" /></svg>,
  bolt: () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M13 3L5 13.5h6L10 21l8-10.5h-6z" /></svg>,
  camera: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13.5" r="3.5" /></svg>,
  at: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="4" /><path d="M16 8v5a2.5 2.5 0 0 0 5 0v-1a9 9 0 1 0-3.5 7.1" /></svg>,
  bell: () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></svg>,
  chevron: () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>,
  tasks: () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6.5l1.6 1.6L8.5 5M4 12.5l1.6 1.6 2.9-3.1M4 18.5h4.5M11.5 6.5H20M11.5 12.5H20M11.5 18.5H20" /></svg>,
  crown: () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8l4 4 4-6 4 6 4-4-2 10H6z" /></svg>,
}
export const EvIcon = TIcon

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
async function uploadPhoto(client, ticketId, p) {
  const body = { name: p.name, type: p.type, data: p.data, thumb: p.thumb, width: p.width, height: p.height, clientPhotoId: p.clientId }
  let last
  for (let i = 0; i < 3; i++) {
    try { return (await client.post(`/tickets/${ticketId}/photos`, body)).photo } catch (err) { last = err; if (err.status && err.status < 500) break; await new Promise((r) => setTimeout(r, 800 * (i + 1))) }
  }
  throw last
}

// Photos are loaded with the sign-in token (the hub no longer serves them to a bare link).
export function PhotoImg({ client, path, alt }) {
  const [src, setSrc] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    setFailed(false)
    client.image(path).then((u) => { if (live) setSrc(u) }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [client, path])
  if (failed) return <span className="muted small">Photo not available</span>
  return src ? <img src={src} alt={alt} /> : <span className="muted small">Loading…</span>
}
function Thumb({ client, photo, onOpen }) {
  return (
    <button type="button" className="ev-thumb" onClick={() => onOpen(photo)} title={photo.name}>
      <PhotoImg client={client} path={`/ticket-photos/${photo.id}?size=thumb`} alt={photo.name} />
    </button>
  )
}
function PhotoViewer({ client, photo, onClose }) {
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try { await client.download(`/ticket-photos/${photo.id}`, undefined, photo.name) } catch { /* shown as nothing saved */ } finally { setBusy(false) }
  }
  return (
    <Modal title={photo.name} onClose={onClose} wide>
      <div className="ev-viewer"><PhotoImg client={client} path={`/ticket-photos/${photo.id}`} alt={photo.name} /></div>
      <footer className="modal-actions"><span className="grow" /><button type="button" className="btn sm" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save full size'}</button></footer>
    </Modal>
  )
}
function PhotoPicker({ photos, setPhotos, onError, label = 'Add photos' }) {
  const fileRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const add = async (files) => {
    setBusy(true)
    for (const file of files) {
      try { const p = await shrinkPhoto(file); setPhotos((l) => [...l, { ...p, clientId: uid() }].slice(0, 8)) } catch (err) { onError(err) }
    }
    setBusy(false)
  }
  return (
    <div className="span2 ev-photo-row">
      <button type="button" className="btn sm" onClick={() => fileRef.current?.click()}><TIcon.camera />{busy ? 'Preparing…' : label}</button>
      <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { add([...e.target.files]); e.target.value = '' }} />
      {photos.map((p) => <span key={p.clientId} className="ev-chosen"><img src={p.preview} alt="" /><button type="button" aria-label="Remove photo" onClick={() => setPhotos((l) => l.filter((x) => x.clientId !== p.clientId))}><Icon.close /></button></span>)}
      {photos.length > 0 && <span className="muted small">{photos.reduce((n, p) => n + p.kb, 0)} KB in total</span>}
    </div>
  )
}

// ── people and departments ─────────────────────────────────────
/** A searchable list to pick people (and, if given, whole departments). */
export function Picker({ meta, people = [], teams = [], onPeople, onTeams, showTeams, exclude = [], title = 'People', single }) {
  const [q, setQ] = useState('')
  const ql = q.trim().toLowerCase()
  const list = (meta?.people || []).filter((p) => !exclude.includes(p._id) && (ql ? [p.name, p.team, p.title].some((x) => String(x || '').toLowerCase().includes(ql)) : people.includes(p._id)))
  const tlist = (meta?.teams || []).filter((t) => !ql || t.name.toLowerCase().includes(ql))
  const toggle = (arr, x, set) => set(single ? (arr.includes(x) ? [] : [x]) : arr.includes(x) ? arr.filter((y) => y !== x) : [...arr, x])
  return (
    <div className="ev-picker">
      <div className="search small"><Icon.search /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a name or department" aria-label="Search people" /></div>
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
const PersonSelect = ({ meta, value, onChange, empty = 'Nobody yet', label }) => (
  <select value={value || ''} onChange={(e) => onChange(e.target.value)} aria-label={label}>
    <option value="">{empty}</option>
    {(meta?.people || []).map((p) => <option key={p._id} value={p._id}>{p.name}{p.team ? ` · ${p.team}` : ''}</option>)}
  </select>
)

// ── what a ticket is about ─────────────────────────────────────
const KIND_ORDER = ['robot', 'project', 'equipment', 'asset', 'item', 'client', 'general']
export function SubjectPicker({ client, value, onChange, can }) {
  const [kind, setKind] = useState(value?.kind && value.kind !== 'general' ? value.kind : 'robot')
  const [q, setQ] = useState('')
  const [list, setList] = useState(null)
  const [open, setOpen] = useState(!value)
  useEffect(() => {
    if (!open || kind === 'general') return undefined
    const t = setTimeout(() => client.get('/tickets/subjects', { kind, q }).then((r) => setList(r.subjects), () => setList([])), q ? 220 : 0)
    return () => clearTimeout(t)
  }, [client, kind, q, open])
  const kinds = KIND_ORDER.filter((k) => k !== 'client' || can?.('clients.view'))
  if (value && !open) {
    return (
      <div className="tk-subject-chosen">
        <span className={`tk-kind k-${value.kind}`}>{SUBJECT[value.kind]}</span>
        <b>{value.label}</b>{value.hint && <small className="muted">{value.hint}</small>}
        <button type="button" className="link-btn" onClick={() => { setOpen(true); setList(null) }}>Change</button>
      </div>
    )
  }
  return (
    <div className="tk-subject">
      <div className="tk-kinds" role="radiogroup" aria-label="What is it about">
        {kinds.map((k) => <button type="button" key={k} role="radio" aria-checked={kind === k} className={`chip${kind === k ? ' on' : ''}`} onClick={() => { setKind(k); setList(null); if (k === 'general') { onChange({ kind: 'general', id: null, label: 'General' }); setOpen(false) } }}>{SUBJECT[k]}</button>)}
      </div>
      {kind !== 'general' && (
        <>
          <div className="search small"><Icon.search /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={kind === 'robot' ? 'Serial or model: C5-0042, NexR20…' : kind === 'asset' ? 'Tag or name: NX-000123, servo…' : kind === 'item' ? 'Stock ref or name: EE-4, relay…' : 'Search'} aria-label="Search" /></div>
          <ul className="tk-sub-list">
            {!list ? <li className="muted small">Loading…</li> : !list.length ? <li className="muted small">{q ? 'Nothing matches' : kind === 'asset' ? 'Type a tag or a name' : 'Nothing here yet'}</li> : list.map((s) => (
              <li key={`${s.kind}${s.id}`}><button type="button" onClick={() => { onChange(s); setOpen(false) }}><b>{s.label}</b>{s.hint && <small className="muted">{s.hint}</small>}</button></li>
            ))}
          </ul>
        </>
      )}
      {value && <button type="button" className="link-btn" onClick={() => setOpen(false)}>Keep {value.label}</button>}
    </div>
  )
}

// ── new ticket / edit ──────────────────────────────────────────
/** preset: { kind, id, label, projectId } the ticket is about (fixed when raised from a robot or project page). */
export function TicketForm({ client, meta, user, can, ticket, preset, onClose, onSaved, onError }) {
  const [f, setF] = useState(ticket
    ? { type: ticket.type, typeLabel: ticket.typeLabel || '', title: ticket.title, description: ticket.description || '', priority: ticket.priority, dueDate: ticket.dueDate || '' }
    : { type: preset?.kind === 'robot' ? 'production' : 'problem', typeLabel: '', title: '', description: '', priority: 'normal', dueDate: '', ownerId: '' })
  const [subject, setSubject] = useState(ticket ? ticket.subject : preset || null)
  const [assignees, setAssignees] = useState([])
  const [tagTeams, setTagTeams] = useState([])
  const [tagPeople, setTagPeople] = useState([])
  const [photos, setPhotos] = useState([])
  const [self, setSelf] = useState(false)
  const [more, setMore] = useState(!!ticket)
  const [busy, setBusy] = useState('')
  const manager = !!meta?.canAssign
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async (e) => {
    e.preventDefault()
    if (!subject) return onError(new Error('Pick what the ticket is about (or General)'))
    try {
      setBusy('Saving…')
      if (ticket) {
        const changed = subject.id !== ticket.subject?.id || subject.kind !== ticket.subject?.kind
        const r = await client.patch(`/tickets/${ticket._id}`, { ...f, typeLabel: f.type === 'custom' ? f.typeLabel : '', ...(changed ? { subject } : {}) })
        return onSaved(r.ticket)
      }
      const r = await client.post('/tickets', { ...f, typeLabel: f.type === 'custom' ? f.typeLabel : '', subject, assigneeIds: assignees, tagUserIds: tagPeople, tagTeams, selfOwner: !manager && self })
      if (photos.length) {
        const ids = []
        for (let i = 0; i < photos.length; i++) { setBusy(`Sending photo ${i + 1} of ${photos.length}…`); ids.push((await uploadPhoto(client, r.ticket._id, photos[i])).id) }
        await client.post(`/tickets/${r.ticket._id}/log`, { text: '', photoIds: ids })
      }
      onSaved(r.ticket)
    } catch (err) { onError(err); setBusy('') }
  }
  return (
    <Modal title={ticket ? `Edit ${ticket.ref}` : preset ? `New ticket · ${preset.label}` : 'New ticket'} onClose={onClose} wide>
      <form className="form-grid" onSubmit={save}>
        <div className="span2 ev-type-pick" role="radiogroup" aria-label="Type">
          {Object.entries(TYPE).map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={f.type === k} className={`ev-type t-${k}${f.type === k ? ' on' : ''}`} onClick={() => setF({ ...f, type: k })}>{l}</button>)}
        </div>
        {f.type === 'custom' && <label className="span2"><span className="mono">Name the type</span><input value={f.typeLabel} onChange={set('typeLabel')} placeholder="e.g. Calibration, Customer audit, Software update" required /></label>}
        <label className="span2"><span className="mono">What happened, or what needs doing</span><input value={f.title} onChange={set('title')} placeholder={f.type === 'production' ? 'e.g. J3 gearbox noisy during burn-in' : f.type === 'commissioning' ? 'e.g. Initial commissioning, cell 1' : 'A short title'} required autoFocus /></label>
        <div className="span2 tk-field"><span className="mono muted">About</span>
          {preset && !ticket ? <div className="tk-subject-chosen"><span className={`tk-kind k-${preset.kind}`}>{SUBJECT[preset.kind]}</span><b>{preset.label}</b></div>
            : <SubjectPicker client={client} value={subject} onChange={setSubject} can={can} />}
        </div>
        {!ticket && (
          <>
            {manager ? (
              <label><span className="mono">Person in charge</span><PersonSelect meta={meta} value={f.ownerId} onChange={(v) => setF({ ...f, ownerId: v })} empty="Decide later" label="Person in charge" /></label>
            ) : (
              <label className="tk-self"><span className="mono">Who handles it</span><span className="tk-check"><input type="checkbox" checked={self} onChange={(e) => setSelf(e.target.checked)} />I will handle it myself</span><small className="muted">{self ? 'You are in charge. HR or a lead can still change that.' : 'HR, your lead or a founder puts someone in charge and is told now.'}</small></label>
            )}
            <label><span className="mono">Priority</span><select value={f.priority} onChange={set('priority')}>{Object.entries(PRIO).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <PhotoPicker photos={photos} setPhotos={setPhotos} onError={onError} />
          </>
        )}
        {!ticket && <button type="button" className="span2 ev-more-btn" onClick={() => setMore(!more)} aria-expanded={more}><TIcon.chevron />{more ? 'Fewer options' : manager ? 'Team, tags, description, due date' : 'Tag people or a department, description, due date'}</button>}
        {more && (
          <>
            <label className="span2"><span className="mono">Description</span><textarea rows={3} value={f.description} onChange={set('description')} placeholder="What you see, what was tried, what is needed" /></label>
            {ticket && <label><span className="mono">Priority</span><select value={f.priority} onChange={set('priority')}>{Object.entries(PRIO).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
            <label><span className="mono">Due date</span><input type="date" value={f.dueDate} min={ticket ? undefined : todayStr()} onChange={set('dueDate')} /></label>
            {!ticket && (
              <div className="span2 ev-form-pick">
                {manager && <><span className="mono muted">Team (they work under the person in charge)</span><Picker meta={meta} people={assignees} onPeople={setAssignees} exclude={[f.ownerId]} title="Team" /></>}
                <span className="mono muted">Tag (they are notified, nothing more)</span>
                <Picker meta={meta} people={tagPeople} onPeople={setTagPeople} teams={tagTeams} onTeams={setTagTeams} showTeams exclude={[f.ownerId, ...assignees]} title="People to tag" />
              </div>
            )}
          </>
        )}
        <footer className="span2 modal-actions">
          <span className="grow" />{busy && <span className="muted small">{busy}</span>}
          <button type="button" className="btn sm" onClick={onClose}>Cancel</button>
          <button className="btn primary sm" disabled={!!busy}>{ticket ? 'Save' : 'Raise ticket'}</button>
        </footer>
      </form>
    </Modal>
  )
}

/** A department of a ticket's work: pick a known one or type another. */
function DeptInput({ meta, value, onChange, label = 'Department', id }) {
  const listId = `dept-${id || 'x'}`
  return (
    <>
      <input className="tk-dept-in" list={listId} value={value} onChange={(e) => onChange(e.target.value)} placeholder="General" aria-label={label} />
      <datalist id={listId}>{(meta?.departments || []).map((d) => <option key={d} value={d} />)}</datalist>
    </>
  )
}
const deptOfTeam = (meta, team) => (meta?.departments || []).find((d) => d.toLowerCase() === String(team || '').toLowerCase()) || ''

function AssignForm({ client, ticket, meta, onClose, onSaved, onError }) {
  const [ids, setIds] = useState((ticket.assignees || []).map((a) => a.userId))
  const [owner, setOwner] = useState(ticket.ownerId || '')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const was = Object.fromEntries((ticket.assignees || []).map((a) => [a.userId, a.department || '']))
  const [depts, setDepts] = useState(was)
  const person = (id) => (meta?.people || []).find((p) => p._id === id)
  const deptFor = (id) => (id in depts ? depts[id] : deptOfTeam(meta, person(id)?.team))
  const save = async () => {
    const before = new Set((ticket.assignees || []).map((a) => a.userId))
    const moved = Object.fromEntries(ids.filter((x) => before.has(x) && (depts[x] || '') !== (was[x] || '')).map((x) => [x, depts[x] || '']))
    setBusy(true)
    try {
      const r = await client.post(`/tickets/${ticket._id}/assign`, {
        add: ids.filter((x) => !before.has(x)).map((x) => ({ userId: x, department: deptFor(x) })),
        remove: [...before].filter((x) => !ids.includes(x)), departments: moved, ownerId: owner || undefined, note,
      })
      onSaved(r.ticket)
    } catch (err) { onError(err); setBusy(false) }
  }
  return (
    <Modal title={`Who works on ${ticket.ref}`} onClose={onClose} wide>
      <div className="form-grid">
        <label className="span2"><span className="mono">Person in charge{!ticket.can.owner && ' (HR, a lead or a founder changes this)'}</span>
          <select value={owner} onChange={(e) => setOwner(e.target.value)} disabled={!ticket.can.owner}>
            <option value="">Nobody yet</option>
            {(meta?.people || []).map((p) => <option key={p._id} value={p._id}>{p.name}{p.team ? ` · ${p.team}` : ''}</option>)}
          </select>
        </label>
        <div className="span2"><Picker meta={meta} people={ids} onPeople={setIds} exclude={[owner]} title="Team under them" /></div>
        {ids.length > 0 && (
          <div className="span2 tk-dept-grid">
            <span className="mono muted">Department of each person on this ticket. They see only their department's tasks; the person in charge sees all.</span>
            {ids.map((x) => (
              <label key={x} className="tk-dept-row"><span><Avatar name={person(x)?.name || '?'} size={20} />{person(x)?.name || 'Someone'}</span>
                <DeptInput meta={meta} id={x} value={deptFor(x)} onChange={(v) => setDepts((d) => ({ ...d, [x]: v }))} label={`Department of ${person(x)?.name || ''}`} /></label>
            ))}
          </div>
        )}
        <label className="span2"><span className="mono">Note for them (optional)</span><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Check the gearbox first, the robot ships Monday" /></label>
        <footer className="span2 modal-actions"><span className="grow" /><button className="btn sm" onClick={onClose}>Cancel</button><button className="btn primary sm" onClick={save} disabled={busy || (!owner && !ids.length)}>Save</button></footer>
      </div>
    </Modal>
  )
}

// ── the task list ──────────────────────────────────────────────
function TaskRow({ client, ticket, task, meta, onChanged, onError, runner, onPinged }) {
  const [open, setOpen] = useState(false)
  const [ask, setAsk] = useState(null) // a status that takes a short note first
  const [note, setNote] = useState('')
  const waiting = task.status === 'waiting_approval'
  const send = async (status, text = '') => {
    try { await client.patch(`/tickets/${ticket._id}/tasks/${task._id}`, { status, note: text }); setAsk(null); setNote(''); onChanged() } catch (err) { onError(err) }
  }
  const setStatus = (status) => (['waiting_approval', 'on_hold', 'not_done'].includes(status) ? setAsk(status) : send(status))
  const reassign = async (assigneeId) => { try { await client.patch(`/tickets/${ticket._id}/tasks/${task._id}`, { assigneeId }); onChanged() } catch (err) { onError(err) } }
  const [dept, setDept] = useState(task.department || '')
  const moveDept = async () => { try { await client.patch(`/tickets/${ticket._id}/tasks/${task._id}`, { department: dept }); onChanged() } catch (err) { onError(err) } }
  const ping = async () => { try { const r = await client.post(`/tickets/${ticket._id}/ping`, { taskIds: [task._id] }); onPinged?.(r) } catch (err) { onError(err) } }
  const remove = async () => { try { await client.del(`/tickets/${ticket._id}/tasks/${task._id}`); onChanged() } catch (err) { onError(err) } }
  const overdue = task.dueDate && !['done', 'not_done'].includes(task.status) && task.dueDate < todayStr()
  return (
    <li className={`tk-task s-${task.status}`}>
      <button type="button" className={`tk-tick tone-${TASK_TONE[task.status]}`} disabled={!task.canWork || (waiting && !runner)} onClick={() => setStatus(task.status === 'done' ? 'pending' : waiting ? 'done' : task.status === 'pending' ? 'in_progress' : 'done')}
        title={waiting && !runner ? 'Waiting for the person in charge to approve' : 'Next step'} aria-label={`${task.text}: ${TASK_ST[task.status]}`}>
        {task.status === 'done' ? <Icon.check /> : task.status === 'not_done' ? <Icon.close /> : <i />}
      </button>
      <div className="tk-task-main">
        <button type="button" className="tk-task-text" onClick={() => setOpen(!open)} aria-expanded={open}>{task.text}</button>
        <small className="muted">
          {task.assigneeName ? <span className="tk-who"><Avatar name={task.assigneeName} size={16} />{task.assigneeName}</span> : task.department ? `Anyone in ${task.department}` : 'Anyone on the team'}
          {task.dueDate && <span className={overdue ? 'bad-text' : ''}> · due {fmtDay(task.dueDate, { day: 'numeric', month: 'short' })}</span>}
          {task.history?.length > 1 && <span> · {TASK_ST[task.status].toLowerCase()} by {task.history.at(-1).by.split(' ')[0]}, {timeAgo(task.history.at(-1).at)}</span>}
        </small>
        {ask && (
          <form className="tk-ask" onSubmit={(e) => { e.preventDefault(); send(ask, note) }}>
            <input autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder={ask === 'on_hold' ? 'Why is it on hold? (optional)' : ask === 'not_done' ? 'Why not done? (optional)' : 'What should be checked? (optional)'} aria-label="Note" />
            <button className="btn primary sm">{TASK_ST[ask]}</button>
            <button type="button" className="btn sm ghost" onClick={() => { setAsk(null); setNote('') }}>Cancel</button>
          </form>
        )}
        {open && (
          <div className="tk-task-more">
            <ol className="tk-task-hist">{[...(task.history || [])].reverse().map((h, i) => <li key={i}><i className={`dot tone-${TASK_TONE[h.status]}`} /><b>{TASK_ST[h.status]}</b> <span className="muted">{h.by} · {fmtDateTime(h.at)}</span>{h.note && <span className="pre"> · {h.note}</span>}</li>)}</ol>
            {runner && (
              <div className="tk-task-tools">
                <label><span className="mono muted">Given to</span><PersonSelect meta={meta} value={task.assigneeId} onChange={reassign} empty="Anyone on the team" label="Given to" /></label>
                <label><span className="mono muted">Department</span><span className="tk-inline"><DeptInput meta={meta} id={task._id} value={dept} onChange={setDept} />{dept !== (task.department || '') && <button type="button" className="btn sm" onClick={moveDept}>Move</button>}</span></label>
                {task.assigneeId && !['done', 'not_done'].includes(task.status) && <button type="button" className="btn sm ghost" onClick={ping}><TIcon.bell />Ask {task.assigneeName?.split(' ')[0]} for an update</button>}
                <button type="button" className="link-btn danger" onClick={remove}><Icon.trash />Remove task</button>
              </div>
            )}
          </div>
        )}
      </div>
      {task.canWork && !(waiting && !runner) ? (
        <select className={`chip-select tk-st-sel tone-${TASK_TONE[task.status]}`} value={task.status} onChange={(e) => setStatus(e.target.value)} aria-label="Task status">
          {Object.entries(TASK_ST).map(([k, l]) => <option key={k} value={k} disabled={waiting && !runner && (k === 'done' || k === 'not_done')}>{l}</option>)}
        </select>
      ) : <span className={`pill tone-${TASK_TONE[task.status]}`}><i />{TASK_ST[task.status]}</span>}
    </li>
  )
}

function PingBar({ client, ticket, meta, onError, notify, departments }) {
  const [open, setOpen] = useState(false)
  const [dept, setDept] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const r = await client.post(`/tickets/${ticket._id}/ping`, { department: dept || undefined, text })
      notify(`Asked ${r.names.join(', ')} for a status update`); setOpen(false); setText('')
    } catch (err) { onError(err) } finally { setBusy(false) }
  }
  if (!open) return <button type="button" className="btn sm ghost" onClick={() => setOpen(true)}><TIcon.bell />Ask for status</button>
  return (
    <form className="tk-ping" onSubmit={send}>
      <select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Who">
        <option value="">Everyone with an open task</option>
        {departments.map((d) => <option key={d} value={d}>All of {d}</option>)}
      </select>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Message (optional), e.g. Customer visit tomorrow 10:00" aria-label="Message" />
      <button className="btn primary sm" disabled={busy}>Send</button>
      <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>Cancel</button>
    </form>
  )
}

function TaskList({ client, ticket, tasks, meta, onChanged, onError, notify }) {
  const [text, setText] = useState('')
  const [who, setWho] = useState('')
  const [due, setDue] = useState('')
  const [dept, setDept] = useState(null) // null: from the person it is given to
  const [busy, setBusy] = useState(false)
  const memberDept = (id) => (ticket.assignees || []).find((a) => a.userId === id)?.department || ''
  const departments = [...new Set([...(ticket.assignees || []).map((a) => a.department), ...tasks.map((k) => k.department)].filter(Boolean))].sort()
  const groups = [...new Set(tasks.map((k) => k.department || ''))].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)))
  const grouped = groups.length > 1 || (groups[0] || '') !== ''
  const runner = ticket.can.tasks
  const done = tasks.filter((t) => t.status === 'done').length
  const waiting = tasks.filter((t) => t.status === 'waiting_approval').length
  const add = async (e) => {
    e.preventDefault()
    const lines = text.split('\n').map((x) => x.trim()).filter(Boolean)
    if (!lines.length) return
    setBusy(true)
    const department = dept !== null ? dept : memberDept(who)
    try { await client.post(`/tickets/${ticket._id}/tasks`, { texts: lines, assigneeId: who || undefined, dueDate: due || undefined, department }); setText(''); notify(lines.length > 1 ? `${lines.length} tasks added` : 'Task added'); onChanged() } catch (err) { onError(err) } finally { setBusy(false) }
  }
  const pinged = (r) => notify(`Asked ${r.names.join(', ')} for a status update`)
  const rowOf = (t) => <TaskRow key={t._id} client={client} ticket={ticket} task={t} meta={meta} runner={runner} onChanged={onChanged} onError={onError} onPinged={pinged} />
  if (!tasks.length && !runner && !ticket.hiddenTasks) return null
  return (
    <section className="tk-tasks">
      <header>
        <h3><TIcon.tasks />Tasks</h3>
        {tasks.length > 0 && <span className="muted small">{done} of {tasks.length} done{waiting ? ` · ${waiting} waiting approval` : ''}</span>}
        {tasks.length > 0 && <span className="tk-bar" aria-hidden="true"><i style={{ width: `${(done / tasks.length) * 100}%` }} /></span>}
        {ticket.can.ping && (ticket.assignees || []).length > 0 && <PingBar client={client} ticket={ticket} meta={meta} onError={onError} notify={notify} departments={departments} />}
      </header>
      {ticket.hiddenTasks > 0 && <p className="muted small tk-hidden-note"><Icon.shield /> {plural(ticket.hiddenTasks, 'task')} of other departments {ticket.hiddenTasks === 1 ? 'is' : 'are'} not shown to you{ticket.myDepartments?.length ? ` (you are in ${ticket.myDepartments.join(', ')} on this ticket)` : ''}.</p>}
      {tasks.length > 0 && !grouped && <ul className="tk-task-list">{tasks.map(rowOf)}</ul>}
      {tasks.length > 0 && grouped && groups.map((g) => {
        const list = tasks.filter((k) => (k.department || '') === g)
        const gd = list.filter((k) => k.status === 'done').length
        return (
          <div key={g || 'general'} className="tk-dept-group">
            <h4><span className={`tk-dept-chip${g ? '' : ' general'}`}>{g || 'General'}</span><span className="muted small">{gd}/{list.length} done</span></h4>
            <ul className="tk-task-list">{list.map(rowOf)}</ul>
          </div>
        )
      })}
      {runner && (
        <form className="tk-add" onSubmit={add}>
          <textarea rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder={tasks.length ? 'Add a task (one per line for several)' : 'Build the task list: one task per line'} aria-label="New task"
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !text.includes('\n')) { e.preventDefault(); add(e) } }} />
          <PersonSelect meta={{ people: (meta?.people || []).filter((p) => p._id === ticket.ownerId || (ticket.assignees || []).some((a) => a.userId === p._id)) }} value={who} onChange={(v) => { setWho(v); setDept(null) }} empty="Anyone on the team" label="Give it to" />
          <DeptInput meta={meta} id="new-task" value={dept !== null ? dept : memberDept(who)} onChange={setDept} label="Department of the task" />
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" />
          <button className="btn primary sm" disabled={busy || !text.trim()}><Icon.plus />Add</button>
        </form>
      )}
    </section>
  )
}

// ── the composer: an update, photos, tags ──────────────────────
function Composer({ client, ticket, meta, onPosted, onError }) {
  const [text, setText] = useState('')
  const [only, setOnly] = useState('')
  const canDepts = ticket.can?.seeAll ? [...new Set((ticket.assignees || []).map((a) => a.department).filter(Boolean))] : (ticket.myDepartments || [])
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
      for (let i = 0; i < photos.length; i++) { setBusy(`Sending photo ${i + 1} of ${photos.length}…`); ids.push((await uploadPhoto(client, ticket._id, photos[i])).id) }
      setBusy('Posting…')
      const r = await client.post(`/tickets/${ticket._id}/log`, { text, photoIds: ids, tagUserIds: tagPeople, tagTeams, department: only || undefined })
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
        <button type="button" className="btn sm ghost" onClick={() => fileRef.current?.click()}><TIcon.camera />Photo</button>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addPhotos([...e.target.files]); e.target.value = '' }} />
        <button type="button" className={`btn sm ghost${tagOpen ? ' on' : ''}`} onClick={() => setTagOpen(!tagOpen)} aria-expanded={tagOpen}><TIcon.at />Tag someone</button>
        {canDepts.length > 0 && (
          <select className="chip-select tk-only" value={only} onChange={(e) => setOnly(e.target.value)} aria-label="Who sees this update">
            <option value="">Everyone on the ticket</option>
            {canDepts.map((d) => <option key={d} value={d}>{d} only</option>)}
          </select>
        )}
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
      <li className={`ev-sys k-${l.kind}`}>
        <i className="hist-dot" />
        <div><span>{l.kind === 'ping' && <TIcon.bell />}<b>{l.by}</b> <span className="pre">{l.text}</span>{l.department && l.kind === 'ping' && <span className="tk-dept-chip sm">{l.department} only</span>}</span><small className="muted" title={fmtDateTime(l.at)}>{timeAgo(l.at)}</small></div>
      </li>
    )
  }
  return (
    <li className="ev-entry">
      <Avatar name={l.by} size={30} />
      <div className="ev-entry-body">
        <header><b>{l.by}</b>{l.kind === 'created' && <span className="muted"> raised this</span>}{l.department && <span className="tk-dept-chip sm" title="Only this department, the person in charge, whoever raised it and the managers see this">{l.department} only</span>}<time className="muted" title={fmtDateTime(l.at)}>{timeAgo(l.at)}</time></header>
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

/** Where the ticket's subject lives in the hub. */
export function subjectLink(s, t) {
  if (!s) return null
  if (s.kind === 'robot') return ['production', { id: s.id }]
  if (s.kind === 'project') return ['projects', { id: s.id, tab: 'tickets' }]
  if (s.kind === 'equipment') return ['projects', { id: s.projectId || t?.projectId }]
  if (s.kind === 'asset') return ['assets', { id: s.id }]
  if (s.kind === 'item') return ['assets', { q: s.ref }]
  if (s.kind === 'client') return ['clients', { id: s.id }]
  return null
}

// ── one ticket ─────────────────────────────────────────────────
export function TicketDetail({ client, id, meta, user, can, go, onBack, backLabel = 'All tickets', onError, notify, version, onChanged }) {
  const [data, setData] = useState(null)
  const [older, setOlder] = useState([])
  const [more, setMore] = useState(false)
  const [details, setDetails] = useState(false)
  const [form, setForm] = useState(null)
  const [photo, setPhoto] = useState(null)
  const [sure, setSure] = useState(false)
  const load = useCallback(() => client.get(`/tickets/${id}`).then((r) => { setData(r); setMore(r.more && !older.length) }, onError), [client, id, onError]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [load, version])
  useEffect(() => { client.post('/notifications/inbox/read', { ticketId: id }).then(() => onChanged?.(), () => {}) }, [client, id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return <div className="loading">Loading…</div>
  const t = data.ticket
  const log = [...data.log, ...older]
  const changed = () => { client.clear?.(); load(); onChanged?.() }
  const loadOlder = async () => {
    try { const r = await client.get(`/tickets/${t._id}/log`, { before: log.at(-1).at }); setOlder((o) => [...o, ...r.log]); setMore(r.more) } catch (err) { onError(err) }
  }
  const setStatus = async (status) => {
    try { await client.patch(`/tickets/${t._id}`, { status }); notify(`${t.ref}: ${T_STATUS[status]}`); changed() } catch (err) { onError(err) }
  }
  const del = async () => {
    if (!sure) { setSure(true); return }
    try { await client.del(`/tickets/${t._id}`); notify(`${t.ref} deleted`, 'muted'); onChanged?.(); onBack() } catch (err) { onError(err) }
  }
  const overdue = t.dueDate && OPEN_T.includes(t.status) && t.dueDate < todayStr()
  const link = subjectLink(t.subject, t)
  return (
    <div className="ev-detail">
      <button className="link-btn back-link" onClick={onBack}><Icon.left />{backLabel}</button>
      <header className="ev-head">
        <div>
          <span className="ev-head-meta"><span className="mono muted">{t.ref}</span><TypeChip e={t} /><Prio p={t.priority} />{t.oldRef && <span className="muted small" title="Its number before tickets">was {t.oldRef}</span>}</span>
          <h2>{t.title}</h2>
          {t.subject && (
            <span className="tk-about">
              <span className={`tk-kind k-${t.subject.kind}`}>{SUBJECT[t.subject.kind]}</span>
              {link ? <button className="link-btn" onClick={() => go(...link)}>{t.subject.label}</button> : <span>{t.subject.label}</span>}
              {t.projectName && t.subject.kind !== 'project' && <span className="muted small">· {t.projectRef} {t.projectName}</span>}
            </span>
          )}
        </div>
        <div className="ev-head-side">
          {t.can.status ? (
            <select className={`chip-select ev-status-sel tone-${T_TONE[t.status]}`} value={t.status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
              {Object.entries(T_STATUS).filter(([k]) => k !== 'waiting').map(([k, l]) => <option key={k} value={k} disabled={k === 'closed' && !t.can.close}>{l}</option>)}
            </select>
          ) : <>
            <TStatus s={t.status} />
            {t.can.askApproval && t.status !== 'waiting_approval' && <button className="btn sm" onClick={() => setStatus('waiting_approval')} title="Tell the person in charge your part is done">Ask for approval</button>}
          </>}
          <SendUpdateButton client={client} kind="ticket" id={t._id} notify={notify} onError={onError} />
          {t.inCharge && OPEN_T.includes(t.status) && <span className="tk-powers" title="Until the ticket is closed you can build the team, change tasks, set the status and ping people"><TIcon.crown />You are in charge</span>}
        </div>
      </header>

      {!t.ownerId && OPEN_T.includes(t.status) && (
        <div className="tk-needs">
          <TIcon.crown />
          <span><b>Nobody is in charge yet.</b> {t.can.owner ? 'Pick the person in charge and the team under them.' : 'HR, a lead or a founder will pick someone. They have been told.'}</span>
          {t.can.owner && <button className="btn primary sm" onClick={() => setForm('assign')}><Icon.users />Assign</button>}
        </div>
      )}

      <div className="ev-facts">
        <div><span className="mono muted">In charge</span>{t.ownerName ? <span className="who-chip"><Avatar name={t.ownerName} size={22} />{t.ownerName}</span> : <span className="dim small">Nobody yet</span>}</div>
        <div><span className="mono muted">Team</span>{!t.assignees.length ? <span className="dim small">Nobody yet</span> : t.assignees.length <= 2
          ? <span className="ev-names">{t.assignees.map((a) => <span key={a.userId} className="who-chip"><Avatar name={a.name} size={22} />{a.name}{a.department && <small className="muted"> · {a.department}</small>}</span>)}</span>
          : <span className="ev-names"><Faces list={t.assignees} /><span className="small muted">{Object.entries(t.assignees.reduce((m, a) => { const k = a.department || 'General'; (m[k] = m[k] || []).push(a.name.split(' ')[0]); return m }, {})).map(([d, n]) => `${d}: ${n.join(', ')}`).join(' · ')}</span></span>}</div>
        {t.dueDate && <div><span className="mono muted">Due</span><span className={overdue ? 'bad-text' : ''}>{fmtDay(t.dueDate)}</span></div>}
        {t.taskCount > 0 && <div><span className="mono muted">Tasks</span><span>{t.taskDone}/{t.taskCount} done</span></div>}
        <div className="ev-fact-actions">
          {t.can.assign && t.ownerId && <button className="btn sm" onClick={() => setForm('assign')}><Icon.users />People</button>}
          <button className="btn sm ghost" onClick={() => setDetails(!details)} aria-expanded={details}><TIcon.chevron />Details</button>
        </div>
      </div>

      {details && (
        <section className="ev-details">
          {t.description ? <p className="pre">{t.description}</p> : <p className="dim small">No description.</p>}
          <dl className="ev-dl">
            <div><dt>Raised</dt><dd>{t.reporterName} · {fmtDateTime(t.createdAt)}</dd></div>
            {t.assignedByName && <div><dt>Assigned by</dt><dd>{t.assignedByName}{t.assignedAt ? ` · ${fmtDateTime(t.assignedAt)}` : ''}</dd></div>}
            <div><dt>About</dt><dd>{SUBJECT[t.subject?.kind] || 'General'} · {t.subject?.label || 'General'}</dd></div>
            {t.projectName && <div><dt>Project</dt><dd>{t.projectRef} · {t.projectName}</dd></div>}
            {t.teams?.length > 0 && <div><dt>Departments tagged</dt><dd>{t.teams.join(', ')}</dd></div>}
            <div><dt>Activity</dt><dd>{plural(t.logCount, 'entry', 'entries')} · {plural(t.photoCount, 'photo')}</dd></div>
            {t.closedAt && <div><dt>Closed</dt><dd>{fmtDateTime(t.closedAt)}</dd></div>}
          </dl>
          <div className="modal-actions">
            {t.can.edit && <button className="btn sm" onClick={() => setForm('edit')}><Icon.edit />Edit</button>}
            <span className="grow" />
            {t.can.delete && <button className="link-btn danger" onClick={del}><Icon.trash />{sure ? `Yes, delete ${t.ref} with its tasks and photos` : 'Delete this ticket'}</button>}
          </div>
        </section>
      )}

      <TaskList client={client} ticket={t} tasks={data.tasks || []} meta={meta} onChanged={changed} onError={onError} notify={notify} />

      {can('tickets.view') && <Composer client={client} ticket={t} meta={meta} onError={onError} onPosted={(r) => { notify(r.notified ? `Posted. ${plural(r.notified, 'person', 'people')} notified.` : 'Posted'); setOlder([]); changed() }} />}

      <ol className="ev-timeline">
        {log.map((l) => <Entry key={l._id} client={client} l={l} onPhoto={setPhoto} />)}
      </ol>
      {more && <button className="btn sm ev-older" onClick={loadOlder}>Show older updates</button>}

      {form === 'assign' && <AssignForm client={client} ticket={t} meta={meta} onError={onError} onClose={() => setForm(null)} onSaved={() => { setForm(null); notify('People updated. They have been told.'); changed() }} />}
      {form === 'edit' && <TicketForm client={client} ticket={t} meta={meta} user={user} can={can} onError={onError} onClose={() => setForm(null)} onSaved={() => { setForm(null); notify('Ticket saved'); changed() }} />}
      {photo && <PhotoViewer client={client} photo={photo} onClose={() => setPhoto(null)} />}
    </div>
  )
}

// ── list rows ──────────────────────────────────────────────────
export function TicketRow({ e, onOpen, showSubject = true }) {
  const overdue = e.dueDate && OPEN_T.includes(e.status) && e.dueDate < todayStr()
  return (
    <li className={`ev-row st-${e.status}`}>
      <button onClick={() => onOpen(e)}>
        <span className="ev-row-main">
          <span className="ev-row-top"><TypeChip e={e} /><b>{e.title}</b><Prio p={e.priority} /></span>
          <small className="muted">
            {e.ref}{showSubject && e.subject ? ` · ${e.subject.label}` : ''}
            {!e.ownerId && OPEN_T.includes(e.status) ? ' · needs someone in charge' : e.ownerName ? ` · ${e.ownerName.split(' ')[0]} in charge` : ''}
            {e.lastLog ? ` · ${e.lastLog.by}: ${e.lastLog.text}` : ''}
          </small>
        </span>
        <span className="ev-row-side">
          {e.taskCount > 0 && <span className="tk-mini" title={`${e.taskDone} of ${e.taskCount} tasks done`}><TIcon.tasks />{e.taskDone}/{e.taskCount}</span>}
          {e.photoCount > 0 && <span className="muted small ev-cam"><TIcon.camera />{e.photoCount}</span>}
          {e.assignees?.length > 0 && <Faces list={e.assignees} max={3} />}
          <span className="ev-row-when">
            <TStatus s={e.status} />
            <small className={overdue ? 'bad-text' : 'muted'}>{overdue ? `due ${fmtDay(e.dueDate, { day: 'numeric', month: 'short' })}` : timeAgo(e.lastActivityAt)}</small>
          </span>
        </span>
      </button>
    </li>
  )
}
export const EventRow = TicketRow

export function useTicketMeta(client, onError) {
  const [meta, setMeta] = useState(null)
  useEffect(() => { client.get('/tickets/meta').then(setMeta, onError) }, [client, onError])
  return meta
}
export const useEventMeta = useTicketMeta

/**
 * The tickets of one thing (a project, a robot…), with "New ticket" for it. Tickets open on the Tickets page.
 * path: '/projects/:id/tickets' or '/units/:id/tickets'; preset: the subject a new ticket is about.
 */
export function LinkedTickets({ client, path, query, noCreate, preset, user, can, go, onError, notify, version, title = 'Tickets', compact, empty }) {
  const [list, setList] = useState(null)
  const [counts, setCounts] = useState(null)
  const [filter, setFilter] = useState('open')
  const [creating, setCreating] = useState(false)
  const meta = useTicketMeta(client, onError)
  const qkey = JSON.stringify(query || {})
  const load = useCallback(() => client.get(path, { ...JSON.parse(qkey), status: filter }).then((r) => { setList(r.tickets); setCounts(r.counts && r.counts.open !== undefined ? r.counts : { open: r.tickets.filter((t) => OPEN_T.includes(t.status)).length }) }, onError), [client, path, qkey, filter, onError])
  useEffect(() => { load() }, [load, version])
  const open = (e) => go('tickets', { id: e._id })
  return (
    <section className={compact ? 'card tk-linked' : 'ev-list-wrap'}>
      <div className={compact ? 'card-h' : 'toolbar between'}>
        {compact ? <h3><TIcon.ticket />{title}{counts?.open ? <em className="tk-count">{counts.open} open</em> : null}</h3> : null}
        <div className="toolbar">
          {[['open', `Open${counts && !compact ? ` · ${counts.open}` : ''}`], ['closed', 'Done'], ['all', 'All']].map(([k, l]) => <button key={k} className={`chip${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>{l}</button>)}
          {can('tickets.create') && !noCreate && <button className="btn primary sm" onClick={() => setCreating(true)}><Icon.plus />{compact ? 'Raise ticket' : 'New ticket'}</button>}
        </div>
      </div>
      {!list ? <div className="loading">Loading…</div> : list.length === 0 ? (
        compact ? <p className="empty-s">{filter === 'open' ? 'No open tickets.' : 'No tickets yet.'} {empty}</p>
          : <div className="card empty"><TIcon.ticket /><b>{filter === 'open' ? 'Nothing open here' : 'No tickets yet'}</b><span className="muted">{empty || 'Raise a ticket for a problem, a repair, commissioning or a service visit. HR or a lead puts someone in charge with a team, and the work is tracked task by task.'}</span></div>
      ) : <ul className={`ev-rows${compact ? '' : ' card flush'}`}>{list.map((e) => <TicketRow key={e._id} e={e} onOpen={open} showSubject={preset?.kind === 'project'} />)}</ul>}
      {creating && <TicketForm client={client} meta={meta} user={user} can={can} preset={preset} onError={onError} onClose={() => setCreating(false)}
        onSaved={(t) => { setCreating(false); notify(`${t.ref} raised`); go('tickets', { id: t._id }) }} />}
    </section>
  )
}

/** The Tickets tab of a project. Old links (?tab=events&ev=…) open the ticket. */
export function ProjectTickets({ client, project, user, can, go, params, onError, notify, version }) {
  useEffect(() => { if (params.ev) go('tickets', { id: params.ev }) }, [params.ev]) // eslint-disable-line react-hooks/exhaustive-deps
  return <LinkedTickets client={client} path={`/projects/${project._id}/tickets`} preset={{ kind: 'project', id: project._id, label: `${project.ref} · ${project.name}` }} user={user} can={can} go={go} onError={onError} notify={notify} version={version}
    empty="Tickets about this project's robots and equipment show here too." />
}
export const ProjectEvents = ProjectTickets

export const reasonLabel = { tagged: 'Tagged you', assigned: 'Assigned', update: 'Update', status: 'Status', triage: 'Needs someone', task: 'Task', approval: 'Approve', ping: 'Status asked', reimbursement: 'Reimbursement' }
