import { useCallback, useEffect, useState } from 'react'
import { Avatar, Icon, fmtDateTime, timeAgo } from '../ui'
import { SUBJECT, TIcon, TicketDetail, TicketForm, TicketRow, reasonLabel, useTicketMeta } from '../tickets'

/**
 * Tickets across the company: what was sent to you, the tickets you are on, the ones that need someone in
 * charge (HR, leads, founders), the ones you raised, everything open, and what is done. "New ticket" raises
 * one about anything: a robot, a project, equipment, a tagged asset, a stock item, a client, or nothing in particular.
 */
export default function Tickets({ client, user, can, go, params, setParams, onError, notify, version, refreshBadges, badges }) {
  const meta = useTicketMeta(client, onError)
  const manager = can('tickets.assign')
  const tab = params.tab || 'inbox'
  const [box, setBox] = useState(null)
  const [list, setList] = useState(null)
  const [counts, setCounts] = useState({})
  const [q, setQ] = useState(params.q || '')
  const [kind, setKind] = useState(params.kind || '')
  const [creating, setCreating] = useState(params.new === '1')
  const loadBox = useCallback(() => client.get('/notifications/inbox', { limit: 60 }).then(setBox, onError), [client, onError])
  const loadList = useCallback(() => {
    if (tab === 'inbox') return client.get('/tickets', { scope: 'mine', status: 'open', counts: 1 }).then((r) => setCounts(r.counts), onError)
    const scope = { mine: 'mine', unassigned: 'unassigned', reported: 'reported', all: 'all', closed: 'all' }[tab] || 'all'
    return client.get('/tickets', { scope, status: tab === 'closed' ? 'closed' : 'open', q: q || undefined, kind: kind || undefined, counts: 1 }).then((r) => { setList(r.tickets); setCounts(r.counts) }, onError)
  }, [client, tab, q, kind, onError])
  useEffect(() => { loadBox() }, [loadBox, version])
  useEffect(() => { const t = setTimeout(() => loadList(), q ? 250 : 0); return () => clearTimeout(t) }, [loadList, version, q])
  useEffect(() => { setList(null) }, [tab])
  useEffect(() => { if (params.id) return; const t = setTimeout(() => setParams({ ...params, q: q || undefined, kind: kind || undefined }), 300); return () => clearTimeout(t) }, [q, kind]) // eslint-disable-line react-hooks/exhaustive-deps

  if (params.id) {
    return (
      <div className="page">
        <TicketDetail key={params.id} client={client} id={params.id} meta={meta} user={user} can={can} go={go} version={version} onError={onError} notify={notify}
          onChanged={() => { refreshBadges() }} onBack={() => (window.history.length > 1 ? window.history.back() : setParams({ tab: params.tab }))} backLabel="Back" />
      </div>
    )
  }

  const openTicket = (id) => go('tickets', { id })
  const openNote = (n) => (n.kind === 'bug' ? go('bugs', { n: n.bugNumber }) : n.kind === 'reimbursement' ? go('reimbursements', { id: n.claimId }) : openTicket(n.eventId))
  const readAll = async () => { try { await client.post('/notifications/inbox/read', { all: true }); loadBox(); refreshBadges() } catch (err) { onError(err) } }
  const unread = box?.unread || 0
  // Several notifications about one ticket (or bug) show as one line (the newest), with how many there were.
  const grouped = []
  const seen = new Map()
  for (const n of box?.items || []) {
    const key = n.kind === 'bug' ? `bug:${n.bugNumber}` : n.kind === 'reimbursement' ? `rmb:${n.claimId}` : n.eventId
    const g = seen.get(key)
    if (g) { g.count += 1; if (!n.readAt) g.unread += 1; continue }
    const row = { ...n, count: 1, unread: n.readAt ? 0 : 1 }
    seen.set(key, row); grouped.push(row)
  }
  const tabs = [
    ['inbox', 'For you', unread, true],
    ['mine', 'My tickets', counts.mine],
    manager && ['unassigned', 'Needs someone', counts.unassigned, true],
    ['reported', 'Raised by me', counts.reported],
    ['all', 'All open', counts.open],
    ['closed', 'Done'],
  ].filter(Boolean)
  const b = badges?.tickets || {}

  return (
    <div className="page">
      <header className="page-h">
        <div><span className="mono muted">Tickets</span><h1>{unread ? <>{unread} new <span className="muted">for you.</span></> : b.unassigned && manager ? <>{b.unassigned} need <span className="muted">someone in charge.</span></> : <>All caught up<span className="muted">.</span></>}</h1></div>
        {can('tickets.create') && <button className="btn primary" onClick={() => setCreating(true)}><Icon.plus />New ticket</button>}
      </header>
      <div className="toolbar between">
        <div className="subtabs inline" role="tablist">
          {tabs.map(([k, l, n, hot]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setParams({ tab: k === 'inbox' ? undefined : k })}>{l}{n ? <em className={hot ? 'hot' : ''}>{n}</em> : null}</button>
          ))}
        </div>
        {tab === 'inbox' && unread > 0 && <button className="link-btn" onClick={readAll}><Icon.check />Mark all as read</button>}
      </div>

      {tab !== 'inbox' && (
        <div className="tk-search">
          <div className="search"><Icon.search /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tickets: TKT-12, gearbox, C5-0042, a name…" aria-label="Search tickets" /></div>
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="About">
            <option value="">About anything</option>
            {Object.entries(SUBJECT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
      )}

      {tab === 'inbox' && (!box ? <div className="loading">Loading…</div> : grouped.length === 0 ? (
        <div className="card empty"><TIcon.bell /><b>Nothing for you yet</b><span className="muted">When someone puts you in charge, gives you a task, tags you or your department, or updates a ticket you are on, it shows here.</span></div>
      ) : (
        <ul className="ev-inbox card flush">
          {grouped.map((n) => (
            <li key={n._id} className={n.unread ? 'unread' : ''}>
              <button onClick={() => openNote(n)}>
                <Avatar name={n.by} size={32} />
                <span className="ev-in-main">
                  <span className="ev-in-top">{n.kind === 'bug' ? <span className="ev-reason k-bug">Bug</span> : n.kind === 'reimbursement' ? <span className="ev-reason k-bug">Claim</span> : null}<span className={`ev-reason r-${n.reason}`}>{reasonLabel[n.reason] || 'Update'}</span><b>{n.title}</b></span>
                  <small>{n.body}</small>
                  <small className="muted">{n.projectName}{n.count > 1 ? ` · ${n.count} notifications` : ''}</small>
                </span>
                <span className="ev-in-when"><time className="muted small" title={fmtDateTime(n.createdAt)}>{timeAgo(n.createdAt)}</time>{n.unread > 0 && <i className="ev-dot" aria-label="Unread" />}</span>
              </button>
            </li>
          ))}
        </ul>
      ))}

      {tab !== 'inbox' && (!list ? <div className="loading">Loading…</div> : list.length === 0 ? (
        <div className="card empty"><TIcon.ticket /><b>{q ? 'Nothing matches' : tab === 'mine' ? 'Nothing open that you are on' : tab === 'unassigned' ? 'Every open ticket has someone in charge' : tab === 'reported' ? 'You have no open tickets' : tab === 'closed' ? 'Nothing done yet' : 'No open tickets'}</b>
          <span className="muted">Raise a ticket here, or from a robot on the Production page, a project, or a tagged asset.</span></div>
      ) : <ul className="ev-rows card flush">{list.map((e) => <TicketRow key={e._id} e={e} onOpen={(x) => openTicket(x._id)} />)}</ul>)}

      {creating && <TicketForm client={client} meta={meta} user={user} can={can} onError={onError} onClose={() => setCreating(false)}
        onSaved={(t) => { setCreating(false); notify(t.ownerId ? `${t.ref} raised` : `${t.ref} raised. HR and your lead have been told.`); refreshBadges(); openTicket(t._id) }} />}
    </div>
  )
}
