import React, { useEffect, useRef, useState } from 'react'
import { api, results } from '../lib/api'
import { naira } from '../lib/pricing'
import { Field, Modal, Spinner } from './ui'

const newLine = () => ({ key: crypto.randomUUID(), kind: 'inventory', inventory_item: '', location: 'BAR', name: '', quantity: '1', unit_price: '', unit_cost: '' })

export default function RecordSale({ onClose, onSaved }) {
  const [stock, setStock] = useState([])
  const [loading, setLoading] = useState(true)
  const [vatRate, setVatRate] = useState(null)
  const [lines, setLines] = useState([newLine()])
  const [customer, setCustomer] = useState('')
  const [note, setNote] = useState('')
  const [method, setMethod] = useState('CASH')
  const [tendered, setTendered] = useState('')
  const [reference, setReference] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const requestId = useRef(crypto.randomUUID())
  useEffect(() => {
    let active = true
    async function load() {
      try {
        const all = []
        let page = 1, data
        do { data = await api('inventory/', { params: { page_size: 200, page } }); all.push(...results(data)); page++ } while (data.next)
        const menu = await api('menu/', { auth: false })
        if (active) { setStock(all.filter(i => i.is_active)); setVatRate(Number(menu.vat_rate)); setLoading(false) }
      } catch (e) { if (active) { setError(e.message); setLoading(false) } }
    }
    load()
    return () => { active = false }
  }, [])
  const setLine = (key, update) => setLines(ls => ls.map(l => l.key === key ? { ...l, ...update } : l))
  const itemFor = l => stock.find(i => String(i.id) === l.inventory_item)
  const priceFor = l => Number(l.kind === 'inventory' ? itemFor(l)?.selling_price || 0 : l.unit_price || 0)
  const costFor = l => l.kind === 'inventory' ? itemFor(l)?.cost_per_unit : l.unit_cost === '' ? null : l.unit_cost
  const subtotal = lines.reduce((s, l) => s + Math.round(priceFor(l) * Number(l.quantity || 0) * 100) / 100, 0)
  const vat = Math.round(subtotal * (vatRate || 0)) / 100
  const total = subtotal + vat
  const knownCosts = lines.every(l => costFor(l) != null)
  const cost = lines.reduce((s, l) => s + Number(costFor(l) || 0) * Number(l.quantity || 0), 0)
  const submit = async e => {
    e.preventDefault(); setBusy(true); setError('')
    try {
      const body = { request_id: requestId.current, customer_name: customer, note, payment_method: method,
        payment_reference: reference, ...(method === 'CASH' && tendered !== '' ? { amount_tendered: tendered } : {}),
        items: lines.map(l => l.kind === 'inventory' ? {
          inventory_item: Number(l.inventory_item), quantity: Number(l.quantity), location: l.location,
          expected_unit_price: itemFor(l)?.selling_price,
        } : { name: l.name, quantity: Number(l.quantity), unit_price: l.unit_price, ...(l.unit_cost !== '' ? { unit_cost: l.unit_cost } : {}) }),
      }
      onSaved(await api('sales/record/', { method: 'POST', body }))
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  return <Modal title="Record a sale" onClose={busy ? () => {} : onClose} footer={<>
    <button className="btn-ghost" disabled={busy} onClick={onClose}>Cancel</button>
    <button form="direct-sale" className="btn-primary" disabled={busy || loading || vatRate == null}>{busy && <Spinner />}Record paid sale</button>
  </>}>
    <form id="direct-sale" onSubmit={submit} className="space-y-5">
      <p className="text-sm text-muted">Record drinks or other items sold outside the menu. Inventory items deduct from the selected location. Custom items do not change stock.</p>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading ? <p className="text-sm"><Spinner /> Loading stock and VAT…</p> : lines.map((l, index) => {
        const item = itemFor(l)
        return <fieldset key={l.key} className="space-y-3 rounded-xl border border-line bg-paper/50 p-4" disabled={busy}>
          <legend className="px-2 text-sm font-semibold">Item {index + 1}</legend>
          <div className="flex items-center gap-2"><select aria-label={`Item ${index + 1} type`} className="input" value={l.kind} onChange={e => setLine(l.key, { kind: e.target.value })}><option value="inventory">From inventory</option><option value="custom">Custom / non-menu item</option></select>{lines.length > 1 && <button type="button" className="btn-ghost btn-sm" onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))}>Remove</button>}</div>
          {l.kind === 'inventory' ? <>
            <Field label="Stock item" id={`stock-${l.key}`}><select id={`stock-${l.key}`} className="input" required value={l.inventory_item} onChange={e => { const i = stock.find(x => String(x.id) === e.target.value); setLine(l.key, { inventory_item: e.target.value, location: i?.item_type === 'DRINK' ? 'BAR' : 'STORE' }) }}><option value="">Choose an item</option>{stock.map(i => <option key={i.id} value={i.id} disabled={Number(i.selling_price) <= 0}>{i.name} · {i.selling_price == null || Number(i.selling_price) <= 0 ? 'set selling price in Inventory' : `${naira(i.selling_price)} / ${i.unit}`}</option>)}</select></Field>
            <Field label="Sell from" id={`location-${l.key}`}><select id={`location-${l.key}`} className="input" value={l.location} onChange={e => setLine(l.key, { location: e.target.value })}><option value="BAR">Bar</option><option value="STORE">Store</option></select></Field>
            {item && <p className="text-xs text-muted">Available: {l.location === 'BAR' ? item.bar_quantity : item.quantity} {item.unit}. Purchase cost {naira(item.cost_per_unit)} / {item.unit}.</p>}
          </> : <>
            <Field label="Item name" id={`name-${l.key}`}><input id={`name-${l.key}`} className="input" required maxLength={120} value={l.name} onChange={e => setLine(l.key, { name: e.target.value })} placeholder="e.g. Special platter" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Selling price / unit" id={`price-${l.key}`}><input id={`price-${l.key}`} className="input" type="number" min="0.01" step="0.01" required value={l.unit_price} onChange={e => setLine(l.key, { unit_price: e.target.value })} /></Field>
              <Field label="Purchase cost / unit" id={`cost-${l.key}`} hint="Optional; blank = unknown"><input id={`cost-${l.key}`} className="input" type="number" min="0" step="0.01" value={l.unit_cost} onChange={e => setLine(l.key, { unit_cost: e.target.value })} /></Field>
            </div>
          </>}
          <div className="flex items-end gap-4"><Field label="Quantity (whole units)" id={`qty-${l.key}`}><input id={`qty-${l.key}`} className="input" type="number" min="1" max="10000" step="1" required value={l.quantity} onChange={e => setLine(l.key, { quantity: e.target.value })} /></Field><b className="pb-3 whitespace-nowrap">{naira(priceFor(l) * Number(l.quantity || 0))}</b></div>
        </fieldset>
      })}
      <button type="button" className="btn-ghost btn-sm" disabled={busy || lines.length >= 40} onClick={() => setLines(ls => [...ls, newLine()])}>+ Add item</button>
      <div className="rounded-xl bg-ink p-4 text-paper text-sm space-y-2"><p className="flex justify-between"><span>Subtotal</span><b>{naira(subtotal)}</b></p><p className="flex justify-between"><span>VAT {vatRate ?? '—'}%</span><b>{naira(vat)}</b></p><p className="flex justify-between border-t border-paper/20 pt-2 text-lg"><span>Total</span><b>{naira(total)}</b></p><p className="pt-2 text-xs text-paper/70">Estimated gross profit: {knownCosts ? naira(subtotal - cost) : 'not available — some costs are unknown'}. Prices are before VAT; profit excludes VAT and overheads.</p></div>
      <Field label="Customer (optional)" id="direct-customer"><input id="direct-customer" className="input" maxLength={100} value={customer} onChange={e => setCustomer(e.target.value)} /></Field>
      <Field label="Payment method" id="direct-method"><select id="direct-method" className="input" value={method} onChange={e => setMethod(e.target.value)}><option value="CASH">Cash</option><option value="POS">Card (POS)</option><option value="TRANSFER">Bank transfer</option></select></Field>
      {method === 'CASH' && <Field label="Cash received" id="direct-cash" hint={`Leave blank for exact payment (${naira(total)}). Change: ${naira(Math.max(0, Number(tendered || total) - total))}`}><input id="direct-cash" className="input" type="number" min={total} step="0.01" value={tendered} onChange={e => setTendered(e.target.value)} /></Field>}
      {method !== 'CASH' && <Field label={`Payment reference${method === 'TRANSFER' ? ' (required)' : ' (optional)'}`} id="direct-ref"><input id="direct-ref" className="input" required={method === 'TRANSFER'} maxLength={100} value={reference} onChange={e => setReference(e.target.value)} /></Field>}
      <Field label="Notes (optional)" id="direct-note"><input id="direct-note" className="input" maxLength={300} value={note} onChange={e => setNote(e.target.value)} /></Field>
      <p className="text-xs text-muted">Save only after receiving payment. This creates a completed sale and an 80 mm printable receipt.</p>
    </form>
  </Modal>
}
