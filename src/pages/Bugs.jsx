import { useCallback, useEffect, useState } from 'react'
import { Avatar, Icon, Modal, fmtDateTime, timeAgo } from '../ui'
import { Picker } from '../tickets'
import { SendUpdateButton } from '../clientUpdates'

const SEV = { critical: ['Critical', 'bad'], high: ['Serious', 'progress'], medium: ['Annoying', 'new'], low: ['Small', 'muted'] }
const ST = { new: 'New', triaged: 'Triaged', need_info: 'Need info', in_progress: 'In progress', fixed: 'Fixed', released: 'Released', closed: 'Closed', wont_fix: "Won't fix", duplicate: 'Duplicate' }
const ST_TONE = { new: 'new', triaged: 'new', need_info: 'progress', in_progress: 'progress', fixed: 'good', released: 'good', closed: 'muted', wont_fix: 'muted', duplicate: 'muted' }
const CAT = { crash: 'Crash', wrong_result: 'Wrong result', drive_communication: 'Drive communication', screen_problem: 'Screen problem', slow: 'Slow', update: 'Update', other: 'Other' }
const Sev = ({ s }) => <span className={`pill tone-${SEV[s]?.[1] || 'muted'}`}><i />{SEV[s]?.[0] || s}</span>
const St = ({ s }) => <span className={`pill tone-${ST_TONE[s] || 'muted'}`}><i />{ST[s] || s}</span>

const FIXER = ['in_progress', 'need_info', 'fixed']

/** Give the bug to someone to fix, with helpers and a note. Every change is kept in the bug's history. */
function AssignBug({ client, bug, people, onSaved, onError, onClose }) {
  const [to, setTo] = useState(bug.assigneeId || '')
  const [helpers, setHelpers] = useState(bug.helperIds || [])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    try { const r = await client.post(`/bugs/${bug.number}/assign`, { assigneeId: to || null, helperIds: helpers, note }); onSaved(r.bug, to ? people.find((p) => p._id === to)?.name : null) } catch (err) { onError(err); setBusy(false) }
  }
  return (
    <Modal title={`Who fixes ${bug.number}`} onClose={onClose} wide>
      <form className="form-grid" onSubmit={save}>
        <label className="span2"><span className="mono">Fixes it</span>
          <select value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">Nobody yet</option>
            {people.map((p) => <option key={p._id} value={p._id}>{p.name}{p.team ? ` · ${p.team}` : ''}</option>)}
          </select>
        </label>
        <div className="span2"><span className="mono muted">Helping (optional)</span><Picker meta={{ people }} people={helpers} onPeople={setHelpers} exclude={[to]} title="Helpers" /></div>
        <label className="span2"><span className="mono">Note for them (optional)</span><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Customer is waiting, reproduce on 3.5.0 first" /></label>
        <footer className="span2 modal-actions"><span className="grow" /><button type="button" className="btn sm" onClick={onClose}>Cancel</button><button className="btn primary sm" disabled={busy}>{bug.assigneeId ? 'Reassign' : 'Assign'}</button></footer>
      </form>
    </Modal>
  )
}

function BugDetail({ number, client, can, people, onError, notify, onChanged, onClose, version }) {
  const [bug, setBug] = useState(null)
  const [text, setText] = useState('')
  const [assign, setAssign] = useState(false)
  useEffect(() => { client.get(`/bugs/${number}`).then((r) => setBug(r.bug), onError) }, [client, number, onError, version])
  useEffect(() => { client.post('/notifications/inbox/read', { bugNumber: number }).then(() => onChanged(), () => {}) }, [client, number]) // eslint-disable-line react-hooks/exhaustive-deps
  const patch = async (body, msg) => { try { const r = await client.patch(`/bugs/${number}`, body); setBug(r.bug); onChanged(); if (msg) notify(msg) } catch (err) { onError(err) } }
  const comment = async (e) => {
    e.preventDefault()
    try { const r = await client.post(`/bugs/${number}/comments`, { text }); setBug((b) => ({ ...b, comments: [...(b.comments || []), r.comment] })); setText('') } catch (err) { onError(err) }
  }
  if (!bug) return <div className="detail"><div className="loading">Loading…</div></div>
  const triage = can('bugs.triage')
  const mayStatus = bug.can?.status ?? triage
  const statuses = Object.entries(ST).filter(([k]) => triage || FIXER.includes(k) || k === bug.status)
  // One history, oldest first: comments, status changes and who it was given to.
  const history = [
    ...(bug.comments || []).map((c) => ({ kind: 'c', at: c.at, c })),
    ...(bug.statusHistory || []).slice(1).map((h) => ({ kind: 's', at: h.at, h })),
    ...(bug.assignHistory || []).map((a) => ({ kind: 'a', at: a.at, a })),
  ].sort((x, y) => new Date(x.at) - new Date(y.at))
  return (
    <article className="detail">
      <header className="detail-h">
        <button className="icon-btn back" onClick={onClose} aria-label="Back to the list"><Icon.back /></button>
        <span className="mono muted">{bug.number} · {bug.appId === 'main_app' ? 'Main application' : 'EtherCAT config tool'} {bug.appVersion ? `v${bug.appVersion}` : ''}</span>
        <div className="detail-tools"><SendUpdateButton client={client} kind="bug" id={bug.number} notify={notify} onError={onError} /><button className="icon-btn close" onClick={onClose} aria-label="Close"><Icon.close /></button></div>
      </header>
      <h2 className="bug-title">{bug.title}</h2>
      <div className="row-meta"><Sev s={bug.severity} /><St s={bug.status} /><span className="tag">{CAT[bug.category]}</span><span className="tag ghost">{bug.frequency === 'always' ? 'Every time' : bug.frequency === 'sometimes' ? 'Sometimes' : 'Once'}</span></div>

      <section className="bug-who">
        <div className="bug-who-main">
          <span className="mono muted">Fixes it</span>
          {bug.assignee ? <span className="who-chip"><Avatar name={bug.assignee} size={24} /><b>{bug.assignee}</b></span> : <span className="dim">Nobody yet</span>}
          {bug.helpers?.length > 0 && <span className="muted small">with {bug.helpers.join(', ')}</span>}
          {bug.assignedBy && <small className="muted">Assigned by {bug.assignedBy} · {timeAgo(bug.assignedAt)}</small>}
        </div>
        {bug.can?.assign && <button className={`btn sm${bug.assigneeId ? '' : ' primary'}`} onClick={() => setAssign(true)}><Icon.users />{bug.assigneeId ? 'Reassign' : 'Assign to someone'}</button>}
      </section>

      {(triage || mayStatus) && (
        <div className="form-grid compact">
          {mayStatus && <label><span className="mono">Status</span><select value={bug.status} onChange={(e) => patch({ status: e.target.value }, `${bug.number}: ${ST[e.target.value]}`)}>{statuses.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
          {triage && <label><span className="mono">Priority</span><select value={bug.priority || ''} onChange={(e) => patch({ priority: e.target.value || null })}><option value="">Not set</option>{Object.entries(SEV).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>}
          {triage && <label><span className="mono">Fixed in version</span><input defaultValue={bug.fixedInVersion || ''} onBlur={(e) => e.target.value !== (bug.fixedInVersion || '') && patch({ fixedInVersion: e.target.value })} placeholder="3.5.1" /></label>}
        </div>
      )}
      <section className="message"><span className="mono muted">What happened</span><p>{bug.description}</p>
        {bug.stepsToReproduce && <><span className="mono muted">What they were doing</span><p className="pre">{bug.stepsToReproduce}</p></>}
      </section>
      <dl className="facts">
        <div><dt><Icon.factory />Machine</dt><dd>{bug.machine?.name || '–'}{bug.machine?.site ? ` · ${bug.machine.site}` : ''}</dd></div>
        <div><dt><Icon.building />Reported by</dt><dd>{bug.reporter?.name || '–'}{bug.reporter?.company ? `, ${bug.reporter.company}` : ''}{bug.reporter?.phone ? <small className="block"><a href={`tel:${bug.reporter.phone.replace(/[^\d+]/g, '')}`}>{bug.reporter.phone}</a></small> : null}</dd></div>
        <div><dt><Icon.clock />Reported</dt><dd>{fmtDateTime(bug.reportedAt || bug.createdAt)}</dd></div>
        <div><dt><Icon.settings />Fixed in</dt><dd>{bug.fixedInVersion ? `v${bug.fixedInVersion}` : <span className="dim">Not yet</span>}</dd></div>
      </dl>
      {bug.attachments?.length > 0 && <div className="shots">{bug.attachments.map((a) => <span key={a.id} className="tag">{a.name}</span>)}</div>}
      <section className="activity">
        <span className="mono muted">History</span>
        <ol>
          <li className="ev"><i className="dot tone-new" /><span>Reported by <b>{bug.reporter?.name || bug.submittedBy || 'the machine'}</b></span><time className="dim">{timeAgo(bug.createdAt)}</time></li>
          {history.map((x, i) => x.kind === 'c' ? (
            <li key={i} className="note"><Avatar name={x.c.author} size={26} /><div><b>{x.c.author}</b> <time className="dim">{timeAgo(x.c.at)}</time>{!x.c.internal && <span className="tag">Visible to the customer</span>}<p>{x.c.text}</p></div></li>
          ) : x.kind === 's' ? (
            <li key={i} className="ev"><i className={`dot tone-${ST_TONE[x.h.status]}`} /><span>Marked <b>{ST[x.h.status]?.toLowerCase()}</b> by {x.h.by}{x.h.note ? <span className="muted"> · {x.h.note}</span> : null}</span><time className="dim" title={fmtDateTime(x.h.at)}>{timeAgo(x.h.at)}</time></li>
          ) : (
            <li key={i} className="ev"><i className="dot tone-new" /><span>{x.a.to ? <>Given to <b>{x.a.to}</b></> : <>Taken off everyone</>}{x.a.helpers?.length ? ` with ${x.a.helpers.join(', ')}` : ''} by {x.a.by}{x.a.note ? <span className="muted"> · “{x.a.note}”</span> : null}</span><time className="dim" title={fmtDateTime(x.a.at)}>{timeAgo(x.a.at)}</time></li>
          ))}
        </ol>
        {can('bugs.comment') && (
          <form className="note-form" onSubmit={comment}>
            <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a comment for the team…" />
            <button className="btn sm" disabled={!text.trim()}>Comment</button>
          </form>
        )}
      </section>
      {assign && <AssignBug client={client} bug={bug} people={people} onError={onError} onClose={() => setAssign(false)} onSaved={(b, name) => { setBug(b); setAssign(false); onChanged(); notify(name ? `${bug.number} given to ${name}. They have been told.` : 'Saved') }} />}
    </article>
  )
}

export default function Bugs({ client, can, params, setParams, onError, notify, version, refreshBadges, badges }) {
  const [data, setData] = useState(null)
  const [q, setQ] = useState(params.q || '')
  const status = params.status || 'open'
  const key = JSON.stringify({ status, appId: params.app, severity: params.severity, q: params.q, assignee: params.mine ? 'me' : undefined })
  const [people, setPeople] = useState([])
  useEffect(() => { client.get('/bugs/people').then((r) => setPeople(r.people), () => {}) }, [client])
  const load = useCallback(() => client.get('/bugs', { ...JSON.parse(key), limit: 100 }).then(setData, onError), [client, key, onError])
  useEffect(() => { load() }, [load, version])
  useEffect(() => { const t = setTimeout(() => { if ((params.q || '') !== q) setParams({ ...params, q }) }, 300); return () => clearTimeout(t) }, [q]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (p) => setParams({ ...params, ...p })
  const apps = badges?.bugs || {}

  return (
    <div className={`inbox${params.n ? ' has-detail' : ''}`}>
      <section className="list-pane">
        <header className="list-h">
          <div className="list-title"><h1>Bug reports</h1><span className="mono muted">{data ? `${data.total} ${status === 'open' ? 'open' : 'listed'}` : '…'}</span></div>
          <div className="subtabs inline">
            {[['', 'All apps'], ...Object.entries(apps).map(([id, a]) => [id, a.name])].map(([id, l]) => (
              <button key={id || 'all'} className={(params.app || '') === id ? 'on' : ''} onClick={() => set({ app: id || undefined, n: undefined })}>{l}{id && apps[id]?.open ? <em>{apps[id].open}</em> : null}</button>
            ))}
          </div>
          <div className="search"><Icon.search /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, number, customer, machine…" aria-label="Search bugs" /></div>
          <div className="filters">
            <select value={status} onChange={(e) => set({ status: e.target.value, n: undefined })} aria-label="Status">
              <option value="open">Open</option><option value="">Everything</option>{Object.entries(ST).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <button className={`chip${params.mine ? ' on' : ''}`} onClick={() => set({ mine: params.mine ? undefined : '1', n: undefined })}><Icon.users />Given to me{badges?.bugsMine ? ` · ${badges.bugsMine}` : ''}</button>
            {Object.entries(SEV).map(([k, [l]]) => <button key={k} className={`chip${params.severity === k ? ' on' : ''}`} onClick={() => set({ severity: params.severity === k ? undefined : k })}>{l}</button>)}
          </div>
        </header>
        <div className="rows">
          {!data ? <div className="loading">Loading…</div> : data.bugs.length === 0 ? (
            <div className="empty"><Icon.bug /><b>No bugs here</b><span className="muted">Nothing matches these filters.</span></div>
          ) : data.bugs.map((b) => (
            <button key={b.number} className={`row${params.n === b.number ? ' sel' : ''}`} onClick={() => set({ n: b.number })}>
              <span className={`sev-bar tone-${SEV[b.severity]?.[1]}`} />
              <span className="row-main">
                <span className="row-top"><b>{b.title}</b><span className="row-time">{timeAgo(b.createdAt)}</span></span>
                <span className="row-co">{b.reporter?.company || b.machine?.name || 'Unknown customer'}</span>
                <span className="row-meta"><Sev s={b.severity} /><St s={b.status} /><span className="tag ghost">{CAT[b.category]}</span>{b.assignee ? <span className="tag who-tag"><Avatar name={b.assignee} size={16} />{b.assignee}</span> : ['new', 'triaged'].includes(b.status) ? <span className="tag ghost">Nobody on it</span> : null}<span className="mono muted ref">{b.number}</span></span>
              </span>
            </button>
          ))}
        </div>
      </section>
      <section className="detail-pane">
        {params.n
          ? <BugDetail key={params.n} version={version} number={params.n} client={client} can={can} people={people} onError={onError} notify={notify} onChanged={() => { load(); refreshBadges() }} onClose={() => set({ n: undefined })} />
          : <div className="empty detail-empty"><Icon.bug /><b>Pick a bug report to read it</b><span className="muted">{can('bugs.triage') ? 'You can give a bug to someone to fix, and change its status and priority.' : 'You can read reports and comment. Bugs given to you can be moved along: in progress, need info, fixed.'}</span></div>}
      </section>
    </div>
  )
}
