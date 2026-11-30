import { useCallback, useEffect, useState } from 'react'
import { Avatar, Icon, fmtDateTime, timeAgo } from '../ui'
import { EvIcon, EventRow, reasonLabel } from '../events'

/**
 * Events across every project: what was sent to you (tags, assignments, updates on your events),
 * the events you are on, and everything open. An event opens on its project's Events tab.
 */
export default function Events({ client, go, params, setParams, onError, version, refreshBadges }) {
  const tab = params.tab || 'inbox'
  const [box, setBox] = useState(null)
  const [list, setList] = useState(null)
  const loadBox = useCallback(() => client.get('/notifications/inbox', { limit: 60 }).then(setBox, onError), [client, onError])
  const loadList = useCallback(() => {
    if (tab === 'inbox') return undefined
    return client.get('/project-events', tab === 'mine' ? { scope: 'mine', status: 'open' } : { scope: 'all', status: 'open' }).then((r) => setList(r.events), onError)
  }, [client, tab, onError])
  useEffect(() => { loadBox() }, [loadBox, version])
  useEffect(() => { setList(null); loadList() }, [loadList, version])
  const openEvent = (projectId, id) => go('projects', { id: projectId, tab: 'events', ev: id })
  const readAll = async () => { try { await client.post('/notifications/inbox/read', { all: true }); loadBox(); refreshBadges() } catch (err) { onError(err) } }
  const unread = box?.unread || 0
  // Several notifications about one event show as one line (the newest), with how many there were.
  const grouped = []
  const seen = new Map()
  for (const n of box?.items || []) {
    const g = seen.get(n.eventId)
    if (g) { g.count += 1; if (!n.readAt) g.unread += 1; continue }
    const row = { ...n, count: 1, unread: n.readAt ? 0 : 1 }
    seen.set(n.eventId, row); grouped.push(row)
  }

  return (
    <div className="page">
      <header className="page-h">
        <div><span className="mono muted">Project events</span><h1>{unread ? <>{unread} new <span className="muted">for you.</span></> : <>All caught up<span className="muted">.</span></>}</h1></div>
      </header>
      <div className="toolbar between">
        <div className="subtabs inline" role="tablist">
          {[['inbox', 'For you', unread], ['mine', 'My open events'], ['all', 'All open']].map(([k, l, n]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setParams({ tab: k === 'inbox' ? undefined : k })}>{l}{n ? <em className="hot">{n}</em> : null}</button>
          ))}
        </div>
        {tab === 'inbox' && unread > 0 && <button className="link-btn" onClick={readAll}><Icon.check />Mark all as read</button>}
      </div>

      {tab === 'inbox' && (!box ? <div className="loading">Loading…</div> : grouped.length === 0 ? (
        <div className="card empty"><EvIcon.bell /><b>Nothing for you yet</b><span className="muted">When someone tags you or your department, assigns you, or updates an event you are on, it shows here.</span></div>
      ) : (
        <ul className="ev-inbox card flush">
          {grouped.map((n) => (
            <li key={n._id} className={n.unread ? 'unread' : ''}>
              <button onClick={() => openEvent(n.projectId, n.eventId)}>
                <Avatar name={n.by} size={32} />
                <span className="ev-in-main">
                  <span className="ev-in-top"><span className={`ev-reason r-${n.reason}`}>{reasonLabel[n.reason] || 'Update'}</span><b>{n.title}</b></span>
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
        <div className="card empty"><EvIcon.bolt /><b>{tab === 'mine' ? 'Nothing open that you are on' : 'No open events'}</b><span className="muted">Events are raised inside a project, on its Events tab.</span></div>
      ) : <ul className="ev-rows card flush">{list.map((e) => <EventRow key={e._id} e={e} showProject onOpen={(x) => openEvent(x.projectId, x._id)} />)}</ul>)}
    </div>
  )
}
