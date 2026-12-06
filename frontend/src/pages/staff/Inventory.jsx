import React, { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, results } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { naira } from '../../lib/pricing'
import { Chip, Empty, ErrorBox, Field, Icon, Loading, Modal, PageHeader, Spinner, toast } from '../../components/ui'

const UNITS = [['kg', 'Kilogram'], ['g', 'Gram'], ['l', 'Litre'], ['ml', 'Millilitre'], ['pcs', 'Pieces'], ['portion', 'Portions'], ['pack', 'Packs'], ['bottle', 'Bottles'], ['crate', 'Crates']]
const qty = (v) => Number(v).toLocaleString(undefined, { maximumFractionDigits: 3 })

function ItemModal({ item, onClose, onSaved }) {
  const editing = Boolean(item?.id)
  const [form, setForm] = useState({
    name: item?.name || '', unit: item?.unit || 'pcs', reorder_level: item?.id ? String(Number(item.reorder_level)) : '',
    cost_per_unit: item?.id ? String(Number(item.cost_per_unit)) : '', supplier: item?.supplier || '', opening_quantity: '',
    item_type: item?.item_type || 'INGREDIENT', selling_price: item?.selling_price ?? '',
  })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }))
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const body = { ...form, reorder_level: form.reorder_level || 0, cost_per_unit: form.cost_per_unit || 0, selling_price: form.selling_price === '' ? null : form.selling_price, opening_quantity: form.opening_quantity || 0 }
      if (editing) delete body.opening_quantity
      await api(editing ? `inventory/${item.id}/` : 'inventory/', { method: editing ? 'PATCH' : 'POST', body })
      toast(editing ? 'Stock item updated' : 'Stock item added')
      onSaved()
    } catch (err) {
      setErrors(Object.keys(err.fields).length ? err.fields : { detail: err.message })
    } finally { setBusy(false) }
  }
  return (
    <Modal title={editing ? `Edit ${item.name}` : 'Add stock item'} onClose={onClose} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button form="inv-form" className="btn-primary" disabled={busy}>{busy && <Spinner />}Save</button>
    </>}>
      <form id="inv-form" onSubmit={submit} className="space-y-4">
        {errors.detail && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{errors.detail}</p>}
        <Field label="Name" id="i-name" error={errors.name}><input id="i-name" className="input" value={form.name} onChange={set('name')} required placeholder="e.g. Rice (parboiled)" /></Field>
        <Field label="Item type" id="i-type"><select id="i-type" className="input" value={form.item_type} onChange={e => setForm(f => ({ ...f, item_type: e.target.value, ...(!editing && e.target.value === 'DRINK' ? { unit: 'bottle' } : {}) }))}><option value="INGREDIENT">Ingredient</option><option value="DRINK">Drink</option><option value="OTHER">Other</option></select></Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Count stock in" id="i-unit" hint="Use bottles if you sell by the bottle."><select id="i-unit" className="input" value={form.unit} onChange={set('unit')}>{UNITS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field label="Low-stock warning level" id="i-re" hint="Warn when store stock reaches this quantity or less; does not order stock." error={errors.reorder_level}><input id="i-re" className="input" inputMode="decimal" value={form.reorder_level} onChange={set('reorder_level')} /></Field>
          <Field label="Purchase price per unit (NGN)" id="i-cost" error={errors.cost_per_unit}><input id="i-cost" className="input" inputMode="decimal" value={form.cost_per_unit} onChange={set('cost_per_unit')} /></Field>
          <Field label="Selling price per unit (NGN)" id="i-sell" hint="Before VAT; leave blank if not sold directly" error={errors.selling_price}><input id="i-sell" className="input" type="number" min="0" step="0.01" value={form.selling_price} onChange={set('selling_price')} /></Field>
          {!editing && <Field label="Starting stock in store" hint="Quantity you already have when adding this item." id="i-open" error={errors.opening_quantity}><input id="i-open" className="input" inputMode="decimal" value={form.opening_quantity} onChange={set('opening_quantity')} /></Field>}
        </div>
        <p className="rounded-xl bg-paper p-3 text-sm">{form.selling_price !== '' ? <>Estimated gross profit per {form.unit}: <b>{naira(Number(form.selling_price) - Number(form.cost_per_unit || 0))}</b>.</> : 'Add a selling price to enable direct sales.'} Both prices must use the same unit. For bottles purchased by the crate, enter the purchase price per bottle. Profit excludes VAT and overheads.</p>
        <Field label="Supplier (optional)" id="i-sup"><input id="i-sup" className="input" value={form.supplier} onChange={set('supplier')} /></Field>
      </form>
    </Modal>
  )
}

function AdjustModal({ item, onClose, onSaved }) {
  const [kind, setKind] = useState('RESTOCK')
  const [location, setLocation] = useState('STORE')
  const [quantity, setQuantity] = useState('')
  const [unitCost, setUnitCost] = useState('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const body = { kind, location, quantity: quantity || 0, note }
      if (kind === 'RESTOCK' && unitCost) body.unit_cost = unitCost
      await api(`inventory/${item.id}/adjust/`, { method: 'POST', body })
      toast('Stock updated')
      onSaved()
    } catch (err) { setErrors(Object.keys(err.fields).length ? err.fields : { detail: err.message }) }
    finally { setBusy(false) }
  }
  const labels = { RESTOCK: 'Quantity received', WASTE: 'Quantity wasted', ADJUSTMENT: 'Counted quantity on hand' }
  return (
    <Modal title={`Update stock - ${item.name}`} onClose={onClose} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button form="adj" className="btn-primary" disabled={busy}>{busy && <Spinner />}Save</button>
    </>}>
      <form id="adj" onSubmit={submit} className="space-y-4">
        {errors.detail && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{errors.detail}</p>}
        <p className="text-sm text-muted">Currently <b className="text-ink">{qty(location === 'BAR' ? item.bar_quantity : item.quantity)} {item.unit}</b> in {location.toLowerCase()} stock.</p>
        <Field label="Stock location" id="a-location"><select id="a-location" className="input" value={location} onChange={e => { setLocation(e.target.value); if (e.target.value === 'BAR') setKind('WASTE') }}><option value="STORE">Store</option><option value="BAR">Bar</option></select></Field>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Type of change">
          {[['RESTOCK', 'Restock'], ['WASTE', 'Waste'], ['ADJUSTMENT', 'Stock count']].filter(([v]) => location === 'STORE' || v !== 'RESTOCK').map(([v, l]) => (
            <button type="button" key={v} role="radio" aria-checked={kind === v} onClick={() => setKind(v)}
              className={`rounded-xl border px-3 py-2.5 text-sm font-semibold ${kind === v ? 'border-ink bg-ink text-paper' : 'border-line bg-white'}`}>{l}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label={`${labels[kind]} (${item.unit})`} id="a-q" error={errors.quantity}><input id="a-q" className="input" inputMode="decimal" value={quantity} onChange={e => setQuantity(e.target.value.replace(/[^0-9.]/g, ''))} required /></Field>
          {kind === 'RESTOCK' && <Field label="Unit cost (optional)" id="a-c"><input id="a-c" className="input" inputMode="decimal" value={unitCost} onChange={e => setUnitCost(e.target.value.replace(/[^0-9.]/g, ''))} placeholder={String(Number(item.cost_per_unit))} /></Field>}
        </div>
        <Field label={location === 'BAR' ? 'Reason (required)' : 'Note (optional)'} id="a-n"><input required={location === 'BAR'} id="a-n" className="input" value={note} onChange={e => setNote(e.target.value)} placeholder="Supplier invoice, reason..." /></Field>
      </form>
    </Modal>
  )
}

export function KitchenModal({ item, source, onClose, onSaved }) {
  const [quantity, setQuantity] = useState('')
  const [recipient, setRecipient] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const returning = Boolean(source)
  const [destination, setDestination] = useState(source ? (source.kind === 'BAR_ISSUE' ? 'bar' : 'kitchen') : (item.item_type === 'DRINK' ? 'bar' : 'kitchen'))
  const submit = async e => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const movement = await api(`inventory/${item.id}/${destination}/`, { method: 'POST', body: {
        quantity, recipient, note, ...(source ? { source_issue: source.id } : {}),
      } })
      toast(`${returning ? 'Return' : `${destination} issue`} recorded · ${movement.reference}`)
      onSaved()
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  return <Modal title={returning ? `Return from ${destination}` : `Issue to ${destination}`} onClose={onClose} footer={<>
    <button className="btn-ghost" onClick={onClose}>Cancel</button>
    <button form="kitchen-movement" className="btn-primary" disabled={busy}>{busy && <Spinner />}{returning ? 'Record return' : 'Record issue'}</button>
  </>}>
    <form id="kitchen-movement" onSubmit={submit} className="space-y-4">
      <div className="rounded-xl bg-paper p-4"><p className="font-semibold">{item.name}</p><p className="mt-1 text-sm text-muted">{returning ? `${source.reference} · ${qty(source.returnable_quantity)} ${item.unit} available to return` : `Store balance: ${qty(item.quantity)} ${item.unit}`}</p></div>
      {!returning && <><Field label="Issue to" id="k-destination"><select id="k-destination" className="input" value={destination} onChange={e => setDestination(e.target.value)}><option value="kitchen">Kitchen</option><option value="bar">Bar</option></select></Field><p className="text-sm text-muted">{destination === 'bar' ? 'Transfers stock from store to bar. Record drink sales in Sales to reduce the bar balance.' : 'Deducts store stock for kitchen use. Manage dish availability on the Menu page.'} Menu orders will no longer deduct this item from the store.</p></>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <Field label={`Quantity (${item.unit})`} id="k-qty"><input id="k-qty" className="input" type="number" min="0.001" step="0.001" max={returning ? source.returnable_quantity : item.quantity} value={quantity} onChange={e => setQuantity(e.target.value)} required /></Field>
      <Field label={returning ? `Returned by (${destination} staff)` : `Collected by (${destination} staff)`} id="k-recipient"><input id="k-recipient" className="input" maxLength={120} value={recipient} onChange={e => setRecipient(e.target.value)} required /></Field>
      <Field label={returning ? 'Reason for return' : 'Purpose / notes'} id="k-note"><input id="k-note" className="input" maxLength={200} value={note} onChange={e => setNote(e.target.value)} required placeholder={returning ? 'Unused stock returned to store' : destination === 'bar' ? 'Evening bar service' : 'Lunch preparation'} /></Field>
      <p className="text-xs text-muted">Your staff account and the current time are recorded automatically. Saved movements cannot be edited or deleted.</p>
    </form>
  </Modal>
}

function Movements({ isAdmin }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [kind, setKind] = useState('')
  const [next, setNext] = useState(false)
  const [returning, setReturning] = useState(null)
  const load = useCallback(() => {
    setError(''); setRows(null)
    api('inventory/movements/', { params: { page_size: 50, page, kind } }).then(d => {
      setRows(results(d)); setNext(Boolean(d.next))
    }).catch(e => setError(e.message))
  }, [page, kind])
  useEffect(load, [load])
  const tone = { RESTOCK: 'green', SALE: 'blue', RETURN: 'gray', WASTE: 'red', ADJUSTMENT: 'amber', ISSUE: 'amber', KITCHEN_BACK: 'green', BAR_ISSUE: 'blue', BAR_BACK: 'green', BAR_SALE: 'blue', BAR_WASTE: 'red', BAR_COUNT: 'amber' }
  return <>
    <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
      <label className="text-sm font-semibold" htmlFor="movement-type">Movement type</label>
      <select id="movement-type" className="input !w-auto" value={kind} onChange={e => { setKind(e.target.value); setPage(1) }}>
        <option value="">All movements</option><option value="BAR_ISSUE">Bar issues</option><option value="BAR_BACK">Bar returns</option><option value="BAR_SALE">Bar sales</option><option value="BAR_WASTE">Bar waste</option><option value="BAR_COUNT">Bar stock counts</option><option value="ISSUE">Kitchen issues</option><option value="KITCHEN_BACK">Kitchen returns</option><option value="RESTOCK">Restocks</option><option value="WASTE">Waste</option><option value="ADJUSTMENT">Stock counts</option><option value="SALE">Store sales / order deductions</option><option value="RETURN">Cancelled orders</option>
      </select>
      <button className="btn-ghost btn-sm ml-auto" onClick={load}>Refresh</button>
    </div>
    {error ? <ErrorBox message={error} onRetry={load} /> : !rows ? <Loading /> : !rows.length ? <Empty icon="box" title="No stock movements found" /> : <div className="overflow-x-auto">
      <table className="w-full">
        <thead className="table-head border-b border-line bg-paper/60"><tr><th>Reference / time</th><th>Item</th><th>Type</th><th className="!text-right">Store change</th><th className="!text-right">Bar change</th><th className="!text-right">Store balance</th><th className="!text-right">Bar balance</th><th>Collected / returned by</th><th>Recorded by</th><th>Notes</th>{isAdmin && <th>Return</th>}</tr></thead>
        <tbody className="divide-y divide-line">{rows.map(m => <tr key={m.id} className="table-row">
          <td className="whitespace-nowrap"><b>{m.reference}</b><p className="text-xs text-muted">{new Date(m.created_at).toLocaleString('en-GB', { timeZone: 'Africa/Lagos', dateStyle: 'medium', timeStyle: 'short' })} WAT</p></td>
          <td className="font-medium">{m.item_name}</td><td><Chip tone={tone[m.kind]}>{m.kind_display}</Chip></td>
          <td className={`text-right font-semibold ${Number(m.change) < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{Number(m.change) > 0 ? '+' : ''}{qty(m.change)} {m.unit}</td>
          <td className="text-right">{Number(m.bar_change) > 0 ? '+' : ''}{qty(m.bar_change)} {m.unit}</td>
          <td className="text-right">{qty(m.balance_after)} {m.unit}</td><td className="text-right">{m.bar_balance_after == null ? '—' : `${qty(m.bar_balance_after)} ${m.unit}`}</td><td>{m.recipient || '—'}</td><td>{m.created_by_name || 'System / customer'}</td>
          <td className="min-w-[160px] text-muted">{m.note}{(m.source_reference || m.order_code) && <p className="text-xs">{m.source_reference || m.order_code}</p>}</td>
          {isAdmin && <td>{['ISSUE', 'BAR_ISSUE'].includes(m.kind) && Number(m.returnable_quantity) > 0 && <button className="btn-ghost btn-sm whitespace-nowrap" onClick={() => setReturning(m)}>Record return</button>}</td>}
        </tr>)}</tbody>
      </table>
    </div>}
    <div className="flex items-center justify-between border-t border-line p-4"><button className="btn-ghost btn-sm" disabled={page === 1 || !rows} onClick={() => setPage(p => p - 1)}>Previous</button><span className="text-sm">Page {page}</span><button className="btn-ghost btn-sm" disabled={!next || !rows} onClick={() => setPage(p => p + 1)}>Next</button></div>
    {returning && <KitchenModal item={{ id: returning.item, name: returning.item_name, unit: returning.unit }} source={returning} onClose={() => setReturning(null)} onSaved={() => { setReturning(null); load() }} />}
  </>
}

export default function Inventory() {
  const { isAdmin } = useAuth()
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') || 'stock'
  const low = params.get('low') === 'true'
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState(null)
  const [adjusting, setAdjusting] = useState(null)
  const [issuing, setIssuing] = useState(null)

  const load = useCallback(() => {
    setError('')
    api('inventory/', { params: { page_size: 200, search, low: low ? 'true' : '' } }).then(d => setItems(results(d))).catch(e => setError(e.message))
  }, [search, low])
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t) }, [load])

  const totalValue = (items || []).reduce((a, i) => a + Number(i.stock_value), 0)
  const lowCount = (items || []).filter(i => i.is_low).length
  const remove = async (i) => {
    if (!window.confirm(`Delete ${i.name}?`)) return
    try { await api(`inventory/${i.id}/`, { method: 'DELETE' }); load(); toast('Deleted') } catch (e) { toast(e.message, 'error') }
  }

  return (
    <div>
      <PageHeader title="Inventory" subtitle="Track store and bar balances, purchase and selling prices, issues, sales and returns."
        actions={isAdmin && <button className="btn-primary" onClick={() => setEditing({})}><Icon name="plus" className="size-4" />Add stock item</button>} />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {[['stock', 'Stock levels'], ['history', 'Movement history']].map(([k, l]) => (
          <button key={k} onClick={() => setParams(k === 'stock' ? {} : { tab: k })} aria-pressed={tab === k}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold ${tab === k ? 'bg-ink text-paper' : 'bg-white ring-1 ring-line'}`}>{l}</button>
        ))}
      </div>
      {tab === 'history' ? <div className="card overflow-hidden"><Movements isAdmin={isAdmin} /></div> : (
        <>
          <div className="card mb-5 flex flex-wrap items-center gap-3 p-3">
            <label className="relative min-w-[200px] flex-1">
              <span className="sr-only">Search stock</span>
              <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input type="search" className="input py-2 pl-9" placeholder="Search items or suppliers..." value={search} onChange={e => setSearch(e.target.value)} />
            </label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={low} onChange={e => setParams(e.target.checked ? { low: 'true' } : {})} />Low stock only</label>
            <span className="ml-auto text-sm text-muted">Stock value <b className="text-ink">{naira(totalValue)}</b>{lowCount > 0 && <> - <span className="text-ember">{lowCount} low</span></>}</span>
          </div>
          {error ? <ErrorBox message={error} onRetry={load} /> : !items ? <Loading /> : items.length === 0 ? (
            <div className="card"><Empty icon="box" title={low ? 'Nothing is low on stock' : 'No stock items yet'} action={isAdmin && !low && <button className="btn-primary btn-sm" onClick={() => setEditing({})}>Add stock item</button>}>
              {!low && 'Add ingredients, drinks or other stock. Use the same unit for purchases, issues and sales.'}
            </Empty></div>
          ) : (
            <><p className="mb-3 text-xs text-muted">Buy and sell prices are per stock unit, before VAT. Estimated profit uses the current recorded purchase price and excludes overheads. Stock value includes store + bar. Low-stock flags refer to the store.</p><div className="card overflow-x-auto">
              <table className="w-full">
                <thead className="table-head border-b border-line bg-paper/60"><tr><th>Item</th><th className="!text-right">Store</th><th className="!text-right">Bar</th><th className="!text-right">Warn at</th><th className="!text-right">Buy / unit</th><th className="!text-right">Sell / unit</th><th className="!text-right">Est. profit / unit</th><th className="!text-right">Value</th><th>Status</th>{isAdmin && <th><span className="sr-only">Actions</span></th>}</tr></thead>
                <tbody className="divide-y divide-line">
                  {items.map(i => (
                    <tr key={i.id} className="table-row">
                      <td className="min-w-[200px]"><p className="font-medium">{i.name}</p><p className="text-xs text-muted">{i.item_type === 'DRINK' ? 'Drink' : i.item_type === 'OTHER' ? 'Other' : 'Ingredient'} · {i.kitchen_managed ? 'Manual issues' : 'Order deductions'} · {i.supplier || i.unit_display}{i.used_in_count ? ` - used in ${i.used_in_count} dish${i.used_in_count > 1 ? 'es' : ''}` : ''}</p></td>
                      <td className="whitespace-nowrap text-right font-semibold">{qty(i.quantity)} {i.unit}</td>
                      <td className="whitespace-nowrap text-right font-semibold">{qty(i.bar_quantity)} {i.unit}</td>
                      <td className="text-right text-muted">{qty(i.reorder_level)}</td>
                      <td className="text-right">{naira(i.cost_per_unit)}</td>
                      <td className="text-right">{i.selling_price == null ? '—' : naira(i.selling_price)}</td>
                      <td className={`text-right ${Number(i.unit_profit) < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{i.unit_profit == null ? '—' : <>{naira(i.unit_profit)}<span className="block text-xs">{i.profit_margin == null ? 'No margin' : `${i.profit_margin}% margin`}</span></>}</td>
                      <td className="text-right">{naira(i.stock_value)}</td>
                      <td>{Number(i.quantity) <= 0 ? <Chip tone="red">Out</Chip> : i.is_low ? <Chip tone="amber">Low</Chip> : <Chip tone="green">OK</Chip>}</td>
                      {isAdmin && (
                        <td className="whitespace-nowrap text-right">
                          <button className="btn-primary btn-sm mr-2" disabled={!i.is_active || Number(i.quantity) <= 0} onClick={() => setIssuing(i)}>{i.item_type === 'DRINK' ? 'Issue to bar' : 'Issue stock'}</button>
                          <button className="btn-ghost btn-sm" onClick={() => setAdjusting(i)}>Update stock</button>
                          <button className="ml-1 rounded-lg p-1.5 text-muted hover:bg-paper" onClick={() => setEditing(i)} aria-label={`Edit ${i.name}`}><Icon name="edit" className="size-4" /></button>
                          <button className="rounded-lg p-1.5 text-muted hover:bg-paper hover:text-red-600" onClick={() => remove(i)} aria-label={`Delete ${i.name}`}><Icon name="trash" className="size-4" /></button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div></>
          )}
        </>
      )}
      {issuing && <KitchenModal item={issuing} onClose={() => setIssuing(null)} onSaved={() => { setIssuing(null); load() }} />}
      {editing && <ItemModal item={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
      {adjusting && <AdjustModal item={adjusting} onClose={() => setAdjusting(null)} onSaved={() => { setAdjusting(null); load() }} />}
    </div>
  )
}
