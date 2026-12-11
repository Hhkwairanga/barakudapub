import React, { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import { naira } from '../lib/pricing'
import { PublicFooter, PublicHeader } from '../components/PublicLayout'
import { ErrorBox, Icon, Loading, StatusChip } from '../components/ui'

const STEPS = [
  ['PLACED', 'Order received'],
  ['PREPARING', 'In the kitchen'],
  ['READY', 'Ready'],
  ['COMPLETED', 'Served'],
]

function Finder() {
  const nav = useNavigate()
  const [code, setCode] = useState('')
  const recent = (() => { try { return JSON.parse(localStorage.getItem('barakuda-orders') || '[]') } catch { return [] } })()
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <p className="eyebrow">Track your order</p>
      <h1 className="mt-2 font-serif text-4xl font-semibold">Where's my food?</h1>
      <form className="mt-6 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim()) nav(`/order/${code.trim().toUpperCase()}`) }}>
        <label className="sr-only" htmlFor="code">Order code</label>
        <input id="code" className="input rounded-full" placeholder="BK-XXXXXX" value={code} onChange={e => setCode(e.target.value)} />
        <button className="btn-primary">Track</button>
      </form>
      {recent.length > 0 && (
        <div className="mt-8">
          <p className="label">Your recent orders</p>
          <div className="flex flex-wrap gap-2">{recent.map(c => <Link key={c} to={`/order/${c}`} className="btn-ghost btn-sm">{c}</Link>)}</div>
        </div>
      )}
    </div>
  )
}

export default function TrackOrder() {
  const { code } = useParams()
  const { state } = useLocation()
  const [order, setOrder] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    if (!code) return
    api(`order/${code}/`, { auth: false }).then(o => { setOrder(o); setError('') }).catch(e => setError(e.message))
  }, [code])
  useEffect(() => {
    load()
    const t = setInterval(load, 8000)
    return () => clearInterval(t)
  }, [load])

  const stepIndex = order ? STEPS.findIndex(([s]) => s === order.status) : -1
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader right={<Link to="/" className="btn-ghost btn-sm">Back to menu</Link>} />
      <main className="flex-1">
        {!code ? <Finder /> : error && !order ? <div className="py-10"><ErrorBox message={error} onRetry={load} /></div> : !order ? <Loading /> : (
          <div className="mx-auto max-w-2xl px-4 py-12">
            {state?.justPlaced && (
              <div className="animate-fade-up mb-6 flex items-start gap-3 rounded-2xl bg-emerald-50 p-4 text-emerald-800 ring-1 ring-emerald-600/15">
                <Icon name="check" className="mt-0.5 size-5 shrink-0" />
                <div>
                  <p className="font-semibold">Thank you, {order.customer_name}! Your order has been received.</p>
                  <p className="text-sm">Keep this page open. Kitchen staff will verify your payment before preparation starts. If you have already transferred, do not pay again.</p>
                </div>
              </div>
            )}
            <div className="card p-6 sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="eyebrow">Order code</p>
                  <p className="mt-1 font-mono text-3xl font-bold tracking-wider">{order.code}</p>
                  <p className="mt-1 text-sm text-muted">{order.order_type === 'DINE_IN' ? `Dine in - table ${order.table_number}` : 'Takeaway'} - {new Date(order.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <StatusChip status={order.status} label={order.status_display} />
                  {order.status !== 'CANCELLED' && (order.payment_status === 'PAID'
                    ? <StatusChip status="PAID" label="Payment confirmed" />
                    : <StatusChip status="PENDING" label="Awaiting kitchen payment confirmation" />)}
                </div>
              </div>

              {order.payment_status === 'PENDING' && order.status !== 'CANCELLED' && <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><p className="font-semibold">Waiting for payment verification</p><p className="mt-1">Your food is not being prepared yet. Kitchen staff will confirm receipt of payment, then start your order. Need help? Call 0803 442 4069 and quote your order code.</p></div>}
              {order.status === 'CANCELLED' ? (
                <p className="mt-6 rounded-xl bg-red-50 p-4 text-sm text-red-700">This order was cancelled. Please speak to a member of staff if this is unexpected.</p>
              ) : (
                <ol className="mt-8 grid grid-cols-4 gap-2" aria-label="Order progress">
                  {STEPS.map(([s, label], i) => (
                    <li key={s} className="flex flex-col items-center text-center" aria-current={i === stepIndex ? 'step' : undefined}>
                      <span className={`grid size-9 place-items-center rounded-full text-sm font-bold transition ${i <= stepIndex ? 'bg-ember text-white' : 'bg-paper-2 text-muted'} ${i === stepIndex ? 'ring-4 ring-ember/20' : ''}`}>
                        {i < stepIndex ? <Icon name="check" className="size-4" /> : i + 1}
                      </span>
                      <span className={`mt-2 text-xs font-medium ${i <= stepIndex ? '' : 'text-muted'}`}>{label}</span>
                    </li>
                  ))}
                </ol>
              )}

              <ul className="mt-8 divide-y divide-line border-y border-line">
                {order.items.map(i => (
                  <li key={i.id} className="flex justify-between gap-3 py-3 text-sm">
                    <span><span className="font-semibold">{i.quantity}x</span> {i.name}</span>
                    <span>{naira(i.line_total)}</span>
                  </li>
                ))}
              </ul>
              <dl className="mt-4 space-y-1 text-sm">
                {Number(order.discount_total) > 0 && <div className="flex justify-between text-emerald-700"><dt>Discounts</dt><dd>-{naira(order.discount_total)}</dd></div>}
                <div className="flex justify-between text-muted"><dt>Subtotal</dt><dd>{naira(order.subtotal)}</dd></div>
                <div className="flex justify-between text-muted"><dt>VAT ({Number(order.vat_rate)}%)</dt><dd>{naira(order.vat_amount)}</dd></div>
                <div className="flex justify-between pt-1 font-serif text-xl font-semibold"><dt>Total</dt><dd>{naira(order.total)}</dd></div>
              </dl>
              <p className="mt-6 flex items-center gap-1.5 text-xs text-muted"><Icon name="refresh" className="size-3.5" />Updates automatically</p>
            </div>
          </div>
        )}
      </main>
      <PublicFooter />
    </div>
  )
}
