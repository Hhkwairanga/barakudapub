import React, { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { useCart } from '../lib/cart'
import { naira } from '../lib/pricing'
import { Field, Modal, Spinner, toast } from './ui'

export default function CheckoutModal({ onClose }) {
  const cart = useCart()
  const nav = useNavigate()
  const [form, setForm] = useState(() => {
    let name = ''
    try { name = localStorage.getItem('barakuda-name') || '' } catch {}
    return { customer_name: name, customer_phone: '', order_type: 'DINE_IN', table_number: '', note: '' }
  })
  const [quote, setQuote] = useState(null)
  const [declared, setDeclared] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const requestId = useRef(crypto.randomUUID())
  const set = key => e => setForm(f => ({ ...f, [key]: e.target.value }))
  const body = () => ({ ...form, items: cart.lines.map(l => ({ menu_item: l.id, quantity: l.quantity })) })
  const submit = async e => {
    e.preventDefault()
    if (lock.current) return
    lock.current = true; setBusy(true); setError('')
    try {
      if (!quote) {
        setQuote(await api('checkout/quote/', { method: 'POST', auth: false, body: body() }))
      } else {
        if (!declared) throw new Error('Confirm that you have paid before submitting.')
        const order = await api('order/', { method: 'POST', auth: false, body: {
          ...body(), request_id: requestId.current, payment_declared: declared,
          expected_total: quote.total,
        } })
        try {
          localStorage.setItem('barakuda-name', form.customer_name)
          const mine = JSON.parse(localStorage.getItem('barakuda-orders') || '[]')
          localStorage.setItem('barakuda-orders', JSON.stringify([order.code, ...(Array.isArray(mine) ? mine.filter(c => c !== order.code) : [])].slice(0, 10)))
        } catch {}
        cart.clear()
        nav(`/order/${order.code}`, { state: { justPlaced: true } })
      }
    } catch (err) { setError(err.message) }
    finally { lock.current = false; setBusy(false) }
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(quote.payment_account.account_number); toast('Account number copied') }
    catch { toast('Please copy the account number shown above.', 'error') }
  }
  return <Modal title={quote ? 'Pay before sending your order' : 'Your order details'} onClose={busy ? () => {} : onClose} footer={<>
    <button type="button" className="btn-ghost" disabled={busy} onClick={() => quote ? (setQuote(null), setDeclared(false), setError('')) : onClose()}>{quote ? 'Edit details' : 'Back'}</button>
    <button type="submit" form="checkout" className="btn-ember" disabled={busy || Boolean(quote && !declared)}>{busy && <Spinner />}{quote ? 'Send for payment confirmation' : 'Continue to payment'}</button>
  </>}>
    <form id="checkout" onSubmit={submit} className="space-y-4">
      <div className="flex items-center gap-3 text-xs font-semibold" aria-label="Checkout progress"><span className={!quote ? 'text-ember' : 'text-muted'}>01 · Your details</span><span className="h-px flex-1 bg-line" /><span className={quote ? 'text-ember' : 'text-muted'}>02 · Transfer & submit</span></div>
      {error && <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}{quote && <p className="mt-2">Already transferred? Do not pay again. Contact staff on 0803 442 4069 with your transfer reference.</p>}</div>}
      {!quote ? <>
        <p className="text-sm text-muted">Next, we’ll show the bank details and your total including VAT. The kitchen confirms payment before preparing your food.</p>
        <div className="grid grid-cols-2 gap-2 rounded-full bg-paper p-1" role="radiogroup" aria-label="Order type">
          {[['DINE_IN', 'Dine in'], ['TAKEAWAY', 'Takeaway']].map(([v, l]) => <button key={v} type="button" disabled={busy} role="radio" aria-checked={form.order_type === v} onClick={() => setForm(f => ({ ...f, order_type: v }))} className={`rounded-full py-2 text-sm font-semibold ${form.order_type === v ? 'bg-white shadow' : 'text-muted'}`}>{l}</button>)}
        </div>
        <Field label="Your name" id="co-name"><input id="co-name" className="input" value={form.customer_name} onChange={set('customer_name')} required maxLength={100} autoComplete="name" disabled={busy} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone (optional)" id="co-phone"><input id="co-phone" className="input" type="tel" value={form.customer_phone} onChange={set('customer_phone')} maxLength={20} autoComplete="tel" disabled={busy} /></Field>
          {form.order_type === 'DINE_IN' && <Field label="Table number" id="co-table"><input id="co-table" className="input" value={form.table_number} onChange={set('table_number')} required maxLength={20} disabled={busy} /></Field>}
        </div>
        <Field label="Note for the kitchen (optional)" id="co-note"><textarea id="co-note" className="input" rows={2} value={form.note} onChange={set('note')} maxLength={300} placeholder="Allergies, spice level…" disabled={busy} /></Field>
      </> : <>
        <section className="overflow-hidden rounded-2xl bg-ink text-paper" aria-label="Bank transfer details">
          <div className="border-b border-paper/15 px-5 py-4"><p className="text-xs uppercase tracking-widest text-paper/70">Transfer to {quote.payment_account.bank}</p><div className="mt-2 flex flex-wrap items-center justify-between gap-2"><p className="font-mono text-3xl font-bold tracking-wider">{quote.payment_account.account_number}</p><button type="button" onClick={copy} className="rounded-full border border-paper/30 px-3 py-1.5 text-xs font-semibold hover:bg-white/10">Copy number</button></div><p className="mt-2 text-sm">{quote.payment_account.account_name}</p></div>
          <div className="flex items-center justify-between gap-4 px-5 py-4"><div><p className="text-xs text-paper/70">Amount to transfer</p><p className="mt-1 font-serif text-3xl font-semibold">{naira(quote.total)}</p></div><p className="text-right text-xs leading-relaxed text-paper/70">Includes {Number(quote.vat_rate)}% VAT<br />{naira(quote.vat_amount)}</p></div>
        </section>
        <p className="text-sm text-muted">Transfer from your banking app and check that the account name matches <b className="text-ink">{quote.payment_account.account_name}</b>. Then return here to submit.</p>
        <details className="rounded-xl border border-line p-3 text-sm"><summary className="cursor-pointer font-semibold">Review your order · {quote.items.reduce((n, l) => n + l.quantity, 0)} item(s)</summary><ul className="mt-2 space-y-1">{quote.items.map((line, i) => <li key={i} className="flex justify-between gap-3"><span>{line.quantity} × {line.name}</span><span>{naira(line.line_total)}</span></li>)}</ul><p className="mt-2 flex justify-between border-t border-line pt-2"><span>Subtotal</span><span>{naira(quote.subtotal)}</span></p></details>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-paper p-3 text-sm"><input className="mt-1 accent-ember" type="checkbox" checked={declared} onChange={e => setDeclared(e.target.checked)} required disabled={busy} /><span>I have transferred <b>{naira(quote.total)}</b> to this account.</span></label>
        <p className="text-xs leading-relaxed text-muted">Your order will wait for kitchen staff to verify receipt of payment. Preparation starts only after confirmation. If you have already paid, do not transfer again.</p>
      </>}
    </form>
  </Modal>
}
