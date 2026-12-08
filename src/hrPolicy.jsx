import { useCallback, useEffect, useState } from 'react'
import { Icon, Modal, fmtDateTime, fmtDay, todayStr } from './ui'
import './reimburse.css'

// HR's policy panel (hub 1.17): leave types and how they are given, comp off, the work week, office
// hours, holidays and the reimbursement settings. Everyone can read it; HR, founders and the super user
// change it. Every save is kept on the hub with who changed it.

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const BUILT_IN = ['casual', 'sick', 'comp_off', 'earned', 'unpaid']

/** One sentence per leave type, as people should read it. */
export function ruleText(t) {
  const half = t.halfDay ? ' Half days allowed.' : ''
  if (t.mode === 'monthly_carry') return `${t.perMonth} a month. Unused days carry forward to the next month until December, then lapse.${half}`
  if (t.mode === 'monthly') return `${t.perMonth} a month. Unused days do not carry forward.${half}`
  if (t.mode === 'yearly') return `${t.perYear} a year, from 1 January. Unused days lapse at year end.${half}`
  if (t.mode === 'earned') return `Earned by working on a Sunday or a company holiday (credited automatically when you check in).${half}`
  return `No limit.${half}`
}

function Section({ title, children, note }) {
  return (
    <section className="pol-sec">
      <h4>{title}</h4>
      {note && <p className="muted small">{note}</p>}
      {children}
    </section>
  )
}

export function PolicyPanel({ client, onClose, onSaved, onError, notify }) {
  const [data, setData] = useState(null)
  const [p, setP] = useState(null)
  const [busy, setBusy] = useState(false)
  const [hol, setHol] = useState(null)
  const [newHol, setNewHol] = useState({ date: '', name: '', kind: 'festival' })
  const [hist, setHist] = useState(null)
  const year = todayStr().slice(0, 4)
  const [holYear, setHolYear] = useState(year)
  const load = useCallback(() => client.get('/hr/policy').then((r) => { setData(r); setP(structuredClone(r.policy)) }, onError), [client, onError])
  const loadHol = useCallback(() => client.get('/holidays', { year: holYear }).then((r) => setHol(r.holidays), onError), [client, holYear, onError])
  useEffect(() => { load() }, [load])
  useEffect(() => { loadHol() }, [loadHol])
  if (!data || !p) return <Modal title="HR policy" onClose={onClose} wide><div className="loading">Loading…</div></Modal>
  const edit = data.canEdit
  const setType = (i, patch) => setP((x) => ({ ...x, leaveTypes: x.leaveTypes.map((t, j) => (j === i ? { ...t, ...patch } : t)) }))
  const addType = () => setP((x) => ({ ...x, leaveTypes: [...x.leaveTypes, { key: '', label: '', short: '', mode: 'yearly', perMonth: 0, perYear: 1, halfDay: false, active: true, paid: true, isNew: true }] }))
  const save = async () => {
    setBusy(true)
    try {
      const body = {
        leaveTypes: p.leaveTypes.map(({ isNew, ...t }) => ({ ...t, perMonth: Number(t.perMonth) || 0, perYear: Number(t.perYear) || 0 })),
        compOff: { ...p.compOff, expiryDays: Number(p.compOff.expiryDays) || 0 },
        workDays: p.workDays, officeStart: p.officeStart, lateAfterMin: Number(p.lateAfterMin) || 0, halfDayHours: Number(p.halfDayHours) || 4.5,
        reimbursement: { ...p.reimbursement, bikeRatePerKm: Number(p.reimbursement.bikeRatePerKm) || 0, submitWithinDays: Number(p.reimbursement.submitWithinDays) || 0 },
        notes: p.notes || '',
      }
      const r = await client.put('/hr/policy', body)
      setData((d) => ({ ...d, policy: r.policy })); setP(structuredClone(r.policy))
      notify('Policy saved. It applies from now on.')
      onSaved?.(r.policy)
    } catch (err) { onError(err) } finally { setBusy(false) }
  }
  const addHoliday = async (e) => {
    e.preventDefault()
    try { await client.post('/holidays', newHol); setNewHol({ date: '', name: '', kind: 'festival' }); loadHol(); notify('Holiday added') } catch (err) { onError(err) }
  }
  const delHoliday = async (h) => { try { await client.del(`/holidays/${h._id}`); loadHol() } catch (err) { onError(err) } }
  const showHistory = () => client.get('/hr/policy/history').then((r) => setHist(r.history), onError)

  return (
    <Modal title={edit ? 'HR policy' : 'Leave and HR policy'} onClose={onClose} wide>
      <div className="pol">
        <p className="muted small">{data.policy.updatedAt ? `Last changed by ${data.policy.updatedBy} on ${fmtDateTime(data.policy.updatedAt)}.` : 'The standard policy (nobody has changed it yet).'} {edit ? 'Changes apply to new requests from the moment you save.' : ''}</p>

        <Section title="Leave types" note={edit ? 'How many days each type gives and whether they carry forward. Built-in types can be switched off but not removed.' : null}>
          {!edit ? (
            <ul className="pol-rules">{p.leaveTypes.filter((t) => t.active).map((t) => <li key={t.key}><b>{t.label}</b> <span className="muted">({t.short})</span><span>{ruleText(t)}</span></li>)}</ul>
          ) : (
            <div className="pol-types">
              {p.leaveTypes.map((t, i) => (
                <div key={t.key || `new-${i}`} className={`pol-type${t.active ? '' : ' off'}`}>
                  <input className="pol-name" value={t.label} onChange={(e) => setType(i, { label: e.target.value })} placeholder="Name, e.g. Marriage leave" aria-label="Name" />
                  <input className="pol-short" value={t.short} onChange={(e) => setType(i, { short: e.target.value })} placeholder="CL" aria-label="Short name" />
                  <select value={t.mode} onChange={(e) => setType(i, { mode: e.target.value })} disabled={t.key === 'comp_off'} aria-label="How it is given">
                    {Object.entries(data.modeLabels).map(([k, l]) => <option key={k} value={k} disabled={k === 'earned' && t.key !== 'comp_off'}>{l}</option>)}
                  </select>
                  {(t.mode === 'monthly' || t.mode === 'monthly_carry') && <label className="pol-num"><input type="number" min="0" max="31" step="0.5" value={t.perMonth} onChange={(e) => setType(i, { perMonth: e.target.value })} /><span>a month</span></label>}
                  {t.mode === 'yearly' && <label className="pol-num"><input type="number" min="0" max="366" step="0.5" value={t.perYear} onChange={(e) => setType(i, { perYear: e.target.value })} /><span>a year</span></label>}
                  {(t.mode === 'earned' || t.mode === 'unlimited') && <span className="pol-num muted small">{t.mode === 'earned' ? 'see Comp off below' : 'no limit'}</span>}
                  <label className="check"><input type="checkbox" checked={t.halfDay} onChange={(e) => setType(i, { halfDay: e.target.checked })} /><span>Half days</span></label>
                  <label className="check"><input type="checkbox" checked={t.active} onChange={(e) => setType(i, { active: e.target.checked })} /><span>On</span></label>
                  {!BUILT_IN.includes(t.key) && <button type="button" className="icon-btn" aria-label="Remove this type" onClick={() => setP((x) => ({ ...x, leaveTypes: x.leaveTypes.filter((_, j) => j !== i) }))}><Icon.trash /></button>}
                  <small className="pol-rule muted">{ruleText({ ...t, perMonth: Number(t.perMonth), perYear: Number(t.perYear) })}</small>
                </div>
              ))}
              <button type="button" className="btn sm" onClick={addType}><Icon.plus />Add a leave type</button>
            </div>
          )}
        </Section>

        <Section title="Comp off" note="A day off earned by working on a weekly off day or a company holiday. It is credited when the person checks in that day (half a day if they work less than the half-day hours). HR can add or remove one on the Leave page.">
          <div className="pol-row">
            <label className="check"><input type="checkbox" disabled={!edit} checked={p.compOff.enabled} onChange={(e) => setP({ ...p, compOff: { ...p.compOff, enabled: e.target.checked } })} /><span>Give comp off automatically</span></label>
            <label className="check"><input type="checkbox" disabled={!edit || !p.compOff.enabled} checked={p.compOff.weeklyOff} onChange={(e) => setP({ ...p, compOff: { ...p.compOff, weeklyOff: e.target.checked } })} /><span>For Sundays (weekly off days)</span></label>
            <label className="check"><input type="checkbox" disabled={!edit || !p.compOff.enabled} checked={p.compOff.holidays} onChange={(e) => setP({ ...p, compOff: { ...p.compOff, holidays: e.target.checked } })} /><span>For company holidays</span></label>
            <label className="pol-num"><span>Expires after</span><input type="number" min="0" max="3650" disabled={!edit} value={p.compOff.expiryDays} onChange={(e) => setP({ ...p, compOff: { ...p.compOff, expiryDays: e.target.value } })} /><span>days (0 = never)</span></label>
          </div>
        </Section>

        <Section title="Work week and office hours">
          <div className="pol-row">
            <span className="pol-days">{DAYS.map((d, i) => (
              <label key={d} className={`pol-day${p.workDays.includes(i) ? ' on' : ''}`}><input type="checkbox" disabled={!edit} checked={p.workDays.includes(i)} onChange={(e) => setP({ ...p, workDays: e.target.checked ? [...p.workDays, i].sort() : p.workDays.filter((x) => x !== i) })} />{d}</label>
            ))}</span>
            <label className="pol-num"><span>Office starts</span><input type="time" disabled={!edit} value={p.officeStart} onChange={(e) => setP({ ...p, officeStart: e.target.value })} /></label>
            <label className="pol-num"><span>Late after</span><input type="number" min="0" max="240" disabled={!edit} value={p.lateAfterMin} onChange={(e) => setP({ ...p, lateAfterMin: e.target.value })} /><span>min</span></label>
            <label className="pol-num"><span>Half day under</span><input type="number" min="1" max="12" step="0.25" disabled={!edit} value={p.halfDayHours} onChange={(e) => setP({ ...p, halfDayHours: e.target.value })} /><span>hours</span></label>
          </div>
        </Section>

        <Section title={`Holidays ${holYear}`} note="Holidays are not counted in leave, and working on one earns a comp off.">
          <div className="pol-row">
            <button type="button" className="btn sm ghost" onClick={() => setHolYear(String(Number(holYear) - 1))}><Icon.left /></button>
            <button type="button" className="btn sm ghost" onClick={() => setHolYear(String(Number(holYear) + 1))}><Icon.right /></button>
          </div>
          {!hol ? <div className="loading">Loading…</div> : hol.length === 0 ? <p className="empty-s">No holidays for {holYear} yet.</p> : (
            <ul className="pol-hols">{hol.map((h) => <li key={h._id}><b>{fmtDay(h.date)}</b><span>{h.name}</span><span className="muted small">{h.kind}</span>{edit && <button type="button" className="icon-btn" aria-label={`Remove ${h.name}`} onClick={() => delHoliday(h)}><Icon.trash /></button>}</li>)}</ul>
          )}
          {edit && (
            <form className="pol-row" onSubmit={addHoliday}>
              <input type="date" required value={newHol.date} onChange={(e) => setNewHol({ ...newHol, date: e.target.value })} aria-label="Date" />
              <input required value={newHol.name} onChange={(e) => setNewHol({ ...newHol, name: e.target.value })} placeholder="Name, e.g. Diwali" aria-label="Name" />
              <select value={newHol.kind} onChange={(e) => setNewHol({ ...newHol, kind: e.target.value })} aria-label="Kind"><option value="national">National</option><option value="festival">Festival</option><option value="optional">Optional (counts as a working day)</option></select>
              <button className="btn sm"><Icon.plus />Add holiday</button>
            </form>
          )}
        </Section>

        <Section title="Reimbursement" note="The bike rate is used for every trip on a claim when it is sent. Categories are the choices on each expense line.">
          <div className="pol-row">
            <label className="pol-num"><span>Bike rate Rs.</span><input type="number" min="0" step="0.1" disabled={!edit} value={p.reimbursement.bikeRatePerKm} onChange={(e) => setP({ ...p, reimbursement: { ...p.reimbursement, bikeRatePerKm: e.target.value } })} /><span>per km</span></label>
            <label className="pol-num"><span>Submit within</span><input type="number" min="0" max="365" disabled={!edit} value={p.reimbursement.submitWithinDays} onChange={(e) => setP({ ...p, reimbursement: { ...p.reimbursement, submitWithinDays: e.target.value } })} /><span>days of the expense (0 = no limit; late claims are flagged)</span></label>
          </div>
          <label className="pol-cats"><span className="mono muted">Expense categories (one per line)</span>
            <textarea rows={4} disabled={!edit} value={p.reimbursement.categories.join('\n')} onChange={(e) => setP({ ...p, reimbursement: { ...p.reimbursement, categories: e.target.value.split('\n') } })} /></label>
        </Section>

        <Section title="Notes for everyone">
          <textarea rows={3} disabled={!edit} value={p.notes || ''} onChange={(e) => setP({ ...p, notes: e.target.value })} placeholder={edit ? 'Anything people should know, e.g. apply for casual leave 2 days ahead' : ''} />
        </Section>

        {edit && hist && (
          <Section title="Earlier versions">
            {hist.length === 0 ? <p className="empty-s">No earlier versions.</p> : <ul className="pol-hist">{hist.map((h) => <li key={h._id}>Version {h.version} · replaced by {h.replacedBy} on {fmtDateTime(h.replacedAt)} · <span className="muted small">{h.policy.leaveTypes.filter((t) => t.active).map((t) => `${t.short} ${t.mode === 'yearly' ? `${t.perYear}/yr` : t.mode.startsWith('monthly') ? `${t.perMonth}/mo` : t.mode}`).join(', ')}</span></li>)}</ul>}
          </Section>
        )}
        <footer className="modal-actions">
          {edit && !hist && <button type="button" className="link-btn" onClick={showHistory}>Earlier versions</button>}
          <span className="grow" />
          <button type="button" className="btn sm" onClick={onClose}>{edit ? 'Cancel' : 'Close'}</button>
          {edit && <button type="button" className="btn primary sm" disabled={busy} onClick={save}>Save policy</button>}
        </footer>
      </div>
    </Modal>
  )
}
