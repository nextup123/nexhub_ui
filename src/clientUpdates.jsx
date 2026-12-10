import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon, Modal, fmtDateTime, timeAgo, plural } from './ui'
import { shrinkPhoto, PhotoImg } from './tickets'
import { IN_APP, share, saveFile } from './native'
import './clientUpdates.css'

// Client updates (hub 1.20): from any record (project, robot, bug, ticket, client, enquiry) tell the client's
// POC or owner what was done or what you need from them, with photos, by WhatsApp and / or email.
// Saved groups keep the people so nobody types them again. Every send stays on the record.

export const UIcon = {
  send: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M21 3 10 14" /><path d="M21 3 14.5 21l-4.5-7-7-4.5z" /></svg>,
  wa: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20l1.3-3.9A8 8 0 1 1 8 19z" /><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1.2-1.3-1.8-1-1 .8a4 4 0 0 1-2.4-2.4l.8-1-1-1.8z" /></svg>,
  group: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><circle cx="9" cy="8" r="3.2" /><path d="M3 19c.6-3 3-4.6 6-4.6s5.4 1.6 6 4.6" /><circle cx="17" cy="9" r="2.4" /><path d="M16 14.5c2.4.2 4.3 1.6 4.8 4" /></svg>,
}

const STARTERS = [
  ['Work done', (s) => `Dear Sir/Madam,\n\nThis is to update you that the following work on ${s} is complete:\n- \n\nPhotos attached.`],
  ['Need from you', (s) => `Dear Sir/Madam,\n\nTo continue the work on ${s}, we need the following from your side:\n- \n\nWe can proceed as soon as this is available.`],
  ['Visit planned', (s) => `Dear Sir/Madam,\n\nOur team will visit the site for ${s} on [date] at [time] for:\n- `],
  ['Delay', (s) => `Dear Sir/Madam,\n\nThe work on ${s} is delayed because:\n- \n\nNew expected date: `],
]

const MODE_TEXT = {
  whatsapp: {
    cloud: 'Sent by the hub from your WhatsApp Business number.',
    link: 'Opens WhatsApp with the message ready; you press Send for each person.',
  },
  email: {
    brevo: 'Sent by the hub (Brevo) with the photos attached.',
    resend: 'Sent by the hub (Resend) with the photos attached.',
    smtp: 'Sent by the hub (mail server) with the photos attached.',
    link: 'Opens your mail app with everything filled in.',
  },
}

const fmtPhone = (p) => (!p ? '' : /^91\d{10}$/.test(p) ? `+91 ${p.slice(2, 7)} ${p.slice(7)}` : `+${p}`)
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`)
const keyOf = (r) => r.phone || r.email
const blobToBase64 = (blob) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1] || ''); r.onerror = () => reject(r.error); r.readAsDataURL(blob) })

/** Photos of a sent update as base64, to hand to WhatsApp / the mail app again. */
async function photosOf(client, update) {
  const out = []
  for (const p of update.photos || []) {
    try { const url = await client.image(`/update-photos/${p.id}`); out.push({ name: p.name, data: await blobToBase64(await (await fetch(url)).blob()) }) } catch { /* skipped */ }
  }
  return out
}

function useConfig(client) {
  const [cfg, setCfg] = useState(null)
  useEffect(() => { let live = true; client.get('/updates/config').then((c) => live && setCfg(c), () => {}); return () => { live = false } }, [client])
  return cfg
}

// ── the button every record shows ─────────────────────────────
export function SendUpdateButton({ client, kind, id, notify, onError, className = 'btn sm', label = 'Send update' }) {
  const [open, setOpen] = useState(false)
  if (!id && kind !== 'general') return null
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} title="Tell the client by WhatsApp or email"><UIcon.send />{label}</button>
      {open && <UpdatesModal client={client} kind={kind} id={id} notify={notify} onError={onError} onClose={() => setOpen(false)} />}
    </>
  )
}

export function UpdatesModal({ client, kind, id, notify, onError, onClose }) {
  const cfg = useConfig(client)
  const [subj, setSubj] = useState(null)
  const [tab, setTab] = useState('new')
  const [result, setResult] = useState(null)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let live = true
    client.raw('GET', `/updates/subject?kind=${kind}&id=${encodeURIComponent(id || '')}`).then((s) => { if (!live) return; setSubj(s); if (!s.canSend) setTab('sent') }, (err) => { onError(err); onClose() })
    return () => { live = false }
  }, [client, kind, id, reload])
  const title = subj ? `Client update · ${subj.subject.ref || subj.subject.kindLabel}` : 'Client update'
  return (
    <Modal title={title} onClose={onClose} wide>
      {!subj || !cfg ? <div className="loading">Loading…</div> : (
        <div className="cu">
          <p className="cu-about muted small">{subj.subject.kindLabel}: <b>{subj.subject.label}</b>{subj.subject.clientName ? ` · ${subj.subject.clientName}` : ''}</p>
          <div className="subtabs inline cu-tabs" role="tablist">
            {subj.canSend && <button role="tab" aria-selected={tab === 'new'} className={tab === 'new' ? 'on' : ''} onClick={() => { setTab('new'); setResult(null) }}><UIcon.send />New update</button>}
            <button role="tab" aria-selected={tab === 'sent'} className={tab === 'sent' ? 'on' : ''} onClick={() => setTab('sent')}>Sent{subj.sentCount ? <em>{subj.sentCount}</em> : null}</button>
          </div>
          {!subj.canSend && <p className="banner cu-note"><Icon.shield /><span>Managers and the project team send client updates. You can see what was sent.</span></p>}
          {tab === 'new' && subj.canSend && (result
            ? <SendResult client={client} result={result} cfg={cfg} notify={notify} onAgain={() => setResult(null)} onDone={onClose} />
            : <Composer client={client} subj={subj} cfg={cfg} notify={notify} onError={onError} onSent={(r) => { setResult(r); setReload((n) => n + 1) }} />)}
          {tab === 'sent' && <History client={client} kind={kind} id={subj.subject.id} cfg={cfg} notify={notify} onError={onError} />}
        </div>
      )}
    </Modal>
  )
}

// ── composer ──────────────────────────────────────────────────
function Composer({ client, subj, cfg, notify, onError, onSent }) {
  const label = subj.subject.label
  const [title, setTitle] = useState(`Update: ${label}`.slice(0, 200))
  const [text, setText] = useState('')
  const [photos, setPhotos] = useState([])
  const [picked, setPicked] = useState([]) // recipients
  const [groupIds, setGroupIds] = useState([])
  const [saveAs, setSaveAs] = useState('')
  const [saveOn, setSaveOn] = useState(false)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState('')
  const fileRef = useRef(null)
  const [preparing, setPreparing] = useState(false)

  const has = (r) => picked.some((x) => keyOf(x) === keyOf(r))
  const toggle = (r) => setPicked((l) => (has(r) ? l.filter((x) => keyOf(x) !== keyOf(r)) : [...l, { name: r.name, role: r.role, phone: r.phone, email: r.email }]))
  const addGroup = (g) => {
    setGroupIds((l) => [...new Set([...l, g._id])])
    setPicked((l) => { const out = [...l]; g.members.forEach((m) => { if (!out.some((x) => keyOf(x) === keyOf(m))) out.push(m) }); return out })
  }
  const addPhotos = async (files) => {
    setPreparing(true)
    for (const f of files) {
      try { const p = await shrinkPhoto(f); setPhotos((l) => [...l, { ...p, key: uid() }].slice(0, cfg.maxPhotos || 6)) } catch (err) { onError(err) }
    }
    setPreparing(false)
  }
  const waCount = picked.filter((r) => r.phone).length
  const mailCount = picked.filter((r) => r.email).length

  const send = async (channels) => {
    if (!text.trim() && !photos.length) { onError(new Error('Write the message first')); return }
    if (!picked.length) { onError(new Error('Choose who should get it')); return }
    setBusy(channels.join('+'))
    try {
      const photoIds = []
      for (const p of photos) {
        const r = await client.post('/updates/photos', { name: p.name, type: p.type, data: p.data, thumb: p.thumb, width: p.width, height: p.height })
        photoIds.push(r.photo.id)
      }
      const r = await client.post('/updates', {
        subject: { kind: subj.subject.kind, id: subj.subject.id }, channels, title, text, photoIds, recipients: picked, groupIds,
        ...(saveOn && saveAs.trim() ? { saveGroup: { name: saveAs.trim() } } : {}),
      })
      notify(`${r.update.ref} ${channels.length === 2 ? 'sent by WhatsApp and email' : channels[0] === 'whatsapp' ? 'ready on WhatsApp' : 'ready by email'}`)
      onSent({ ...r, localPhotos: photos.map((p) => ({ name: p.name, data: p.data })) })
    } catch (err) { onError(err) } finally { setBusy('') }
  }

  const groupsHere = subj.groups.filter((g) => g.forThisClient)
  const otherGroups = subj.groups.filter((g) => !g.forThisClient)
  return (
    <div className="cu-compose">
      <div className="cu-starters">
        <span className="mono muted">Start from</span>
        {STARTERS.map(([l, f]) => <button key={l} type="button" className="chip-btn" onClick={() => setText(f(label))}>{l}</button>)}
      </div>
      <div className="form-grid">
        <label className="span2"><span className="mono">Title / email subject</span><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} /></label>
        <label className="span2"><span className="mono">Message</span>
          <textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} maxLength={3000} placeholder="What was done, or what you need from the client before you can continue." />
        </label>
        <div className="span2 ev-photo-row">
          <button type="button" className="btn sm" onClick={() => fileRef.current?.click()} disabled={photos.length >= (cfg.maxPhotos || 6)}><Icon.plus />{preparing ? 'Preparing…' : 'Add photos'}</button>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addPhotos([...e.target.files]); e.target.value = '' }} />
          {photos.map((p) => <span key={p.key} className="ev-chosen"><img src={p.preview} alt="" /><button type="button" aria-label="Remove photo" onClick={() => setPhotos((l) => l.filter((x) => x.key !== p.key))}><Icon.close /></button></span>)}
          <span className="muted small">{photos.length ? `${photos.length} of ${cfg.maxPhotos || 6}` : `Up to ${cfg.maxPhotos || 6} photos`}</span>
        </div>
      </div>

      <section className="cu-to">
        <div className="cu-to-h"><span className="mono muted">Send to</span>{picked.length > 0 && <span className="muted small">{plural(picked.length, 'person', 'people')} · {waCount} on WhatsApp · {mailCount} by email</span>}</div>
        {picked.length > 0 ? (
          <ul className="cu-chips">
            {picked.map((r) => (
              <li key={keyOf(r)} className="cu-chip">
                <span><b>{r.name || fmtPhone(r.phone) || r.email}</b>{r.role ? <small> · {r.role}</small> : null}</span>
                <span className="cu-chip-ch">{r.phone && <i title={fmtPhone(r.phone)}><UIcon.wa /></i>}{r.email && <i title={r.email}><Icon.mail /></i>}</span>
                <button type="button" aria-label={`Remove ${r.name}`} onClick={() => toggle(r)}><Icon.close /></button>
              </li>
            ))}
          </ul>
        ) : <p className="muted small cu-empty">Nobody yet. Pick a saved group or people below.</p>}

        {(groupsHere.length > 0 || otherGroups.length > 0) && (
          <div className="cu-groups">
            <span className="mono muted">Saved groups</span>
            <div>
              {[...groupsHere, ...otherGroups].slice(0, 30).map((g) => (
                <button key={g._id} type="button" className={`chip-btn${groupIds.includes(g._id) ? ' on' : ''}${g.forThisClient ? ' here' : ''}`} onClick={() => addGroup(g)} title={g.members.map((m) => m.name || m.email || fmtPhone(m.phone)).join(', ')}>
                  <UIcon.group />{g.name}<small>{g.members.length}</small>
                </button>
              ))}
            </div>
          </div>
        )}

        {subj.contacts.length > 0 && (
          <div className="cu-contacts">
            <span className="mono muted">{subj.subject.clientName ? `${subj.subject.clientName} contacts` : 'Contacts on this record'}</span>
            <ul>
              {subj.contacts.map((c) => (
                <li key={keyOf(c)}><label className={has(c) ? 'on' : ''}><input type="checkbox" checked={has(c)} onChange={() => toggle(c)} />
                  <span><b>{c.name || 'No name'}</b>{c.role ? <small> · {c.role}</small> : null}<small className="cu-addr">{[fmtPhone(c.phone), c.email].filter(Boolean).join(' · ')}</small></span>
                </label></li>
              ))}
            </ul>
          </div>
        )}

        {adding ? <AddPerson countryCode={cfg.countryCode} onAdd={(r) => { setPicked((l) => (l.some((x) => keyOf(x) === keyOf(r)) ? l : [...l, r])); setAdding(false) }} onCancel={() => setAdding(false)} />
          : <button type="button" className="link-btn cu-add" onClick={() => setAdding(true)}><Icon.plus />Add someone else</button>}

        {picked.length > 0 && (
          <div className="cu-save">
            <label className="check"><input type="checkbox" checked={saveOn} onChange={(e) => { setSaveOn(e.target.checked); if (e.target.checked && !saveAs) setSaveAs(subj.subject.clientName ? `${subj.subject.clientName} team` : '') }} /> Save these people as a group</label>
            {saveOn && <input value={saveAs} onChange={(e) => setSaveAs(e.target.value)} placeholder="Group name, e.g. Verma POC + owner" maxLength={80} />}
          </div>
        )}
      </section>

      <footer className="cu-send">
        <div className="cu-modes muted small">
          <span><UIcon.wa />{MODE_TEXT.whatsapp[cfg.whatsapp.mode]}</span>
          <span><Icon.mail />{MODE_TEXT.email[cfg.email.mode]}{cfg.email.fromMissing ? ' (EMAIL_FROM missing on the hub)' : ''}</span>
        </div>
        <div className="cu-btns">
          <button type="button" className="btn" disabled={!!busy || !waCount} onClick={() => send(['whatsapp'])}><UIcon.wa />{busy === 'whatsapp' ? 'Sending…' : 'WhatsApp'}</button>
          <button type="button" className="btn" disabled={!!busy || !mailCount} onClick={() => send(['email'])}><Icon.mail />{busy === 'email' ? 'Sending…' : 'Email'}</button>
          <button type="button" className="btn primary" disabled={!!busy || !waCount || !mailCount} onClick={() => send(['whatsapp', 'email'])}><UIcon.send />{busy === 'whatsapp+email' ? 'Sending…' : 'Send both'}</button>
        </div>
      </footer>
    </div>
  )
}

function AddPerson({ onAdd, onCancel, countryCode }) {
  const [f, setF] = useState({ name: '', role: '', phone: '', email: '' })
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const ok = f.phone.replace(/\D/g, '').length >= 8 || /\S+@\S+\.\S+/.test(f.email)
  return (
    <div className="cu-addform form-grid compact">
      <label><span className="mono">Name</span><input value={f.name} onChange={set('name')} autoFocus /></label>
      <label><span className="mono">Role</span><input value={f.role} onChange={set('role')} placeholder="Owner, POC, maintenance…" /></label>
      <label><span className="mono">WhatsApp number</span><input value={f.phone} onChange={set('phone')} inputMode="tel" placeholder={`98xxxxxxxx (adds +${countryCode})`} /></label>
      <label><span className="mono">Email</span><input value={f.email} onChange={set('email')} inputMode="email" /></label>
      <div className="span2 modal-actions"><button type="button" className="btn sm primary" disabled={!ok} onClick={() => onAdd({ ...f, phone: f.phone.trim(), email: f.email.trim().toLowerCase() })}>Add</button><button type="button" className="btn sm" onClick={onCancel}>Cancel</button></div>
    </div>
  )
}

// ── after sending: results, and links when the hub does not send itself ──
const ST_LABEL = { sent: 'Sent', failed: 'Failed', link: 'Not opened yet', opened: 'Opened on WhatsApp', nobody: 'Nobody to send to', partly: 'Partly sent' }
const DELIVERY = { sent: 'Sent', delivered: 'Delivered', read: 'Read', failed: 'Failed' }

function OpenWhatsApp({ client, update, r, localPhotos, onOpened }) {
  const url = useMemo(() => `https://wa.me/${r.phone}?text=${encodeURIComponent([update.title ? `*${update.title}*` : '', update.text, `— ${update.by}`].filter(Boolean).join('\n\n'))}`, [update, r])
  const withPhotos = share.whatsAppWithPhotos() && (update.photos || []).length > 0
  const mark = () => client.post(`/updates/${update._id}/opened`, { channel: 'whatsapp', phone: r.phone }).then((x) => onOpened?.(x.update), () => {})
  if (withPhotos) {
    return <button type="button" className="btn sm" onClick={async () => { const pics = localPhotos || await photosOf(client, update); const text = [update.title ? `*${update.title}*` : '', update.text, `— ${update.by}`].filter(Boolean).join('\n\n'); if (share.whatsApp(r.phone, text, pics)) mark() }}><UIcon.wa />Open WhatsApp</button>
  }
  return <a className="btn sm" href={url} target="_blank" rel="noreferrer" onClick={mark}><UIcon.wa />Open WhatsApp</a>
}

function OpenMail({ client, update, links, localPhotos, onOpened }) {
  const mark = () => client.post(`/updates/${update._id}/opened`, { channel: 'email' }).then((x) => onOpened?.(x.update), () => {})
  const to = update.email?.to || []
  const body = `${update.text}\n\n— ${update.by}`
  if (share.emailWithPhotos()) {
    return <button type="button" className="btn sm" onClick={async () => { const pics = localPhotos || await photosOf(client, update); if (share.email(to, update.title, body, pics)) mark() }}><Icon.mail />Open mail app</button>
  }
  return (
    <>
      <a className="btn sm" href={links?.email} onClick={mark}><Icon.mail />Open mail app</a>
      {(update.photos || []).length > 0 && <button type="button" className="btn sm ghost" onClick={async () => { const pics = localPhotos || await photosOf(client, update); for (const p of pics) await saveFile(p.name, new Blob([Uint8Array.from(atob(p.data), (c) => c.charCodeAt(0))], { type: 'image/jpeg' })) }}><Icon.download />Save photos to attach</button>}
    </>
  )
}

function ChannelResults({ client, update, links, localPhotos, onChanged, onRetry, retrying }) {
  const wa = update.whatsapp
  const em = update.email
  return (
    <div className="cu-results">
      {wa && (
        <div className="cu-res">
          <div className="cu-res-h"><UIcon.wa /><b>WhatsApp</b><span className={`cu-st st-${wa.status}`}>{wa.mode === 'link' ? 'Opens on your phone' : ST_LABEL[wa.status] || wa.status}</span>
            {update.canSend && ['failed', 'partly'].includes(wa.status) && <button type="button" className="btn sm ghost" disabled={retrying} onClick={() => onRetry('whatsapp')}>Try the failed again</button>}</div>
          <ul>
            {(wa.results || []).map((r, i) => (
              <li key={r.phone || i}>
                <span><b>{r.name || fmtPhone(r.phone)}</b>{r.phone && <small> · {fmtPhone(r.phone)}</small>}</span>
                <span className={`cu-st st-${r.status}`}>{r.delivery ? DELIVERY[r.delivery] : ST_LABEL[r.status] || r.status}</span>
                {r.error && <small className="cu-err">{r.error}</small>}
                {r.photos?.failed > 0 && <small className="cu-err">{r.photos.failed} photo{r.photos.failed === 1 ? '' : 's'} not sent: {r.photos.error}</small>}
                {update.canSend && r.phone && ['link', 'opened'].includes(r.status) && <OpenWhatsApp client={client} update={update} r={r} localPhotos={localPhotos} onOpened={onChanged} />}
              </li>
            ))}
          </ul>
        </div>
      )}
      {em && (
        <div className="cu-res">
          <div className="cu-res-h"><Icon.mail /><b>Email</b><span className={`cu-st st-${em.status}`}>{em.status === 'link' ? 'Opens in your mail app' : em.status === 'opened' ? 'Opened in the mail app' : ST_LABEL[em.status] || em.status}</span>
            {update.canSend && em.status === 'failed' && <button type="button" className="btn sm ghost" disabled={retrying} onClick={() => onRetry('email')}>Try again</button>}</div>
          {em.to && <p className="small muted">{em.to.join(', ')}</p>}
          {em.error && <small className="cu-err">{em.error}</small>}
          {update.canSend && ['link', 'opened'].includes(em.status) && <div className="cu-row"><OpenMail client={client} update={update} links={links} localPhotos={localPhotos} onOpened={onChanged} /></div>}
        </div>
      )}
    </div>
  )
}

function SendResult({ client, result, notify, onAgain, onDone }) {
  const [u, setU] = useState(result.update)
  const [links, setLinks] = useState(result.links)
  const [retrying, setRetrying] = useState(false)
  const retry = async (channel) => {
    setRetrying(true)
    try { const r = await client.post(`/updates/${u._id}/retry`, { channel }); setU(r.update); setLinks(r.links); notify('Tried again') } catch (err) { notify(err.message, 'bad') } finally { setRetrying(false) }
  }
  const anyLink = u.whatsapp?.mode === 'link' || u.email?.mode === 'link'
  return (
    <div className="cu-done">
      <p className="cu-done-h"><Icon.check /><b>{u.ref}</b> saved on this record{result.savedGroup ? `, group “${result.savedGroup.name}” saved` : ''}.</p>
      {anyLink && <p className="muted small">{IN_APP ? 'Tap each button: WhatsApp / the mail app opens with the text and photos; press Send there.' : 'Tap each button: WhatsApp / your mail app opens with the text; press Send there. Photos: on a computer attach them yourself (use “Save photos”), or send from the Android app, which adds them.'}</p>}
      <ChannelResults client={client} update={u} links={links} localPhotos={result.localPhotos} onChanged={setU} onRetry={retry} retrying={retrying} />
      {!IN_APP && typeof navigator !== 'undefined' && navigator.share && <button type="button" className="link-btn" onClick={() => share.web(links.shareText, result.localPhotos)}>Share with another app…</button>}
      <footer className="modal-actions"><span className="grow" /><button type="button" className="btn sm" onClick={onAgain}>Write another</button><button type="button" className="btn sm primary" onClick={onDone}>Done</button></footer>
    </div>
  )
}

// ── what was sent on a record ─────────────────────────────────
function UpdateCard({ client, u: initial, showRecord, go, notify }) {
  const [u, setU] = useState(initial)
  const [open, setOpen] = useState(false)
  const [links, setLinks] = useState(null)
  const [retrying, setRetrying] = useState(false)
  useEffect(() => setU(initial), [initial])
  const toggle = async () => {
    setOpen((o) => !o)
    if (!links && u.canSend) { try { const r = await client.raw('GET', `/updates/${u._id}`); setLinks(r.links); setU(r.update) } catch { /* shown without links */ } }
  }
  const retry = async (channel) => {
    setRetrying(true)
    try { const r = await client.post(`/updates/${u._id}/retry`, { channel }); setU(r.update); setLinks(r.links); notify?.('Tried again') } catch (err) { notify?.(err.message, 'bad') } finally { setRetrying(false) }
  }
  const pill = (ch, st) => <span className={`cu-st st-${st}`}>{ch === 'whatsapp' ? <UIcon.wa /> : <Icon.mail />}{st === 'link' ? 'by hand' : ST_LABEL[st] || st}</span>
  return (
    <li className={`cu-card${open ? ' open' : ''}`}>
      <button type="button" className="cu-card-h" onClick={toggle}>
        <span className="mono muted">{u.ref}</span>
        <b>{u.title || u.text.slice(0, 80)}</b>
        <span className="cu-card-pills">{u.whatsapp && pill('whatsapp', u.whatsapp.status)}{u.email && pill('email', u.email.status)}</span>
        <small className="muted">{u.by} · {timeAgo(u.at)} · {u.recipients.map((r) => r.name || 'someone').join(', ')}</small>
        {showRecord && <small className="muted">{u.subject.label}</small>}
      </button>
      {open && (
        <div className="cu-card-b">
          {showRecord && go && u.subject.kind !== 'general' && <button type="button" className="link-btn" onClick={() => go(...recordRoute(u.subject))}>Open {u.subject.label}</button>}
          <p className="cu-text">{u.text}</p>
          {(u.photos || []).length > 0 && <div className="cu-thumbs">{u.photos.map((p) => <span key={p.id} className="ev-thumb"><PhotoImg client={client} path={`/update-photos/${p.id}?size=thumb`} alt={p.name} /></span>)}</div>}
          <p className="muted small">{fmtDateTime(u.at)}</p>
          <ChannelResults client={client} update={u} links={links} onChanged={setU} onRetry={retry} retrying={retrying} />
        </div>
      )}
    </li>
  )
}

function recordRoute(s) {
  if (s.kind === 'project') return ['projects', { id: s.id }]
  if (s.kind === 'robot') return ['production', { id: s.id }]
  if (s.kind === 'bug') return ['bugs', { id: s.id }]
  if (s.kind === 'ticket') return ['tickets', { id: s.id }]
  if (s.kind === 'client') return ['clients', { id: s.id }]
  if (s.kind === 'enquiry') return ['enquiries', { id: s.id }]
  return ['home', {}]
}

function History({ client, kind, id, notify, onError }) {
  const [data, setData] = useState(null)
  useEffect(() => {
    let live = true
    client.raw('GET', `/updates?kind=${kind}&id=${encodeURIComponent(id || '')}`).then((d) => live && setData(d), onError)
    return () => { live = false }
  }, [client, kind, id])
  if (!data) return <div className="loading">Loading…</div>
  if (!data.updates.length) return <p className="empty-s">Nothing sent from here yet.</p>
  return <ul className="cu-list">{data.updates.map((u) => <UpdateCard key={u._id} client={client} u={u} notify={notify} />)}</ul>
}

// ── the page: everything sent, saved groups, setup ────────────
export default function ClientUpdatesPage({ client, can, go, onError, notify, version }) {
  const cfg = useConfig(client)
  const [tab, setTab] = useState('sent')
  const [q, setQ] = useState('')
  const [channel, setChannel] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)
  const [newOpen, setNewOpen] = useState(false)
  useEffect(() => {
    if (tab !== 'sent') return undefined
    let live = true
    const t = setTimeout(() => {
      const qs = new URLSearchParams({ ...(q.trim() ? { q: q.trim() } : {}), ...(channel ? { channel } : {}), page: String(page) })
      client.raw('GET', `/updates?${qs}`).then((d) => live && setData(d), onError)
    }, q ? 250 : 0)
    return () => { live = false; clearTimeout(t) }
  }, [client, tab, q, channel, page, version])
  const manager = can('updates.send')
  return (
    <div className="page cu-page">
      <div className="toolbar between">
        <div><span className="mono muted">Work</span><h1>Client updates<span className="muted">{data ? `, ${data.total} sent` : ''}.</span></h1></div>
        {manager && <button className="btn primary" onClick={() => setNewOpen(true)}><UIcon.send />New general update</button>}
      </div>
      <p className="muted cu-intro">Open any project, robot, bug, ticket, client or enquiry and press <b>Send update</b> to tell the client what was done or what you need. Everything sent is listed here.</p>
      <div className="subtabs inline cu-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'sent'} className={tab === 'sent' ? 'on' : ''} onClick={() => setTab('sent')}>Sent</button>
        <button role="tab" aria-selected={tab === 'groups'} className={tab === 'groups' ? 'on' : ''} onClick={() => setTab('groups')}><UIcon.group />Saved groups</button>
        {manager && <button role="tab" aria-selected={tab === 'setup'} className={tab === 'setup' ? 'on' : ''} onClick={() => setTab('setup')}><Icon.settings />Setup</button>}
      </div>
      {tab === 'sent' && (
        <>
          <div className="toolbar cu-filters">
            <div className="search small"><Icon.search /><input value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} placeholder="Search a message, record or person" aria-label="Search updates" /></div>
            <select className="chip-select" value={channel} onChange={(e) => { setChannel(e.target.value); setPage(1) }} aria-label="Channel"><option value="">WhatsApp and email</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option></select>
          </div>
          {!data ? <div className="loading">Loading…</div> : data.updates.length ? (
            <>
              <ul className="cu-list">{data.updates.map((u) => <UpdateCard key={u._id} client={client} u={u} showRecord go={go} notify={notify} />)}</ul>
              {data.total > data.pageSize && <div className="modal-actions"><button className="btn sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</button><span className="muted small">Page {page}</span><button className="btn sm" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>Older</button></div>}
            </>
          ) : <div className="empty"><UIcon.send /><b>Nothing sent yet</b><span>Updates you send from a record show here.</span></div>}
        </>
      )}
      {tab === 'groups' && <Groups client={client} onError={onError} notify={notify} />}
      {tab === 'setup' && cfg && <Setup cfg={cfg} />}
      {newOpen && <UpdatesModal client={client} kind="general" id="" notify={notify} onError={onError} onClose={() => setNewOpen(false)} />}
    </div>
  )
}

function Groups({ client, onError, notify }) {
  const [list, setList] = useState(null)
  const [edit, setEdit] = useState(null)
  const [clients, setClients] = useState([])
  const load = () => client.raw('GET', '/update-groups').then((d) => setList(d.groups), onError)
  useEffect(() => { load(); client.get('/clients').then((d) => setClients(d.clients || []), () => {}) }, [client])
  const remove = async (g) => {
    if (!window.confirm(`Delete the group “${g.name}”?`)) return
    try { await client.del(`/update-groups/${g._id}`); notify('Group deleted', 'muted'); load() } catch (err) { onError(err) }
  }
  if (!list) return <div className="loading">Loading…</div>
  return (
    <div className="cu-groups-page">
      <div className="toolbar between"><span className="muted small">{plural(list.length, 'group')}. A group made for a client is offered first on all of that client's records.</span><button className="btn sm primary" onClick={() => setEdit({ name: '', clientId: '', members: [{ name: '', role: '', phone: '', email: '' }] })}><Icon.plus />New group</button></div>
      {list.length ? (
        <ul className="cu-glist">
          {list.map((g) => (
            <li key={g._id}>
              <div><b>{g.name}</b>{g.clientName && <span className="tag">{g.clientName}</span>}<small className="muted"> · by {g.createdBy}</small></div>
              <ul>{g.members.map((m) => <li key={m.phone || m.email}><span>{m.name || 'No name'}{m.role ? <small className="muted"> · {m.role}</small> : null}</span><small className="muted">{[fmtPhone(m.phone), m.email].filter(Boolean).join(' · ')}</small></li>)}</ul>
              <div className="modal-actions"><button className="btn sm" onClick={() => setEdit({ ...g, clientId: g.clientId || '' })}><Icon.edit />Edit</button><button className="btn sm danger-ghost" onClick={() => remove(g)}><Icon.trash />Delete</button></div>
            </li>
          ))}
        </ul>
      ) : <p className="empty-s">No groups yet. Make one here, or tick “Save these people as a group” when you send an update.</p>}
      {edit && <GroupForm client={client} item={edit} clients={clients} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); notify('Group saved') }} onError={onError} />}
    </div>
  )
}

function GroupForm({ client, item, clients, onClose, onSaved, onError }) {
  const [f, setF] = useState(item)
  const [busy, setBusy] = useState(false)
  const setM = (i, k, v) => setF((x) => ({ ...x, members: x.members.map((m, j) => (j === i ? { ...m, [k]: v } : m)) }))
  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    const body = { name: f.name, clientId: f.clientId || null, members: f.members.filter((m) => m.phone || m.email) }
    try { if (item._id) await client.put(`/update-groups/${item._id}`, body); else await client.post('/update-groups', body); onSaved() } catch (err) { onError(err) } finally { setBusy(false) }
  }
  return (
    <Modal title={item._id ? 'Edit group' : 'New group'} onClose={onClose} wide>
      <form className="form-grid" onSubmit={save}>
        <label><span className="mono">Group name</span><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={80} placeholder="Verma POC + owner" /></label>
        <label><span className="mono">For client</span><select value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })} disabled={!!item._id}><option value="">Any client</option>{clients.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}</select></label>
        {f.members.map((m, i) => (
          <div key={i} className="span2 cu-member">
            <input value={m.name} onChange={(e) => setM(i, 'name', e.target.value)} placeholder="Name" aria-label="Name" />
            <input value={m.role} onChange={(e) => setM(i, 'role', e.target.value)} placeholder="Role" aria-label="Role" />
            <input value={m.phone} onChange={(e) => setM(i, 'phone', e.target.value)} placeholder="WhatsApp number" inputMode="tel" aria-label="WhatsApp number" />
            <input value={m.email} onChange={(e) => setM(i, 'email', e.target.value)} placeholder="Email" inputMode="email" aria-label="Email" />
            <button type="button" className="icon-btn" aria-label="Remove" onClick={() => setF({ ...f, members: f.members.filter((_, j) => j !== i) })}><Icon.close /></button>
          </div>
        ))}
        <div className="span2"><button type="button" className="link-btn" onClick={() => setF({ ...f, members: [...f.members, { name: '', role: '', phone: '', email: '' }] })}><Icon.plus />Add a person</button></div>
        <footer className="span2 modal-actions"><span className="grow" /><button type="button" className="btn sm" onClick={onClose}>Cancel</button><button className="btn sm primary" disabled={busy}>{busy ? 'Saving…' : 'Save group'}</button></footer>
      </form>
    </Modal>
  )
}

function Setup({ cfg }) {
  const waOn = cfg.whatsapp.mode === 'cloud'
  const mailOn = cfg.email.mode !== 'link'
  return (
    <div className="cu-setup">
      <section className={`cu-setup-card${waOn ? ' on' : ''}`}>
        <h3><UIcon.wa />WhatsApp: {waOn ? `sent by the hub${cfg.whatsapp.template ? ` (template ${cfg.whatsapp.template})` : ' (no template: only within 24 hours of the client\'s last message)'}` : 'opens WhatsApp on your phone'}</h3>
        {waOn ? <p className="muted small">Photos go as extra images; WhatsApp only delivers them if the client wrote to your business number in the last 24 hours. For delivered / read ticks set WHATSAPP_VERIFY_TOKEN and the webhook in Meta.</p> : (
          <p className="muted small">Free and works now: you press Send in WhatsApp for each person (the Android app adds the photos). To let the hub send by itself, set WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_TEMPLATE on Render (needs a Meta business account and an approved template; Meta charges a small amount per template message). See the API README, Release 1.20.</p>
        )}
      </section>
      <section className={`cu-setup-card${mailOn ? ' on' : ''}`}>
        <h3><Icon.mail />Email: {mailOn ? `sent by the hub (${cfg.email.mode})${cfg.email.from ? ` from ${cfg.email.from}` : ''}` : 'opens your mail app'}</h3>
        {cfg.email.fromMissing && <p className="cu-err small">EMAIL_FROM is not set on the hub, so emails fail until it is.</p>}
        {!mailOn && <p className="muted small">To let the hub send with the photos attached: make a free Brevo account, verify your sender address, then set BREVO_API_KEY and EMAIL_FROM on Render. (Gmail SMTP does not work on Render's free plan, which blocks mail ports.)</p>}
      </section>
    </div>
  )
}
