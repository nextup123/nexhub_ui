import { useCallback, useEffect, useRef, useState } from 'react'
import { Avatar, Icon, fmtDateTime, fmtDay, plural, timeAgo, todayStr } from '../ui'
import { shrinkPhoto } from '../tickets'
import '../reimburse.css'

// Expense reimbursement claims (hub 1.17), laid out like Nextup's paper form: 1 employee details,
// 2 expenses (A), 3 travel by bike (B = kms × the company's rate), 4 summary (A + B − advance C),
// 5 supporting documents, 6 declaration. Drafts save by themselves; HR approves or rejects with a reason;
// approved claims print as the filled-in form (PDF); payments are recorded until the claim is paid.

const TONE = { draft: 'muted', submitted: 'progress', approved: 'good', rejected: 'bad', partly_paid: 'progress', paid: 'good' }
const LABEL = { draft: 'Draft', submitted: 'With HR', approved: 'Approved', rejected: 'Rejected', partly_paid: 'Partly paid', paid: 'Paid' }
const MODES = { cash: 'Cash', bank: 'Bank', payroll: 'Payroll' }
const ACTION = { created: 'Started', submitted: 'Sent to HR', withdrawn: 'Taken back', reopened: 'Reopened', approved: 'Approved', rejected: 'Rejected', paid: 'Payment', payment_removed: 'Payment removed' }
const rs = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`)
const round2 = (n) => Math.round(n * 100) / 100
const Pill = ({ s }) => <span className={`pill tone-${TONE[s]}`}><i />{LABEL[s]}</span>

function totalsOf(c, rate) {
  const A = round2((c.expenses || []).reduce((t, r) => t + (Number(r.amount) || 0), 0))
  const km = Math.round((c.bikeTrips || []).reduce((t, r) => t + (Number(r.km) || 0), 0) * 10) / 10
  const B = round2((c.bikeTrips || []).reduce((t, r) => t + (Number(r.km) || 0) * rate, 0))
  const C = round2(Number(c.advance) || 0)
  return { expenses: A, km, bike: B, advance: C, net: round2(A + B - C) }
}

// ── the list ───────────────────────────────────────────────────
export default function Reimbursements({ client, user, params, setParams, go, onError, notify, version, refreshBadges }) {
  const [meta, setMeta] = useState(null)
  const [list, setList] = useState(null)
  const [sum, setSum] = useState(null)
  const tab = params.tab || 'mine'
  useEffect(() => { client.get('/reimbursements/meta').then(setMeta, onError) }, [client, onError, version])
  const load = useCallback(() => {
    const q = tab === 'decide' ? { scope: 'all', status: 'submitted' } : tab === 'all' ? { scope: 'all' } : tab === 'team' ? { scope: 'team' } : { scope: 'mine' }
    client.get('/reimbursements', q).then((r) => setList(r.claims), onError)
    if (meta?.canManage) client.get('/reimbursements/summary').then((r) => setSum(r.summary), () => {})
  }, [client, tab, meta?.canManage, onError])
  useEffect(() => { if (meta) load() }, [load, meta, version])

  const create = async () => {
    try { const r = await client.post('/reimbursements', {}); go('reimbursements', { id: r.claim._id }) } catch (err) { onError(err) }
  }
  if (params.id) return <ClaimPage client={client} id={params.id} meta={meta} user={user} onBack={() => go('reimbursements', { tab: params.from || undefined })} onError={onError} notify={notify} version={version} refreshBadges={refreshBadges} />
  const tabs = [['mine', 'My claims'], meta?.canTeam && ['team', 'My team'], meta?.canManage && ['decide', 'To decide', sum?.waiting], meta?.canManage && ['all', 'All claims']].filter(Boolean)
  const open = (c) => go('reimbursements', { id: c._id, from: tab === 'mine' ? undefined : tab })
  return (
    <div className="page">
      <header className="page-h">
        <div><span className="mono muted">Reimbursements</span><h1>{tab === 'decide' && sum?.waiting ? <>{sum.waiting} waiting <span className="muted">for you.</span></> : <>Expense claims.</>}</h1></div>
        <button className="btn primary" onClick={create}><Icon.plus />New claim</button>
      </header>
      {meta?.canManage && sum && (
        <div className="kpis">
          <div className="kpi"><span className="mono muted">Waiting for HR</span><b>{sum.waiting}</b><small>{rs(sum.waitingAmount)} claimed</small></div>
          <div className="kpi"><span className="mono muted">Approved</span><b>{rs(sum.approved)}</b><small>of {rs(sum.claimed)} claimed in all</small></div>
          <div className="kpi"><span className="mono muted">Reimbursed</span><b>{rs(sum.reimbursed)}</b><small>paid out</small></div>
          <div className="kpi"><span className="mono muted">Still due</span><b>{rs(sum.due)}</b><small>approved, not paid yet</small></div>
        </div>
      )}
      {tabs.length > 1 && (
        <nav className="seg-ctl rb-tabs" role="tablist">{tabs.map(([k, l, n]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setParams({ tab: k === 'mine' ? undefined : k })}>{l}{n ? <em className="hot">{n}</em> : null}</button>)}</nav>
      )}
      <section className="card">
        {!list ? <div className="loading">Loading…</div> : list.length === 0 ? (
          <p className="empty-s">{tab === 'mine' ? 'No claims yet. Start one with New claim: it saves as you type, and you can finish it later.' : 'Nothing here.'}</p>
        ) : (
          <ul className="rb-list">
            {list.map((c) => (
              <li key={c._id}>
                <button onClick={() => open(c)}>
                  {tab !== 'mine' && <Avatar name={c.userName} size={34} />}
                  <span className="rb-main">
                    <b>{c.ref || 'Draft'} · {c.purpose || <span className="muted">No purpose yet</span>}</b>
                    <small className="muted">{tab !== 'mine' && `${c.userName} · ${c.team || ''} · `}{c.claimFrom ? `${fmtDay(c.claimFrom, { day: 'numeric', month: 'short' })} to ${fmtDay(c.claimTo || c.claimFrom, { day: 'numeric', month: 'short' })} · ` : ''}{plural(c.lineCount, 'expense')}{c.tripCount ? `, ${plural(c.tripCount, 'bike trip')}` : ''}{c.submittedAt ? ` · sent ${timeAgo(c.submittedAt)}` : ` · saved ${timeAgo(c.updatedAt)}`}{c.late ? ' · late' : ''}</small>
                  </span>
                  <span className="rb-amt"><b>{rs(c.totals?.net)}</b>{c.approvedAmount != null && <small className="muted">{c.reimbursed ? `${rs(c.reimbursed)} paid` : `${rs(c.approvedAmount)} approved`}</small>}</span>
                  <Pill s={c.status} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

// ── one claim ──────────────────────────────────────────────────
function ClaimPage({ client, id, meta, user, onBack, onError, notify, version, refreshBadges }) {
  const [c, setC] = useState(null)
  const load = useCallback(() => client.get(`/reimbursements/${id}`).then((r) => setC(r.claim), onError), [client, id, onError])
  useEffect(() => { load() }, [load, version])
  useEffect(() => { client.post('/notifications/inbox/read', { claimId: id }).then(() => refreshBadges?.(), () => {}) }, [client, id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!c || !meta) return <div className="page"><div className="loading">Loading…</div></div>
  return (
    <div className="page rb-page">
      <button className="link-btn back-link" onClick={onBack}><Icon.left />All claims</button>
      {c.can.edit
        ? <ClaimEditor client={client} claim={c} meta={meta} onSaved={setC} onError={onError} notify={notify} onBack={onBack} refreshBadges={refreshBadges} />
        : <ClaimView client={client} claim={c} meta={meta} user={user} onChanged={setC} onError={onError} notify={notify} refreshBadges={refreshBadges} />}
    </div>
  )
}

function Field({ label, children, wide }) {
  return <label className={`rb-field${wide ? ' wide' : ''}`}><span className="mono muted">{label}</span>{children}</label>
}

function ClaimEditor({ client, claim, meta, onSaved, onError, notify, onBack, refreshBadges }) {
  const [f, setF] = useState(() => ({
    employee: claim.employee || meta.me, claimFrom: claim.claimFrom || '', claimTo: claim.claimTo || '', purpose: claim.purpose || '',
    expenses: (claim.expenses || []).length ? claim.expenses : [{ id: uid(), date: '', description: '', category: '', amount: '', billNo: '' }],
    bikeTrips: claim.bikeTrips || [], advance: claim.advance || '', documents: claim.documents, otherDocument: claim.otherDocument || '', declaration: !!claim.declaration,
  }))
  const [state, setState] = useState({ saving: false, savedAt: claim.updatedAt, dirty: false })
  const [files, setFiles] = useState(claim.files || [])
  const [busy, setBusy] = useState('')
  const [sure, setSure] = useState(false)
  const rate = meta.bikeRatePerKm
  const t = totalsOf(f, rate)
  const fRef = useRef(f)
  fRef.current = f
  const fileRef = useRef(null)
  const set = (patch) => { setF((x) => ({ ...x, ...patch })); setState((s) => ({ ...s, dirty: true })) }
  const body = (x) => ({ ...x, advance: Number(x.advance) || 0, expenses: x.expenses.map((r) => ({ ...r, amount: r.amount === '' ? 0 : r.amount })) })
  const save = useCallback(async (quiet) => {
    setState((s) => ({ ...s, saving: true }))
    try {
      const r = await client.put(`/reimbursements/${claim._id}`, body(fRef.current))
      setState({ saving: false, savedAt: r.claim.updatedAt, dirty: false })
      if (!quiet) notify('Draft saved. Finish it any time.')
      return r.claim
    } catch (err) { setState((s) => ({ ...s, saving: false })); onError(err); return null }
  }, [client, claim._id, notify, onError])
  // Saves by itself a moment after typing stops.
  useEffect(() => {
    if (!state.dirty) return undefined
    const timer = setTimeout(() => save(true), 1500)
    return () => clearTimeout(timer)
  }, [f, state.dirty, save])

  const row = (key, i, patch) => set({ [key]: f[key].map((r, j) => (j === i ? { ...r, ...patch } : r)) })
  const addRow = (key, blank) => set({ [key]: [...f[key], { id: uid(), ...blank }] })
  const delRow = (key, i) => set({ [key]: f[key].filter((_, j) => j !== i) })
  const emp = (patch) => set({ employee: { ...f.employee, ...patch } })

  const send = async () => {
    setBusy('Sending…')
    try {
      if (!(await save(true))) return
      const r = await client.post(`/reimbursements/${claim._id}/submit`)
      notify(`${r.claim.ref} sent to HR`)
      refreshBadges?.()
      onSaved(r.claim)
    } catch (err) { onError(err) } finally { setBusy('') }
  }
  const del = async () => {
    if (!sure) { setSure(true); return }
    try { await client.del(`/reimbursements/${claim._id}`); notify('Draft deleted', 'muted'); onBack() } catch (err) { onError(err) }
  }
  const addFiles = async (list) => {
    for (const file of list) {
      setBusy(`Adding ${file.name}…`)
      try {
        let up
        if (file.type === 'application/pdf') {
          if (file.size > 1500000) throw new Error(`${file.name} is larger than 1.5 MB. Scan it at a lower resolution.`)
          const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = () => rej(r.error); r.readAsDataURL(file) })
          up = { name: file.name, type: 'application/pdf', data }
        } else {
          const p = await shrinkPhoto(file)
          up = { name: p.name, type: p.type, data: p.data }
        }
        const r = await client.post(`/reimbursements/${claim._id}/files`, up)
        setFiles((x) => [...x, r.file])
      } catch (err) { onError(err) }
    }
    setBusy('')
  }
  const removeFile = async (x) => { try { await client.del(`/reimbursements/${claim._id}/files/${x.id}`); setFiles((l) => l.filter((y) => y.id !== x.id)) } catch (err) { onError(err) } }
  const e = f.employee || {}
  const oldest = [...f.expenses, ...f.bikeTrips].map((r) => r.date).filter(Boolean).sort()[0]
  const late = meta.submitWithinDays && oldest && (Date.parse(todayStr()) - Date.parse(oldest)) / 864e5 > meta.submitWithinDays

  return (
    <div className="rb-form">
      <header className="rb-head">
        <div>
          <span className="mono muted">{claim.ref ? `${claim.ref} · ` : ''}Expense reimbursement form</span>
          <h2>{f.purpose || 'New claim'}</h2>
          {claim.status === 'draft' && claim.decision?.decision === 'reject' && <p className="rb-reject"><b>Rejected by {claim.decision.by}:</b> {claim.decision.reason}</p>}
        </div>
        <span className="rb-save muted small">{state.saving ? 'Saving…' : state.dirty ? 'Not saved yet' : `Saved ${timeAgo(state.savedAt)}`}</span>
      </header>

      <section className="rb-sec">
        <h3>1. Employee details</h3>
        <div className="rb-grid">
          <Field label="Employee name"><input value={e.name} onChange={(x) => emp({ name: x.target.value })} /></Field>
          <Field label="Employee ID"><input value={e.employeeId} onChange={(x) => emp({ employeeId: x.target.value })} /></Field>
          <Field label="Designation"><input value={e.designation} onChange={(x) => emp({ designation: x.target.value })} /></Field>
          <Field label="Department"><input value={e.department} onChange={(x) => emp({ department: x.target.value })} /></Field>
          <Field label="Reporting manager"><input value={e.reportingManager} onChange={(x) => emp({ reportingManager: x.target.value })} /></Field>
          <Field label="Contact no."><input value={e.contact} onChange={(x) => emp({ contact: x.target.value })} inputMode="tel" /></Field>
          <Field label="Claim period from"><input type="date" value={f.claimFrom} max={todayStr()} onChange={(x) => set({ claimFrom: x.target.value, claimTo: f.claimTo && f.claimTo < x.target.value ? x.target.value : f.claimTo })} /></Field>
          <Field label="To"><input type="date" value={f.claimTo} min={f.claimFrom || undefined} max={todayStr()} onChange={(x) => set({ claimTo: x.target.value })} /></Field>
          <Field label="Purpose of expense" wide><input value={f.purpose} onChange={(x) => set({ purpose: x.target.value })} placeholder="e.g. Commissioning visit, Kumar Pharma (PRJ-7)" /></Field>
        </div>
      </section>

      <section className="rb-sec">
        <h3>2. Expense details</h3>
        <p className="muted small">List all expenses with date and amount. Keep the original bill or receipt for each one.</p>
        <datalist id="rb-cats">{meta.categories.map((x) => <option key={x} value={x} />)}</datalist>
        <div className="rb-table rb-ex">
          <div className="rb-tr rb-th"><span>#</span><span>Date</span><span>Description of expense</span><span>Category</span><span>Amount ₹</span><span>Bill / receipt no.</span><span /></div>
          {f.expenses.map((r, i) => (
            <div key={r.id} className="rb-tr">
              <span className="rb-n">{i + 1}</span>
              <input type="date" value={r.date} max={todayStr()} onChange={(x) => row('expenses', i, { date: x.target.value })} aria-label="Date" />
              <input value={r.description} onChange={(x) => row('expenses', i, { description: x.target.value })} placeholder="What it was" aria-label="Description" />
              <input list="rb-cats" value={r.category} onChange={(x) => row('expenses', i, { category: x.target.value })} placeholder="Category" aria-label="Category" />
              <input type="number" min="0" step="0.01" inputMode="decimal" value={r.amount} onChange={(x) => row('expenses', i, { amount: x.target.value })} placeholder="0.00" aria-label="Amount" className="num" />
              <input value={r.billNo} onChange={(x) => row('expenses', i, { billNo: x.target.value })} placeholder="Bill no." aria-label="Bill number" />
              <button type="button" className="icon-btn" aria-label="Remove row" onClick={() => delRow('expenses', i)}><Icon.trash /></button>
            </div>
          ))}
          <div className="rb-tr rb-tot"><button type="button" className="btn sm" onClick={() => addRow('expenses', { date: '', description: '', category: '', amount: '', billNo: '' })}><Icon.plus />Add expense</button><span>Total expenses (A)</span><b>{rs(t.expenses)}</b></div>
        </div>
      </section>

      <section className="rb-sec">
        <h3>3. Travel by bike (personal vehicle)</h3>
        <p className="muted small">Distance in kms for each trip. Amount = kms × {rs(rate)} per km (company rate).</p>
        <div className="rb-table rb-bk">
          {f.bikeTrips.length > 0 && <div className="rb-tr rb-th"><span>#</span><span>Date</span><span>From</span><span>To</span><span>Purpose of travel</span><span>Kms</span><span>Amount</span><span /></div>}
          {f.bikeTrips.map((r, i) => (
            <div key={r.id} className="rb-tr">
              <span className="rb-n">{i + 1}</span>
              <input type="date" value={r.date} max={todayStr()} onChange={(x) => row('bikeTrips', i, { date: x.target.value })} aria-label="Date" />
              <input value={r.from} onChange={(x) => row('bikeTrips', i, { from: x.target.value })} placeholder="From" aria-label="From" />
              <input value={r.to} onChange={(x) => row('bikeTrips', i, { to: x.target.value })} placeholder="To" aria-label="To" />
              <input value={r.purpose} onChange={(x) => row('bikeTrips', i, { purpose: x.target.value })} placeholder="Purpose" aria-label="Purpose of travel" />
              <input type="number" min="0" step="0.1" inputMode="decimal" value={r.km} onChange={(x) => row('bikeTrips', i, { km: x.target.value })} placeholder="0" aria-label="Kms" className="num" />
              <span className="num rb-calc">{rs((Number(r.km) || 0) * rate)}</span>
              <button type="button" className="icon-btn" aria-label="Remove trip" onClick={() => delRow('bikeTrips', i)}><Icon.trash /></button>
            </div>
          ))}
          <div className="rb-tr rb-tot"><button type="button" className="btn sm" onClick={() => addRow('bikeTrips', { date: '', from: '', to: '', purpose: '', km: '' })}><Icon.plus />Add bike trip</button><span>{t.km} km · total bike travel (B)</span><b>{rs(t.bike)}</b></div>
        </div>
      </section>

      <section className="rb-sec">
        <h3>4. Claim summary</h3>
        <dl className="rb-sum">
          <div><dt>Total general expenses (A)</dt><dd>{rs(t.expenses)}</dd></div>
          <div><dt>Total bike travel reimbursement (B)</dt><dd>{rs(t.bike)}</dd></div>
          <div><dt>Less: advance already received (C)</dt><dd><input type="number" min="0" step="0.01" inputMode="decimal" value={f.advance} onChange={(x) => set({ advance: x.target.value })} placeholder="0.00" aria-label="Advance received" className="num" /></dd></div>
          <div className="net"><dt>Net amount claimed (A + B − C)</dt><dd>{rs(t.net)}</dd></div>
        </dl>
      </section>

      <section className="rb-sec">
        <h3>5. Supporting documents</h3>
        <div className="rb-docs">
          {(f.documents || []).map((d, i) => (
            <div key={d.key} className="rb-doc">
              <label className="check"><input type="checkbox" checked={d.attached} onChange={(x) => set({ documents: f.documents.map((y, j) => (j === i ? { ...y, attached: x.target.checked } : y)) })} />
                <span>{d.key === 'other' ? 'Other' : d.label}</span></label>
              {d.key === 'other' && <input value={f.otherDocument} onChange={(x) => set({ otherDocument: x.target.value })} placeholder="Please specify" aria-label="Other document" />}
              <label className="rb-pages"><input type="number" min="0" max="500" value={d.pages || ''} onChange={(x) => set({ documents: f.documents.map((y, j) => (j === i ? { ...y, pages: Number(x.target.value) || 0, attached: y.attached || Number(x.target.value) > 0 } : y)) })} aria-label="Number of pages" placeholder="0" /><small className="muted">pages</small></label>
            </div>
          ))}
        </div>
        <div className="rb-files">
          <span className="mono muted">Photos of bills (optional, up to 10; the originals still go to HR)</span>
          <ul>{files.map((x) => <li key={x.id}><Icon.note /><button type="button" className="link-btn" onClick={() => client.download(`/reimbursements/${claim._id}/files/${x.id}`, null, x.name).catch(onError)}>{x.name}</button><small className="muted">{Math.round(x.size / 1024)} KB</small><button type="button" className="icon-btn" aria-label={`Remove ${x.name}`} onClick={() => removeFile(x)}><Icon.trash /></button></li>)}</ul>
          <button type="button" className="btn sm" disabled={!!busy || files.length >= 10} onClick={() => fileRef.current?.click()}><Icon.plus />Add bill photo or PDF</button>
          <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={(x) => { addFiles([...x.target.files]); x.target.value = '' }} />
        </div>
      </section>

      <section className="rb-sec">
        <h3>6. Declaration</h3>
        <label className="check rb-decl"><input type="checkbox" checked={f.declaration} onChange={(x) => set({ declaration: x.target.checked })} />
          <span>I hereby declare that the above expenses were incurred solely for official purposes, the information provided is true and correct, and the attached documents are genuine. I understand that any false claim may lead to disciplinary action.</span></label>
      </section>

      {late && <p className="rb-warn"><Icon.alert />The oldest expense is more than {meta.submitWithinDays} days old. Claims should be sent within {meta.submitWithinDays} days; HR will see it is late.</p>}
      <footer className="rb-actions">
        {!claim.ref && <button type="button" className="link-btn danger" onClick={del}><Icon.trash />{sure ? 'Yes, delete this draft' : 'Delete draft'}</button>}
        <span className="grow" />
        {busy && <span className="muted small">{busy}</span>}
        <button type="button" className="btn" disabled={state.saving} onClick={() => save(false)}>Save draft</button>
        <button type="button" className="btn primary" disabled={!!busy} onClick={send}>Send to HR · {rs(t.net)}</button>
      </footer>
    </div>
  )
}

function ClaimView({ client, claim: c, meta, user, onChanged, onError, notify, refreshBadges }) {
  const [dec, setDec] = useState({ amount: c.totals?.net ?? '', mode: c.paymentMode || 'bank', reason: '' })
  const [pay, setPay] = useState({ amount: c.due || '', date: todayStr(), mode: c.paymentMode || 'bank', reference: '' })
  const [busy, setBusy] = useState(false)
  useEffect(() => { setPay((p) => ({ ...p, amount: c.due || '' })) }, [c.due])
  const act = async (fn, msg) => {
    setBusy(true)
    try { const r = await fn(); onChanged(r.claim); if (msg) notify(msg); refreshBadges?.() } catch (err) { onError(err) } finally { setBusy(false) }
  }
  const approve = () => act(() => client.post(`/reimbursements/${c._id}/decision`, { decision: 'approve', approvedAmount: Number(dec.amount), paymentMode: dec.mode, reason: dec.reason }), `${c.ref} approved`)
  const reject = () => act(() => client.post(`/reimbursements/${c._id}/decision`, { decision: 'reject', reason: dec.reason }), `${c.ref} rejected. ${c.userName.split(' ')[0]} has been told why.`)
  const record = (e) => { e.preventDefault(); act(() => client.post(`/reimbursements/${c._id}/payments`, { ...pay, amount: Number(pay.amount) }), 'Payment recorded') }
  const print = () => client.printPdf(`/reimbursements/${c._id}/form.pdf`, `${c.ref}-reimbursement-form.pdf`).then((how) => notify(how === 'printed' ? 'Choose a printer or Save as PDF. A copy is in Downloads.' : 'Form saved: print it, sign it and hand it to HR with the bills'), onError)
  const t = c.totals || {}
  const mine = c.userId === user._id
  return (
    <div className="rb-form">
      <header className="rb-head">
        <div>
          <span className="mono muted">{c.ref} · {mine ? 'Your claim' : `${c.userName} · ${c.team}`}</span>
          <h2>{c.purpose}</h2>
          <span className="muted small">{fmtDay(c.claimFrom)} to {fmtDay(c.claimTo)} · sent {fmtDateTime(c.submittedAt)}{c.submitCount > 1 ? ` (${plural(c.submitCount, 'time')})` : ''}{c.late ? ' · sent late' : ''}</span>
        </div>
        <div className="rb-head-side">
          <Pill s={c.status} />
          {c.can.print && <button className="btn sm" onClick={print}><Icon.download />Print form (PDF)</button>}
        </div>
      </header>

      <div className="rb-money">
        <div><span className="mono muted">Claimed</span><b>{rs(t.net)}</b></div>
        <div><span className="mono muted">Approved</span><b>{c.approvedAmount != null ? rs(c.approvedAmount) : '—'}</b></div>
        <div><span className="mono muted">Reimbursed</span><b>{rs(c.reimbursed)}</b></div>
        <div><span className="mono muted">Still due</span><b className={c.due > 0 ? 'bad-text' : ''}>{c.approvedAmount != null ? rs(c.due) : '—'}</b></div>
      </div>

      {c.decision && <p className={c.decision.decision === 'reject' ? 'rb-reject' : 'rb-ok'}><b>{c.decision.decision === 'reject' ? 'Rejected' : 'Approved'} by {c.decision.by}</b> · {fmtDateTime(c.decision.at)}{c.decision.reason ? `: ${c.decision.reason}` : ''}</p>}

      {c.can.decide && (
        <section className="rb-sec rb-decide">
          <h3>Your decision</h3>
          <div className="rb-grid">
            <Field label="Amount approved ₹"><input type="number" min="0" step="0.01" value={dec.amount} onChange={(e) => setDec({ ...dec, amount: e.target.value })} className="num" /></Field>
            <Field label="Mode of payment"><select value={dec.mode} onChange={(e) => setDec({ ...dec, mode: e.target.value })}>{Object.entries(MODES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Field label={Number(dec.amount) < t.net ? 'Reason (needed: the person sees it)' : 'Reason / note (needed to reject)'} wide><input value={dec.reason} onChange={(e) => setDec({ ...dec, reason: e.target.value })} placeholder="e.g. Lunch bill missing" /></Field>
          </div>
          <footer className="rb-actions"><span className="grow" /><button className="btn" disabled={busy || dec.reason.trim().length < 3} onClick={reject}>Reject</button><button className="btn primary" disabled={busy} onClick={approve}><Icon.check />Approve {rs(dec.amount)}</button></footer>
        </section>
      )}

      {(c.payments?.length > 0 || c.can.pay) && (
        <section className="rb-sec">
          <h3>Reimbursement record</h3>
          {c.payments?.length > 0 && (
            <table className="tbl"><thead><tr><th>Date</th><th>Amount</th><th>Mode</th><th>Reference</th><th>By</th>{c.can.pay && <th />}</tr></thead>
              <tbody>{c.payments.map((p) => <tr key={p.id}><td>{fmtDay(p.date)}</td><td className="num">{rs(p.amount)}</td><td>{MODES[p.mode]}</td><td>{p.reference}{p.note && <small className="block muted">{p.note}</small>}</td><td>{p.by}</td>
                {c.can.pay && <td><button className="link-btn sm danger" onClick={() => act(() => client.del(`/reimbursements/${c._id}/payments/${p.id}`), 'Payment removed')}>Remove</button></td>}</tr>)}</tbody></table>
          )}
          {c.can.pay && c.due > 0 && (
            <form className="rb-pay" onSubmit={record}>
              <input type="number" min="0" step="0.01" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} aria-label="Amount paid" className="num" />
              <input type="date" value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} aria-label="Date paid" />
              <select value={pay.mode} onChange={(e) => setPay({ ...pay, mode: e.target.value })} aria-label="Mode">{Object.entries(MODES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} placeholder="UTR / voucher no." aria-label="Reference" />
              <button className="btn primary sm" disabled={busy}>Record payment</button>
            </form>
          )}
        </section>
      )}

      <section className="rb-sec">
        <h3>Expenses</h3>
        <table className="tbl rb-ro"><thead><tr><th>#</th><th>Date</th><th>Description</th><th>Category</th><th>Bill no.</th><th className="num">Amount</th></tr></thead>
          <tbody>{(c.expenses || []).map((r, i) => <tr key={r.id}><td>{i + 1}</td><td>{fmtDay(r.date, { day: 'numeric', month: 'short' })}</td><td>{r.description}</td><td>{r.category}</td><td>{r.billNo}</td><td className="num">{rs(r.amount)}</td></tr>)}
            <tr className="tot"><td colSpan={5}>Total expenses (A)</td><td className="num">{rs(t.expenses)}</td></tr></tbody></table>
        {(c.bikeTrips || []).length > 0 && (
          <>
            <h3>Travel by bike</h3>
            <table className="tbl rb-ro"><thead><tr><th>#</th><th>Date</th><th>From</th><th>To</th><th>Purpose</th><th className="num">Kms</th><th className="num">Amount</th></tr></thead>
              <tbody>{c.bikeTrips.map((r, i) => <tr key={r.id}><td>{i + 1}</td><td>{fmtDay(r.date, { day: 'numeric', month: 'short' })}</td><td>{r.from}</td><td>{r.to}</td><td>{r.purpose}</td><td className="num">{r.km}</td><td className="num">{rs(r.amount)}</td></tr>)}
                <tr className="tot"><td colSpan={5}>Total bike travel (B) at {rs(c.bikeRate)}/km</td><td className="num">{t.km}</td><td className="num">{rs(t.bike)}</td></tr></tbody></table>
          </>
        )}
        <dl className="rb-sum">
          <div><dt>A + B</dt><dd>{rs(t.expenses + t.bike)}</dd></div>
          <div><dt>Less advance (C)</dt><dd>{rs(t.advance)}</dd></div>
          <div className="net"><dt>Net amount claimed</dt><dd>{rs(t.net)}</dd></div>
        </dl>
      </section>

      <section className="rb-sec">
        <h3>Documents</h3>
        <ul className="rb-doclist">{(c.documents || []).filter((d) => d.attached).map((d) => <li key={d.key}><Icon.check />{d.key === 'other' ? `Other: ${c.otherDocument}` : d.label}{d.pages ? ` · ${plural(d.pages, 'page')}` : ''}</li>)}
          {!(c.documents || []).some((d) => d.attached) && <li className="muted">None ticked</li>}</ul>
        {(c.files || []).length > 0 && <ul className="rb-files-ro">{c.files.map((x) => <li key={x.id}><button className="link-btn" onClick={() => client.download(`/reimbursements/${c._id}/files/${x.id}`, null, x.name).catch(onError)}><Icon.download />{x.name}</button></li>)}</ul>}
        <p className="muted small">Employee details: {[c.employee?.name, c.employee?.employeeId, c.employee?.designation, c.employee?.department, c.employee?.reportingManager && `reports to ${c.employee.reportingManager}`, c.employee?.contact].filter(Boolean).join(' · ')}</p>
      </section>

      <section className="rb-sec">
        <h3>History</h3>
        <ol className="rb-hist">{[...(c.history || [])].reverse().map((h, i) => <li key={i}><b>{ACTION[h.action] || h.action}</b> <span className="muted">{h.by} · {fmtDateTime(h.at)}</span>{h.note && <span> · {h.note}</span>}</li>)}</ol>
      </section>

      {(c.can.withdraw || c.can.reopen) && (
        <footer className="rb-actions">
          <span className="grow" />
          {c.can.withdraw && <button className="btn" disabled={busy} onClick={() => act(() => client.post(`/reimbursements/${c._id}/withdraw`), 'Taken back. Change it and send it again.')}>Take back to edit</button>}
          {c.can.reopen && <button className="btn primary" disabled={busy} onClick={() => act(() => client.post(`/reimbursements/${c._id}/reopen`), 'Reopened as a draft. Fix it and send it again.')}>Fix and send again</button>}
        </footer>
      )}
    </div>
  )
}
