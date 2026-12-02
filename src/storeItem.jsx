// The store's add / edit / stock in-out / CSV import, the same options as the inventory app (hub 1.15),
// so the Assets page can add things without opening the other app. Uses the hub's /inventory routes.
import { useEffect, useRef, useState } from 'react'
import { Icon, Modal, fmtDateTime } from './ui'

const EMPTY = { name: '', quantity: '', unit: 'pcs', tracking: '', type: '', make: '', model: '', payloadKg: '', specs: '', location: '', condition: 'working', minQuantity: '', assignedTo: '', serials: '', supplier: '', purchasedOn: '', unitPrice: '', notes: '' }
const fromItem = (d) => Object.fromEntries(Object.keys(EMPTY).map((k) => [k, d[k] == null ? '' : String(d[k])]))
const money = (n) => (n == null || n === '' ? '–' : `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`)

let metaCache = null
export function useInventoryMeta(client, onError) {
  const [meta, setMeta] = useState(metaCache)
  useEffect(() => { if (!metaCache) client.get('/inventory/meta').then((m) => { metaCache = m; setMeta(m) }, onError) }, [client, onError])
  return meta
}

/**
 * Add a new item (pick the group first), or open one: stock in / out, edit, history, delete.
 * item: an inventory line from GET /inventory, or null for a new one.
 */
export function StoreItemModal({ client, meta, item, startCategory, can, onClose, onSaved, onError, notify }) {
  const isNew = !item
  const [full, setFull] = useState(item)
  const [cat, setCat] = useState(item?.category || startCategory || '')
  const category = meta?.categories.find((c) => c.key === cat)
  const [f, setF] = useState(item ? fromItem(item) : { ...EMPTY })
  const [editing, setEditing] = useState(isNew)
  const [more, setMore] = useState(!isNew)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [adj, setAdj] = useState({ delta: '', note: '', dir: 1 })
  const [sure, setSure] = useState(false)
  const manage = can('inventory.manage')
  useEffect(() => { if (item) client.get(`/inventory/${item._id}`).then((r) => setFull(r.item), () => {}) }, [client, item])
  useEffect(() => { if (isNew && category) setF((x) => ({ ...x, unit: x.name ? x.unit : (category.example?.unit || 'pcs'), tracking: category.tracking || (['raw_material', 'mechanical'].includes(category.key) ? 'lot' : 'unit') })) }, [cat]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const condLabels = Object.fromEntries((meta?.conditions || []).map((c) => [c.key, c.label]))

  const save = async (e, again) => {
    e?.preventDefault()
    if (isNew && !cat) return setError('Pick a group first')
    setBusy(true); setError('')
    try {
      const body = { ...f }
      if (!body.payloadKg) delete body.payloadKg
      if (isNew) {
        const r = await client.post('/inventory', { ...body, category: cat })
        notify(`Added ${r.item.name} (${r.item.ref})`)
        onSaved(r.item)
        if (again) setF((x) => ({ ...EMPTY, unit: x.unit, type: x.type, location: x.location, condition: x.condition, tracking: x.tracking }))
        else onClose()
      } else {
        const r = await client.patch(`/inventory/${item._id}`, body)
        setFull(r.item); setF(fromItem(r.item)); setEditing(false)
        notify('Saved')
        onSaved(r.item)
      }
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  const adjust = async (e) => {
    e.preventDefault()
    const n = Number(adj.delta)
    if (!Number.isInteger(n) || n <= 0) return setError('Enter how many, a whole number')
    setBusy(true); setError('')
    try {
      const r = await client.post(`/inventory/${item._id}/adjust`, { delta: n * adj.dir, note: adj.note })
      setFull(r.item); setF(fromItem(r.item)); setAdj({ delta: '', note: '', dir: adj.dir })
      notify(`${adj.dir > 0 ? 'Added' : 'Took out'} ${n}. Now ${r.item.quantity} ${r.item.unit}`)
      onSaved(r.item)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  const remove = async () => {
    if (!sure) { setSure(true); return }
    try { await client.del(`/inventory/${item._id}`); notify(`${item.name} deleted`, 'muted'); onSaved(null); onClose() } catch (err) { onError(err) }
  }

  const field = (k, label, p = {}) => (
    <label className={p.wide ? 'span2' : ''}>
      <span className="mono">{label}{p.required && ' *'}</span>
      {p.textarea ? <textarea value={f[k]} onChange={set(k)} rows={p.rows || 3} placeholder={p.placeholder} />
        : <input value={f[k]} onChange={set(k)} required={p.required} type={p.type || 'text'} inputMode={p.inputMode} min={p.min} step={p.step} placeholder={p.placeholder} list={p.list} autoFocus={p.autoFocus} />}
    </label>
  )

  const title = isNew ? (category ? `Add to ${category.label.toLowerCase()}` : 'Add to the store') : `${full?.ref || item.ref} · ${full?.name || item.name}`
  return (
    <Modal title={title} onClose={onClose} wide>
      {editing ? (
        <form className="form-grid" onSubmit={save}>
          {isNew && (
            <div className="span2 si-groups" role="radiogroup" aria-label="Group">
              {(meta?.categories || []).map((c) => <button type="button" key={c.key} role="radio" aria-checked={cat === c.key} className={`si-group${cat === c.key ? ' on' : ''}`} onClick={() => setCat(c.key)}><b>{c.label}</b><small>{c.types.slice(0, 3).join(', ')}…</small></button>)}
            </div>
          )}
          {(cat || !isNew) && (
            <>
              {field('name', 'What is it', { required: true, wide: true, autoFocus: true, placeholder: category?.example?.name })}
              {field('quantity', 'How many', { required: true, type: 'number', min: 0, step: 1, inputMode: 'numeric', placeholder: '0' })}
              <label><span className="mono">Counted in</span>
                <select value={f.unit} onChange={set('unit')}>{[...new Set(['pcs', 'Nos', 'sets', 'boxes', 'm', 'kg', 'sheets', 'litres', 'pairs', f.unit])].filter(Boolean).map((u) => <option key={u}>{u}</option>)}</select>
              </label>
              {!more ? <button type="button" className="span2 ev-more-btn" onClick={() => setMore(true)}><Icon.plus />More details (make, model, where it is kept, minimum stock, price…)</button> : (
                <>
                  {field('type', 'Type', { list: `types-${cat}`, placeholder: category?.types[0] })}
                  <datalist id={`types-${cat}`}>{(category?.types || []).map((t) => <option key={t} value={t} />)}</datalist>
                  <label><span className="mono">Condition</span><select value={f.condition} onChange={set('condition')}>{(meta?.conditions || []).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></label>
                  {field('make', 'Make / brand', { placeholder: category?.example?.make })}
                  {field('model', 'Model', { placeholder: category?.example?.model })}
                  {field('specs', 'Specs', { wide: true, placeholder: category?.example?.specs })}
                  {field('location', 'Where it is kept', { placeholder: category?.example?.location })}
                  {field('minQuantity', 'Warn me below', { type: 'number', min: 0, step: 1, inputMode: 'numeric', placeholder: 'e.g. 5' })}
                  <label className="span2"><span className="mono">When it goes into a project</span>
                    <select value={f.tracking} onChange={set('tracking')}><option value="unit">Give each piece its own tag</option><option value="lot">One tag for the whole lot (nuts, bolts, cable…)</option></select>
                  </label>
                  {field('assignedTo', 'Given to (person or team)', { wide: true })}
                  {field('serials', 'Serial numbers', { textarea: true, wide: true, rows: 2, placeholder: 'One per line' })}
                  {field('supplier', 'Supplier')}
                  {field('purchasedOn', 'Bought on', { type: 'date' })}
                  {field('unitPrice', 'Price each (₹)', { type: 'number', min: 0, step: 'any', inputMode: 'decimal' })}
                  {f.payloadKg !== '' ? field('payloadKg', 'Payload (kg)', { type: 'number', min: 0, step: 'any' }) : <span />}
                  {field('notes', 'Notes', { textarea: true, wide: true })}
                </>
              )}
            </>
          )}
          {error && <p className="span2 form-error" role="alert">{error}</p>}
          <footer className="span2 modal-actions">
            <span className="grow" />
            {!isNew && <button type="button" className="btn sm" onClick={() => { setEditing(false); setF(fromItem(full)); setError('') }}>Cancel</button>}
            {isNew && <button type="button" className="btn sm" onClick={onClose}>Cancel</button>}
            {isNew && cat && <button type="button" className="btn sm" onClick={(e) => save(e, true)} disabled={busy}>Add, then another</button>}
            <button className="btn primary sm" disabled={busy || (isNew && !cat)}>{busy ? 'Saving…' : isNew ? 'Add' : 'Save changes'}</button>
          </footer>
        </form>
      ) : full && (
        <div className="si-view">
          <div className="si-qty">
            <div><b className={full.low ? 'bad-text' : ''}>{full.quantity}</b><span>{full.unit} in the store{full.minQuantity != null ? ` · warn below ${full.minQuantity}` : ''}</span></div>
            <span className="tag">{condLabels[full.condition] || full.condition}</span>
          </div>
          {manage && (
            <form className="si-adjust" onSubmit={adjust}>
              <div className="seg-ctl" role="group" aria-label="Stock in or out">
                <button type="button" className={adj.dir > 0 ? 'on' : ''} onClick={() => setAdj((a) => ({ ...a, dir: 1 }))}>Stock in</button>
                <button type="button" className={adj.dir < 0 ? 'on' : ''} onClick={() => setAdj((a) => ({ ...a, dir: -1 }))}>Stock out</button>
              </div>
              <input type="number" min="1" step="1" value={adj.delta} onChange={(e) => setAdj((a) => ({ ...a, delta: e.target.value }))} placeholder="Qty" aria-label="How many" />
              <input value={adj.note} onChange={(e) => setAdj((a) => ({ ...a, note: e.target.value }))} placeholder={adj.dir > 0 ? 'Note: new purchase…' : 'Note: sent to site…'} aria-label="Note" />
              <button className="btn primary sm" disabled={busy || !adj.delta}>{adj.dir > 0 ? 'Add' : 'Take out'}</button>
            </form>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
          <dl className="ev-dl">
            {[['Group', meta?.categories.find((c) => c.key === full.category)?.label], ['Type', full.type], ['Make', full.make], ['Model', full.model], ['Specs', full.specs], ['Kept at', full.location], ['Into projects', full.tracking === 'lot' ? 'One tag per lot' : 'One tag per piece'], ['Given to', full.assignedTo], ['Supplier', full.supplier], ['Bought on', full.purchasedOn], ['Price each', full.unitPrice != null ? money(full.unitPrice) : ''], ['Stock value', full.unitPrice ? money(full.unitPrice * full.quantity) : '']]
              .filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
          {full.serials && <div><span className="mono muted">Serial numbers</span><p className="mono small pre">{full.serials}</p></div>}
          {full.notes && <div><span className="mono muted">Notes</span><p className="pre">{full.notes}</p></div>}
          {full.history?.length > 0 && (
            <div className="si-hist">
              <span className="mono muted">History</span>
              <ul>
                {[...full.history].reverse().slice(0, 20).map((h, i) => (
                  <li key={i}><span className={`si-chg ${h.change > 0 ? 'up' : h.change < 0 ? 'down' : ''}`}>{h.change > 0 ? `+${h.change}` : h.change}</span><span><b>{h.note}</b><small className="muted">{h.by} · {fmtDateTime(h.at)} · now {h.quantity}</small></span></li>
                ))}
              </ul>
            </div>
          )}
          <footer className="modal-actions">
            {can('inventory.delete') && <button className="link-btn danger" onClick={remove}><Icon.trash />{sure ? `Yes, delete ${full.name}` : 'Delete'}</button>}
            <span className="grow" />
            {manage && <button className="btn primary sm" onClick={() => setEditing(true)}><Icon.edit />Edit</button>}
          </footer>
        </div>
      )}
    </Modal>
  )
}

const OUTCOME = { added: 'Will add', updated: 'Will update', skipped: 'Skip', failed: 'Problem' }
const DONE = { added: 'Added', updated: 'Updated', skipped: 'Skipped', failed: 'Not imported' }
const OUT_TONE = { added: 'good', updated: 'new', skipped: 'muted', failed: 'bad' }

/** CSV import into the store: checked first (nothing saved), then imported. Same as the inventory app. */
export function ImportModal({ client, meta, onClose, onDone, notify }) {
  const [cat, setCat] = useState('')
  const [file, setFile] = useState(null)
  const [onExisting, setOnExisting] = useState('update')
  const [check, setCheck] = useState(null)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef(null)
  const run = async (text, dryRun) => {
    setBusy(true); setError('')
    try {
      const r = await client.post('/inventory/import', { category: cat || undefined, csv: text, dryRun, onExisting })
      if (dryRun) setCheck(r)
      else { setResult(r); notify(`Imported: ${r.counts.added} added, ${r.counts.updated} updated`); onDone() }
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  const pick = async (f) => {
    setError(''); setCheck(null); setResult(null)
    if (!f) return
    if (!/\.(csv|txt)$/i.test(f.name) && f.type !== 'text/csv') return setError('Choose a .csv file. In Excel: File › Save as › CSV UTF-8.')
    if (f.size > 1.5 * 1024 * 1024) return setError('The file is larger than 1.5 MB: split it in two.')
    const text = await f.text()
    setFile({ name: f.name, text, rows: text.split(/\r?\n/).filter((l) => l.trim()).length - 1 })
    run(text, true)
  }
  const template = async () => { try { await client.download('/inventory/template.csv', cat ? { category: cat } : undefined, 'inventory-template.csv') } catch (e) { setError(e.message) } }
  const shown = result || check
  const okRows = check ? check.counts.added + check.counts.updated : 0
  return (
    <Modal title="Import a CSV into the store" onClose={onClose} wide>
      <div className="si-import">
        {!result && (
          <>
            <label><span className="mono muted">Into</span>
              <select value={cat} onChange={(e) => { setCat(e.target.value); setCheck(null) }}>
                <option value="">The group named in each row (a category column)</option>
                {(meta?.categories || []).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
            </label>
            <button type="button" className="si-drop" onClick={() => input.current?.click()}>
              <Icon.download />
              {file ? <span><b>{file.name}</b><small className="muted">{file.rows} rows · click to choose another</small></span> : <span><b>Choose a CSV file</b><small className="muted">Needs at least a name and a quantity column</small></span>}
            </button>
            <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={(e) => { pick(e.target.files[0]); e.target.value = '' }} />
            <div className="si-opts">
              <button type="button" className="link-btn" onClick={template}><Icon.download />Download the template</button>
              <label><span className="mono muted">Items already in the store</span>
                <select value={onExisting} onChange={(e) => { setOnExisting(e.target.value); setCheck(null) }}>
                  <option value="update">Set the quantity to the file's number</option>
                  <option value="add">Add the file's number to the stock</option>
                  <option value="skip">Leave them as they are</option>
                </select>
              </label>
            </div>
          </>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        {busy && <p className="loading">{check ? 'Importing…' : 'Checking every row…'}</p>}
        {shown && !busy && (
          <div className="si-check">
            <div className="toolbar">{Object.entries(shown.counts).filter(([, n]) => n).map(([k, n]) => <span key={k} className={`pill tone-${OUT_TONE[k]}`}><i />{n} {(result ? DONE : OUTCOME)[k].toLowerCase()}</span>)}{!result && <span className="muted small">Nothing is saved until you press Import.</span>}</div>
            <ul className="si-rows">
              {shown.results.slice(0, 200).map((r) => <li key={r.line}><span className="mono muted">{r.line}</span><b>{r.name || '–'}</b><span className={`pill tone-${OUT_TONE[r.outcome]}`}><i />{(result ? DONE : OUTCOME)[r.outcome]}</span><small className="muted">{r.message}</small></li>)}
            </ul>
          </div>
        )}
        <footer className="modal-actions">
          <span className="grow" />
          {result ? <button className="btn primary sm" onClick={onClose}>Done</button> : (
            <>
              <button className="btn sm" onClick={onClose}>Cancel</button>
              <button className="btn primary sm" disabled={!check || !okRows || busy} onClick={() => run(file.text, false)}>{check && okRows ? `Import ${okRows} row${okRows === 1 ? '' : 's'}` : 'Import'}</button>
            </>
          )}
        </footer>
      </div>
    </Modal>
  )
}
