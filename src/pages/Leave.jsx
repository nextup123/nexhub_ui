import { useCallback, useEffect, useState } from 'react'
import { Avatar, Icon, Modal, fmtDay, fmtRange, timeAgo, todayStr } from '../ui'
import { PolicyPanel, ruleText } from '../hrPolicy'

// Leave types and their rules come from HR's policy on the hub (1.17); these are only fallbacks.
let LABELS = { casual: 'Casual leave', sick: 'Medical leave', comp_off: 'Comp off', earned: 'Earned leave', unpaid: 'Unpaid leave' }
const STATUS_TONE = { pending: 'progress', approved: 'good', rejected: 'bad', cancelled: 'muted' }
const STATUS_LABEL = { pending: 'Waiting', approved: 'Approved', rejected: 'Not approved', cancelled: 'Cancelled' }
const Pill = ({ s }) => <span className={`pill tone-${STATUS_TONE[s]}`}><i />{STATUS_LABEL[s]}</span>
const days = (n) => `${n} ${n === 1 ? 'day' : 'days'}`

function RequestForm({ client, types, balance, onClose, onDone, onError }) {
  const active = types.filter((t) => t.active)
  const [f, setF] = useState({ type: active[0]?.key || 'casual', from: todayStr(), to: todayStr(), halfDay: false, halfOf: 'first', reason: '' })
  const t = active.find((x) => x.key === f.type)
  const b = balance?.[f.type]
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try { const r = await client.post('/leave', f); onDone(r.leave) } catch (err) { onError(err) } finally { setBusy(false) }
  }
  return (
    <Modal title="Ask for leave" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <label className="span2"><span className="mono">Type</span>
          <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value, halfDay: false })}>{active.map((x) => <option key={x.key} value={x.key}>{x.label}{balance?.[x.key]?.left != null ? ` (${balance[x.key].left} left)` : ''}</option>)}</select>
          {t && <small className="muted">{ruleText(t)}{b && b.left != null ? ` You have ${b.left} available${b.mode === 'monthly' ? ' this month' : ''}.` : ''}</small>}
        </label>
        <label><span className="mono">From</span><input type="date" value={f.from} required onChange={(e) => setF({ ...f, from: e.target.value, to: e.target.value > f.to ? e.target.value : f.to })} /></label>
        <label><span className="mono">To</span><input type="date" value={f.to} min={f.from} required onChange={(e) => setF({ ...f, to: e.target.value, halfDay: false })} /></label>
        {f.from === f.to && t?.halfDay && (
          <div className="span2 half-row">
            <label className="check"><input type="checkbox" checked={f.halfDay} onChange={(e) => setF({ ...f, halfDay: e.target.checked })} /><span>Half day</span></label>
            {f.halfDay && <select value={f.halfOf} onChange={(e) => setF({ ...f, halfOf: e.target.value })} aria-label="Which half"><option value="first">Morning (first half)</option><option value="second">Afternoon (second half)</option></select>}
          </div>
        )}
        <label className="span2"><span className="mono">Reason <small>(only you and whoever approves it see this)</small></span><textarea rows={3} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
        <p className="span2 muted small">Sundays and company holidays are not counted.</p>
        <footer className="span2 modal-actions"><span className="grow" /><button type="button" className="btn sm" onClick={onClose}>Cancel</button><button className="btn primary sm" disabled={busy}>Send request</button></footer>
      </form>
    </Modal>
  )
}

export default function Leave({ client, user, can, onError, notify, version, refreshBadges }) {
  const year = todayStr().slice(0, 4)
  const [bal, setBal] = useState(null)
  const [mine, setMine] = useState(null)
  const [approvals, setApprovals] = useState(null)
  const [team, setTeam] = useState(null)
  const [asking, setAsking] = useState(false)
  const [comment, setComment] = useState({})
  const [types, setTypes] = useState([])
  const [policy, setPolicy] = useState(false)
  const [co, setCo] = useState(null)
  const approver = can('leave.approve_all') || can('leave.approve_team')

  const load = useCallback(() => {
    client.get('/leave/balance', { year }).then((r) => { setBal(r.balance); LABELS = { ...LABELS, ...r.labels } }, onError)
    client.get('/leave', { scope: 'mine' }).then((r) => { setMine(r.leave); setTypes(r.leaveTypes || []); LABELS = { ...LABELS, ...r.labels } }, onError)
    client.get('/leave/comp-offs').then(setCo, () => {})
    if (approver) {
      client.get('/leave', { scope: 'approvals' }).then((r) => setApprovals(r.leave), onError)
      client.get('/leave', { scope: 'team', status: 'approved,pending', year }).then((r) => setTeam(r.leave.filter((l) => !l.mine)), onError)
    }
  }, [client, year, approver, onError])
  useEffect(() => { load() }, [load, version])

  const decide = async (l, decision) => {
    try {
      await client.post(`/leave/${l._id}/decision`, { decision, comment: comment[l._id] || '' })
      notify(decision === 'approve' ? `Approved ${l.user.name}'s leave` : `Declined ${l.user.name}'s leave`, decision === 'approve' ? 'good' : 'muted')
      load(); refreshBadges()
    } catch (err) { onError(err) }
  }
  const cancel = async (l) => {
    try { await client.post(`/leave/${l._id}/cancel`); notify('Request cancelled', 'muted'); load() } catch (err) { onError(err) }
  }
  const upcomingTeam = (team || []).filter((l) => l.to >= todayStr()).sort((a, b) => (a.from < b.from ? -1 : 1))

  return (
    <div className="page">
      <header className="page-h">
        <div><span className="mono muted">Leave · {year}</span><h1>{approvals?.length ? <>{approvals.length} waiting <span className="muted">for you.</span></> : <>Time off.</>}</h1></div>
        <div className="page-h-actions">
          <button className="btn" onClick={() => setPolicy(true)}><Icon.note />{can('hr.policy') ? 'HR policy' : 'Leave policy'}</button>
          <button className="btn primary" onClick={() => setAsking(true)}><Icon.plus />Ask for leave</button>
        </div>
      </header>

      <div className="kpis">
        {bal ? Object.values(bal).map((b) => {
          const sub = b.mode === 'unlimited' ? `${days(b.used)} taken this year`
            : b.mode === 'monthly' ? `${b.perMonth} a month · ${days(b.used)} taken this month${b.pending ? `, ${b.pending} waiting` : ''}`
              : b.mode === 'monthly_carry' ? `${b.allowed} built up so far (${b.perMonth}/month, carries to Dec) · ${days(b.used)} taken${b.pending ? `, ${b.pending} waiting` : ''}${b.bookedAhead ? ` · ${b.bookedAhead} booked ahead` : ''}`
                : b.mode === 'earned' ? `${days(b.allowed)} earned · ${days(b.used)} taken${b.pending ? `, ${b.pending} waiting` : ''}${b.expired ? ` · ${b.expired} expired` : ''}`
                  : `${days(b.used)} taken${b.pending ? `, ${b.pending} waiting` : ''}`
          return (
            <div key={b.key} className={`kpi${b.active ? '' : ' dim'}`}>
              <span className="mono muted">{b.label}{b.short ? ` · ${b.short}` : ''}</span>
              <b>{b.left == null ? b.used : b.left}<span className="of">{b.left == null ? ' used' : b.mode === 'monthly' ? ' left this month' : ' left'}</span></b>
              {b.allowed ? <span className="meter"><i style={{ width: `${Math.min(100, ((b.used + b.pending) / b.allowed) * 100)}%` }} /></span> : null}
              <small>{sub}</small>
            </div>
          )
        }) : <div className="kpi"><div className="loading">Loading…</div></div>}
      </div>

      {approver && (
        <section className="card">
          <header className="card-h"><h3>Waiting for your decision</h3><span className="mono muted">{can('leave.approve_all') ? 'Everyone' : `Team ${user.team}`}</span></header>
          {!approvals ? <div className="loading">Loading…</div> : approvals.length === 0 ? <p className="empty-s">Nothing to decide. All caught up.</p> : (
            <ul className="approvals">
              {approvals.map((l) => (
                <li key={l._id}>
                  <Avatar name={l.user.name} size={40} />
                  <div className="ap-main">
                    <b>{l.user.name} <span className="muted">· {l.user.team}</span></b>
                    <span>{LABELS[l.type] || l.typeLabel || l.type} · {fmtRange(l.from, l.to)} · <b>{l.halfDay ? `half a day (${l.halfOf === 'second' ? 'afternoon' : 'morning'})` : days(l.days)}</b></span>
                    {l.reason && <p>“{l.reason}”</p>}
                    <small className="muted">Asked {timeAgo(l.createdAt)}</small>
                  </div>
                  <div className="ap-act">
                    <input placeholder="Comment (optional)" value={comment[l._id] || ''} onChange={(e) => setComment({ ...comment, [l._id]: e.target.value })} />
                    <div>
                      <button className="btn sm" onClick={() => decide(l, 'reject')}>Decline</button>
                      <button className="btn primary sm" onClick={() => decide(l, 'approve')}><Icon.check />Approve</button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="two-col">
        <section className="card">
          <header className="card-h"><h3>Your requests</h3></header>
          {!mine ? <div className="loading">Loading…</div> : mine.length === 0 ? <p className="empty-s">You have not asked for leave yet.</p> : (
            <table className="tbl">
              <thead><tr><th>Dates</th><th>Type</th><th>Days</th><th>Status</th><th /></tr></thead>
              <tbody>
                {mine.map((l) => (
                  <tr key={l._id}>
                    <td>{fmtRange(l.from, l.to)}{l.comment && <small className="block muted">“{l.comment}” – {l.decidedBy}</small>}</td>
                    <td>{LABELS[l.type] || l.typeLabel || l.type}</td>
                    <td>{l.halfDay ? `½ ${l.halfOf === 'second' ? 'pm' : 'am'}` : l.days}</td>
                    <td><Pill s={l.status} />{l.decidedBy && l.status !== 'pending' && <small className="block muted">by {l.decidedBy}</small>}</td>
                    <td className="right">{(l.status === 'pending' || (l.status === 'approved' && l.from > todayStr())) && <button className="link-btn sm" onClick={() => cancel(l)}>Cancel</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {approver && (
          <section className="card">
            <header className="card-h"><h3>Who is away next</h3><span className="mono muted">{can('leave.approve_all') ? 'Everyone' : `Team ${user.team}`}</span></header>
            {!team ? <div className="loading">Loading…</div> : upcomingTeam.length === 0 ? <p className="empty-s">Nobody has leave coming up.</p> : (
              <ul className="people-mini">
                {upcomingTeam.slice(0, 10).map((l) => (
                  <li key={l._id}><Avatar name={l.user.name} size={30} /><span><b>{l.user.name}</b><small>{fmtRange(l.from, l.to)} · {LABELS[l.type] || l.type}</small></span><Pill s={l.status} /></li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
      {co && (co.compOffs.length > 0 || can('hr.policy')) && <CompOffs client={client} co={co} can={can} onError={onError} notify={notify} onChanged={load} />}
      {policy && <PolicyPanel client={client} onError={onError} notify={notify} onClose={() => setPolicy(false)} onSaved={() => load()} />}
      {asking && <RequestForm client={client} types={types} balance={bal} onError={onError} onClose={() => setAsking(false)} onDone={(l) => { setAsking(false); notify(`Request sent: ${days(l.days)}`); load() }} />}
    </div>
  )
}

/** Comp off credits: yours; HR adds one for anyone (worked at a site on a Sunday, say) or removes a mistake. */
function CompOffs({ client, co, can, onError, notify, onChanged }) {
  const [people, setPeople] = useState(null)
  const [f, setF] = useState({ userId: '', date: '', days: 1, note: '' })
  const hr = can('hr.policy')
  useEffect(() => { if (hr) client.get('/users').then((r) => setPeople((r.users || []).filter((u) => u.role !== 'founder')), () => {}) }, [client, hr])
  const add = async (e) => {
    e.preventDefault()
    try { await client.post('/leave/comp-offs', { ...f, days: Number(f.days) }); notify('Comp off added'); setF({ userId: '', date: '', days: 1, note: '' }); onChanged() } catch (err) { onError(err) }
  }
  const remove = async (c) => { try { await client.del(`/leave/comp-offs/${encodeURIComponent(c._id)}`); notify('Comp off removed', 'muted'); onChanged() } catch (err) { onError(err) } }
  return (
    <section className="card">
      <header className="card-h"><h3>Comp off</h3><span className="mono muted">{co.balance.left} available{co.balance.expired ? ` · ${co.balance.expired} expired` : ''}</span></header>
      {co.compOffs.length === 0 ? <p className="empty-s">No comp off yet. Working on a Sunday or a holiday earns one.</p> : (
        <ul className="people-mini">
          {co.compOffs.slice(0, 12).map((c) => (
            <li key={c._id}><span className="co-days">{c.days === 0.5 ? '½' : c.days}</span><span><b>{fmtDay(c.date)}</b><small>{c.reason}{c.source === 'hr' ? ` · by ${c.by}` : ''}</small></span>
              {hr && <button className="link-btn sm" onClick={() => remove(c)}>Remove</button>}</li>
          ))}
        </ul>
      )}
      {hr && people && (
        <form className="co-add" onSubmit={add}>
          <span className="mono muted">Add a comp off for someone</span>
          <select required value={f.userId} onChange={(e) => setF({ ...f, userId: e.target.value })} aria-label="Person"><option value="">Person…</option>{people.map((u) => <option key={u._id} value={u._id}>{u.name}</option>)}</select>
          <input type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} aria-label="Day worked" />
          <select value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} aria-label="Days"><option value={1}>1 day</option><option value={0.5}>Half day</option></select>
          <input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Why, e.g. Site work at Pune" aria-label="Note" />
          <button className="btn sm"><Icon.plus />Add</button>
        </form>
      )}
    </section>
  )
}
