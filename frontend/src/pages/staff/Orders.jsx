import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, results } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { naira } from '../../lib/pricing'
import { Empty, ErrorBox, Field, Icon, Loading, Modal, PageHeader, Spinner, StatusChip, toast } from '../../components/ui'

import OrderReceipt, { canPrintReceipt } from '../../components/OrderReceipt'

const NEXT = { PLACED: ['PREPARING', 'Start preparing'], PREPARING: ['READY', 'Mark ready'], READY: ['COMPLETED', 'Complete'] }
const FILTERS = [
  ['active', 'Active'], ['unpaid', 'Payment verification'], ['PLACED', 'New'], ['PREPARING', 'Preparing'], ['READY', 'Ready'], ['done', 'Completed'], ['CANCELLED', 'Cancelled'],
]

function timeAgo(iso) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function PaymentModal({ order, onClose, onDone }) {
  const total = Number(order.sale.total)
  const [method, setMethod] = useState(order.payment_claimed_at ? 'TRANSFER' : 'CASH')
  const [tendered, setTendered] = useState(String(total))
  const [reference, setReference] = useState('')
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const change = Math.max(0, Number(tendered || 0) - total)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setErrors({})
    try {
      const body = { payment_method: method, payment_reference: reference }
      if (method === 'CASH') body.amount_tendered = tendered || total
      const updated = await api(`orders/${order.id}/confirm-payment/`, { method: 'POST', body })
      toast(`Payment confirmed for ${order.code}`)
      onDone(updated)
    } catch (err) {
      setErrors(Object.keys(err.fields).length ? err.fields : { detail: err.message })
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={`Confirm payment - ${order.code}`} onClose={onClose} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button form="pay" className="btn-ember" disabled={busy}>{busy && <Spinner />}Confirm {naira(total)}</button>
    </>}>
      <form id="pay" onSubmit={submit} className="space-y-4">
        {errors.detail && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{errors.detail}</p>}
        <div className="rounded-2xl bg-paper p-4 text-sm">
          {order.items.map(i => <div key={i.id} className="flex justify-between py-0.5"><span>{i.quantity}x {i.name}</span><span>{naira(i.line_total)}</span></div>)}
          <div className="mt-2 flex justify-between border-t border-line pt-2 text-muted"><span>VAT</span><span>{naira(order.sale.vat_amount)}</span></div>
          <div className="flex justify-between text-base font-semibold"><span>Total due</span><span>{naira(total)}</span></div>
        </div>
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Check that funds have actually arrived before confirming. A customer reference or screenshot alone is not confirmation.{order.payment_claimed_at && <span className="mt-1 block">Transfer destination: FCMB · 2007922883 · BARAKUDA Pub.</span>}</p>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Payment method">
          {[['CASH', 'Cash'], ['POS', 'Card (POS)'], ['TRANSFER', 'Transfer']].map(([v, l]) => (
            <button type="button" key={v} role="radio" aria-checked={method === v} onClick={() => setMethod(v)}
              className={`rounded-xl border px-3 py-3 text-sm font-semibold transition ${method === v ? 'border-ink bg-ink text-paper' : 'border-line bg-white hover:border-ink/40'}`}>{l}</button>
          ))}
        </div>
        {method === 'CASH' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount received" id="tendered" error={errors.amount_tendered}>
              <input id="tendered" className="input" inputMode="decimal" value={tendered} onChange={e => setTendered(e.target.value.replace(/[^0-9.]/g, ''))} />
            </Field>
            <div><p className="label">Change</p><p className="py-2 font-serif text-2xl font-semibold">{naira(change)}</p></div>
          </div>
        )}
        {method !== 'CASH' && (
          <Field label={method === 'TRANSFER' ? 'Transfer reference (optional)' : 'POS reference (optional)'} id="ref" error={errors.payment_reference}>
            <input id="ref" className="input" value={reference} onChange={e => setReference(e.target.value)} maxLength={100} />
          </Field>
        )}
      </form>
    </Modal>
  )
}

function OrderCard({ order, canPay, canCancel, onPay, onStatus, onCancel, onReceipt, busy }) {
  const next = NEXT[order.status]
  const paid = order.sale?.payment_status === 'PAID'
  const blockedComplete = Boolean(next) && !paid
  return (
    <article className="card flex flex-col p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-mono text-base font-bold tracking-wide">{order.code}</p>
          <p className="text-xs text-muted">{order.customer_name} - {order.order_type === 'DINE_IN' ? `Table ${order.table_number}` : 'Takeaway'} - {timeAgo(order.created_at)}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <StatusChip status={order.status} label={order.status_display} />
          <StatusChip status={order.sale?.payment_status} label={order.sale?.payment_status_display} />
        </div>
      </div>
      <ul className="my-3 space-y-1 text-sm">
        {order.items.map(i => <li key={i.id} className="flex justify-between gap-2"><span><b>{i.quantity}x</b> {i.name}</span><span className="text-muted">{naira(i.line_total)}</span></li>)}
      </ul>
      {!paid && order.status !== 'CANCELLED' && <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><b>Preparation on hold · payment not confirmed</b><p className="mt-1">{order.payment_claimed_at ? 'Customer reports a transfer. Kitchen must verify receipt of funds.' : 'Kitchen staff must confirm payment before preparation.'}</p></div>}
      {order.note && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Note: {order.note}</p>}
      <div className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-3">
        <p className="font-serif text-lg font-semibold">{naira(order.sale?.total)}</p>
        <div className="flex flex-wrap justify-end gap-1.5">
          {canPrintReceipt(order) && <button className="btn-ghost btn-sm" onClick={() => onReceipt(order)}><Icon name="receipt" className="size-4" />Print receipt</button>}
          {canPay && order.sale?.payment_status === 'PENDING' && order.status !== 'CANCELLED' && (
            <button className="btn-ember btn-sm" onClick={() => onPay(order)}><Icon name="cash" className="size-4" />Confirm payment</button>
          )}
          {next && <button className="btn-primary btn-sm" disabled={busy || blockedComplete} title={blockedComplete ? 'Confirm payment first' : undefined} onClick={() => onStatus(order, next[0])}>{next[1]}</button>}
          {canCancel && order.sale?.payment_status === 'PENDING' && order.status !== 'CANCELLED' && (
            <button className="btn-ghost btn-sm text-red-700" onClick={() => onCancel(order)} aria-label={`Cancel ${order.code}`}>Cancel</button>
          )}
        </div>
      </div>
      {paid && order.sale.confirmed_by_name && <p className="mt-2 text-[11px] text-muted">Paid by {order.sale.payment_method_display} - confirmed by {order.sale.confirmed_by_name}</p>}
    </article>
  )
}

export default function Orders() {
  const { isCashier, role } = useAuth()
  const [params, setParams] = useSearchParams()
  const filter = params.get('status') || 'active'
  const [orders, setOrders] = useState(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [paying, setPaying] = useState(null)
  const [receipt, setReceipt] = useState(null)
  const [busyId, setBusyId] = useState(null)

  const apiParams = useMemo(() => {
    const p = { page_size: 100, search: query }
    if (filter === 'active') p.active = 'true'
    else if (filter === 'unpaid') { p.payment_status = 'PENDING'; p.active = 'true' }
    else if (filter === 'done') p.status = 'COMPLETED'
    else p.status = filter
    return p
  }, [filter, query])

  const load = useCallback(() => {
    api('orders/', { params: apiParams }).then(d => { setOrders(results(d)); setError('') }).catch(e => setError(e.message))
  }, [apiParams])
  useEffect(() => {
    load()
    const t = setInterval(load, 10000)
    return () => clearInterval(t)
  }, [load])

  const replace = (o) => setOrders(list => list.map(x => x.id === o.id ? o : x))
  const setStatus = async (order, status) => {
    setBusyId(order.id)
    try { replace(await api(`orders/${order.id}/set-status/`, { method: 'POST', body: { status } })); toast(`${order.code} updated`) }
    catch (e) { toast(e.message, 'error') }
    finally { setBusyId(null) }
  }
  const cancel = async (order) => {
    const reason = window.prompt(`Cancel ${order.code}? Stock will be returned. Reason (optional):`)
    if (reason === null) return
    try { replace(await api(`orders/${order.id}/cancel/`, { method: 'POST', body: { reason } })); toast(`${order.code} cancelled`) }
    catch (e) { toast(e.message, 'error') }
  }

  return (
    <div>
      <PageHeader title="Orders" subtitle="Only kitchen staff can confirm menu-order payments. Verify receipt of funds before starting preparation."
        actions={<button className="btn-ghost btn-sm" onClick={load}><Icon name="refresh" className="size-4" />Refresh</button>} />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="flex gap-1.5 overflow-x-auto" role="toolbar" aria-label="Filter orders">
          {FILTERS.map(([k, l]) => (
            <button key={k} onClick={() => setParams(k === 'active' ? {} : { status: k })} aria-pressed={filter === k}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold ${filter === k ? 'bg-ink text-paper' : 'bg-white ring-1 ring-line hover:ring-ink/30'}`}>{l}</button>
          ))}
        </div>
        <label className="relative ml-auto w-full sm:w-64">
          <span className="sr-only">Search orders</span>
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input type="search" className="input rounded-full py-2 pl-9" placeholder="Code, name, table..." value={query} onChange={e => setQuery(e.target.value)} />
        </label>
      </div>
      {error && !orders ? <ErrorBox message={error} onRetry={load} /> : !orders ? <Loading /> : orders.length === 0 ? (
        <div className="card"><Empty icon="receipt" title="No orders here">Orders placed from the menu will show up here.</Empty></div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {orders.map(o => <OrderCard key={o.id} order={o} canPay={role === 'KITCHEN'} canCancel={isCashier} busy={busyId === o.id} onPay={setPaying} onStatus={setStatus} onCancel={cancel} onReceipt={setReceipt} />)}
        </div>
      )}
      {receipt && <OrderReceipt order={receipt} onClose={() => setReceipt(null)} />}
      {paying && <PaymentModal order={paying} onClose={() => setPaying(null)} onDone={(o) => { replace(o); setPaying(null) }} />}
    </div>
  )
}
