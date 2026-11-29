import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { useCart } from '../lib/cart'
import { cartTotals, discountLabel, naira } from '../lib/pricing'
import { PublicFooter, PublicHeader } from '../components/PublicLayout'
import { Chip, Empty, ErrorBox, Field, Icon, Modal, Spinner, toast } from '../components/ui'

function DishCard({ item, onAdd, qty, onQty }) {
  const disabled = !item.orderable
  return (
    <article className="group card flex flex-col overflow-hidden transition hover:-translate-y-0.5 hover:shadow-lg">
      <div className="relative aspect-[4/3] overflow-hidden bg-paper-2">
        {item.thumbnail
          ? <img src={item.thumbnail} alt="" loading="lazy" className={`size-full object-cover transition duration-500 group-hover:scale-105 ${disabled ? 'grayscale' : ''}`} />
          : <div className="grid size-full place-items-center font-serif text-4xl text-muted/40">{item.name.charAt(0)}</div>}
        <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
          {item.discount_active && <Chip tone="ember">{item.discount_label || discountLabel(item)}</Chip>}
          {item.is_featured && <Chip tone="gray" className="!bg-white/90">Chef's pick</Chip>}
        </div>
        {disabled && <div className="absolute inset-0 grid place-items-center bg-ink/40"><Chip tone="gray" className="!bg-white">Sold out</Chip></div>}
      </div>
      <div className="flex flex-1 flex-col p-4">
        <h3 className="font-semibold leading-snug">{item.name}</h3>
        {item.description && <p className="mt-1 line-clamp-2 text-xs text-muted">{item.description}</p>}
        <div className="mt-auto flex items-end justify-between gap-2 pt-3">
          <div>
            <p className="font-serif text-lg font-semibold">{naira(item.effective_price)}</p>
            {item.discount_active && <p className="text-xs text-muted line-through">{naira(item.price)}</p>}
          </div>
          {qty > 0 ? (
            <div className="flex items-center gap-1 rounded-full border border-line bg-paper p-0.5">
              <button className="grid size-8 place-items-center rounded-full hover:bg-white" onClick={() => onQty(qty - 1)} aria-label={`Remove one ${item.name}`}><Icon name="minus" className="size-4" /></button>
              <span className="w-6 text-center text-sm font-semibold" aria-live="polite">{qty}</span>
              <button className="grid size-8 place-items-center rounded-full hover:bg-white" onClick={() => onQty(qty + 1)} aria-label={`Add one more ${item.name}`}><Icon name="plus" className="size-4" /></button>
            </div>
          ) : (
            <button className="btn-primary btn-sm" disabled={disabled} onClick={onAdd} aria-label={`Add ${item.name} to order`}>
              <Icon name="plus" className="size-4" />Add
            </button>
          )}
        </div>
      </div>
    </article>
  )
}

function CartDrawer({ open, onClose, vatRate, onCheckout }) {
  const cart = useCart()
  const t = cartTotals(cart.lines, vatRate)
  useEffect(() => {
    if (!open) return undefined
    const k = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-ink/40 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="animate-slide-in flex h-full w-full max-w-md flex-col bg-paper shadow-2xl" role="dialog" aria-modal="true" aria-label="Your order">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <p className="eyebrow">Your order</p>
            <h2 className="font-serif text-2xl font-semibold">{t.count} item{t.count === 1 ? '' : 's'}</h2>
          </div>
          <button className="rounded-full p-2 hover:bg-white" onClick={onClose} aria-label="Close cart"><Icon name="x" /></button>
        </div>
        {cart.lines.length === 0 ? (
          <Empty icon="bag" title="Your order is empty">Add a few dishes from the menu to get started.</Empty>
        ) : (
          <>
            <ul className="flex-1 divide-y divide-line overflow-y-auto px-5">
              {cart.lines.map(l => (
                <li key={l.id} className="flex items-center gap-3 py-4">
                  {l.thumbnail ? <img src={l.thumbnail} alt="" className="size-14 rounded-xl object-cover" /> : <div className="size-14 rounded-xl bg-paper-2" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{l.name}</p>
                    <p className="text-xs text-muted">{naira(l.effective_price)} each</p>
                  </div>
                  <div className="flex items-center gap-1 rounded-full border border-line bg-white p-0.5">
                    <button className="grid size-7 place-items-center rounded-full hover:bg-paper" onClick={() => cart.setQty(l.id, l.quantity - 1)} aria-label={`Decrease ${l.name}`}><Icon name="minus" className="size-3.5" /></button>
                    <span className="w-5 text-center text-sm font-semibold">{l.quantity}</span>
                    <button className="grid size-7 place-items-center rounded-full hover:bg-paper" onClick={() => cart.setQty(l.id, l.quantity + 1)} aria-label={`Increase ${l.name}`}><Icon name="plus" className="size-3.5" /></button>
                  </div>
                </li>
              ))}
            </ul>
            <div className="space-y-1.5 border-t border-line bg-white px-5 py-4 text-sm">
              {t.discount > 0 && <div className="flex justify-between text-emerald-700"><span>Discounts</span><span>-{naira(t.discount)}</span></div>}
              <div className="flex justify-between text-muted"><span>Subtotal</span><span>{naira(t.subtotal)}</span></div>
              <div className="flex justify-between text-muted"><span>VAT ({Number(vatRate)}%)</span><span>{naira(t.vat)}</span></div>
              <div className="flex justify-between pt-1 font-serif text-xl font-semibold"><span>Total</span><span>{naira(t.total)}</span></div>
              <button className="btn-ember mt-3 w-full py-3" onClick={onCheckout}>Checkout</button>
              <button className="w-full py-2 text-xs text-muted hover:text-ink" onClick={() => cart.clear()}>Clear order</button>
            </div>
          </>
        )}
      </aside>
    </div>
  )
}

function CheckoutModal({ onClose, vatRate }) {
  const cart = useCart()
  const nav = useNavigate()
  const t = cartTotals(cart.lines, vatRate)
  const [form, setForm] = useState(() => ({
    customer_name: localStorage.getItem('barakuda-name') || '', customer_phone: '', order_type: 'DINE_IN', table_number: '', note: '',
  }))
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    setErrors({})
    setBusy(true)
    try {
      const order = await api('order/', {
        method: 'POST', auth: false,
        body: { ...form, items: cart.lines.map(l => ({ menu_item: l.id, quantity: l.quantity })) },
      })
      try { localStorage.setItem('barakuda-name', form.customer_name) } catch {}
      const mine = JSON.parse(localStorage.getItem('barakuda-orders') || '[]')
      localStorage.setItem('barakuda-orders', JSON.stringify([order.code, ...mine.filter(c => c !== order.code)].slice(0, 10)))
      cart.clear()
      nav(`/order/${order.code}`, { state: { justPlaced: true } })
    } catch (err) {
      const f = err.fields || {}
      setErrors(Object.keys(f).length ? f : { detail: err.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Complete your order" onClose={onClose} footer={<>
      <button type="button" className="btn-ghost" onClick={onClose}>Back</button>
      <button type="submit" form="checkout" className="btn-ember" disabled={busy}>{busy && <Spinner />}Place order - {naira(t.total)}</button>
    </>}>
      <form id="checkout" onSubmit={submit} className="space-y-4" noValidate>
        {(errors.detail || errors.items) && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{errors.detail || errors.items}</p>}
        <div className="grid grid-cols-2 gap-2 rounded-full bg-paper p-1" role="radiogroup" aria-label="Order type">
          {[['DINE_IN', 'Dine in'], ['TAKEAWAY', 'Takeaway']].map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={form.order_type === v} onClick={() => setForm(f => ({ ...f, order_type: v }))}
              className={`rounded-full py-2 text-sm font-semibold transition ${form.order_type === v ? 'bg-white shadow' : 'text-muted'}`}>{l}</button>
          ))}
        </div>
        <Field label="Your name" id="co-name" error={errors.customer_name}>
          <input id="co-name" className="input" value={form.customer_name} onChange={set('customer_name')} autoComplete="name" required />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone (optional)" id="co-phone" error={errors.customer_phone}>
            <input id="co-phone" className="input" type="tel" value={form.customer_phone} onChange={set('customer_phone')} autoComplete="tel" placeholder="0803..." />
          </Field>
          {form.order_type === 'DINE_IN' && (
            <Field label="Table number" id="co-table" error={errors.table_number}>
              <input id="co-table" className="input" value={form.table_number} onChange={set('table_number')} required placeholder="e.g. 12" />
            </Field>
          )}
        </div>
        <Field label="Note for the kitchen (optional)" id="co-note" error={errors.note}>
          <textarea id="co-note" className="input" rows={2} value={form.note} onChange={set('note')} placeholder="Allergies, spice level..." />
        </Field>
        <div className="rounded-2xl bg-paper p-4 text-sm">
          <div className="flex justify-between text-muted"><span>{t.count} item(s)</span><span>{naira(t.subtotal)}</span></div>
          <div className="flex justify-between text-muted"><span>VAT ({Number(vatRate)}%)</span><span>{naira(t.vat)}</span></div>
          <div className="mt-1 flex justify-between font-semibold"><span>Total</span><span>{naira(t.total)}</span></div>
          <p className="mt-2 text-xs text-muted">Pay the cashier by cash, card or transfer. Your order is confirmed once payment is received.</p>
        </div>
      </form>
    </Modal>
  )
}

export default function MenuPage() {
  const cart = useCart()
  const [menu, setMenu] = useState(null)
  const [error, setError] = useState('')
  const [active, setActive] = useState('all')
  const [query, setQuery] = useState('')
  const [cartOpen, setCartOpen] = useState(false)
  const [checkout, setCheckout] = useState(false)

  const load = useCallback(() => {
    setError('')
    api('menu/', { auth: false }).then(d => { setMenu(d); cart.sync(d.categories.flatMap(c => c.items)) }).catch(e => setError(e.message))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [load])

  const vatRate = menu?.vat_rate || '7.5'
  const totals = cartTotals(cart.lines, vatRate)
  const q = query.trim().toLowerCase()
  const sections = useMemo(() => (menu?.categories || [])
    .filter(c => active === 'all' || c.slug === active)
    .map(c => ({ ...c, items: c.items.filter(i => !q || i.name.toLowerCase().includes(q) || i.description?.toLowerCase().includes(q)) }))
    .filter(c => c.items.length), [menu, active, q])
  const deals = useMemo(() => (menu?.categories || []).flatMap(c => c.items).filter(i => i.discount_active && i.orderable).slice(0, 6), [menu])

  const addItem = (item) => { cart.add(item); toast(`${item.name} added`) }

  return (
    <div className="min-h-screen">
      <a href="#menu" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-full focus:bg-white focus:px-4 focus:py-2">Skip to menu</a>
      <PublicHeader right={
        <button className="btn-primary relative" onClick={() => setCartOpen(true)} aria-label={`Open order, ${totals.count} items`}>
          <Icon name="bag" className="size-4" /><span className="hidden sm:inline">Your order</span>
          {totals.count > 0 && <span className="grid size-5 place-items-center rounded-full bg-ember text-[11px]">{totals.count}</span>}
        </button>
      } />

      <section className="relative overflow-hidden">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 md:grid-cols-2 md:py-20">
          <div>
            <p className="eyebrow flex items-center gap-2"><span className="h-px w-8 bg-ember" />A little taste of the good life</p>
            <h1 className="mt-5 font-serif text-5xl font-semibold leading-[1.05] sm:text-6xl">Good food.<br />Great <em className="text-ember">company.</em></h1>
            <p className="mt-5 max-w-md text-muted">Homegrown favourites, comforting classics and a little something special. Order from your table or for takeaway and pay at the counter.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="#menu" className="btn-ember px-6 py-3">Order now</a>
              <a href="/track" className="btn-ghost px-6 py-3">Track an order</a>
            </div>
          </div>
          <div className="relative hidden md:block">
            <div className="absolute -inset-6 rounded-[2.5rem] bg-ember/10 blur-2xl" />
            <div className="relative grid grid-cols-2 gap-3">
              {(menu?.categories || []).flatMap(c => c.items).filter(i => i.thumbnail).slice(0, 4).map((i, n) => (
                <img key={i.id} src={i.thumbnail} alt="" className={`aspect-square w-full rounded-3xl object-cover shadow-xl ${n % 2 ? 'translate-y-6' : ''}`} />
              ))}
            </div>
          </div>
        </div>
      </section>

      {deals.length > 0 && (
        <section className="mx-auto max-w-6xl px-4 sm:px-6" aria-labelledby="deals-title">
          <div className="rounded-3xl bg-ink p-6 text-paper sm:p-8">
            <div className="mb-5 flex items-end justify-between gap-4">
              <div>
                <p className="eyebrow !text-[#e8a48d]">Today's deals</p>
                <h2 id="deals-title" className="font-serif text-3xl">On offer right now</h2>
              </div>
            </div>
            <div className="flex snap-x gap-4 overflow-x-auto pb-2">
              {deals.map(i => (
                <button key={i.id} onClick={() => addItem(i)} className="flex min-w-[240px] snap-start items-center gap-3 rounded-2xl bg-white/5 p-3 text-left ring-1 ring-white/10 transition hover:bg-white/10">
                  {i.thumbnail && <img src={i.thumbnail} alt="" className="size-16 rounded-xl object-cover" />}
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{i.name}</p>
                    <p className="text-sm"><span className="font-semibold text-[#e8a48d]">{naira(i.effective_price)}</span> <span className="text-paper/50 line-through">{naira(i.price)}</span></p>
                    <p className="text-xs text-paper/60">{i.discount_label || discountLabel(i)}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      <section id="menu" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-14 sm:px-6" aria-labelledby="menu-title">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Fresh picks. Familiar favourites.</p>
            <h2 id="menu-title" className="mt-2 font-serif text-4xl font-semibold">What are you <em className="text-ember">craving?</em></h2>
          </div>
          <label className="relative w-full sm:w-72">
            <span className="sr-only">Search dishes</span>
            <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input type="search" className="input rounded-full pl-10" placeholder="Search dishes..." value={query} onChange={e => setQuery(e.target.value)} />
          </label>
        </div>
        <div className="sticky top-[65px] z-20 -mx-4 mb-8 overflow-x-auto bg-paper/90 px-4 py-3 backdrop-blur sm:mx-0 sm:px-0">
          <div className="flex gap-2" role="toolbar" aria-label="Menu categories">
            {[{ slug: 'all', name: 'All dishes' }, ...(menu?.categories || [])].map(c => (
              <button key={c.slug} onClick={() => setActive(c.slug)} aria-pressed={active === c.slug}
                className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition ${active === c.slug ? 'bg-ink text-paper' : 'bg-white ring-1 ring-line hover:ring-ink/30'}`}>
                {c.name}
              </button>
            ))}
          </div>
        </div>

        {error ? <ErrorBox message={error} onRetry={load} /> : !menu ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => <div key={i} className="card overflow-hidden"><div className="skeleton aspect-[4/3] rounded-none" /><div className="space-y-2 p-4"><div className="skeleton h-4 w-3/4" /><div className="skeleton h-4 w-1/3" /></div></div>)}
          </div>
        ) : sections.length === 0 ? (
          <Empty icon="search" title={q ? 'No dishes match your search' : 'The menu is being updated'}>{q ? 'Try another name or browse all dishes.' : 'Please check back shortly.'}</Empty>
        ) : sections.map(c => (
          <div key={c.slug} className="mb-12">
            <div className="mb-4 flex items-baseline gap-3">
              <h3 className="font-serif text-2xl font-semibold">{c.name}</h3>
              {c.subtitle && <p className="text-sm text-muted">{c.subtitle}</p>}
            </div>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {c.items.map(i => (
                <DishCard key={i.id} item={i} qty={cart.qtyOf(i.id)} onAdd={() => addItem(i)} onQty={(n) => cart.setQty(i.id, n)} />
              ))}
            </div>
          </div>
        ))}
      </section>

      {totals.count > 0 && !cartOpen && (
        <div className="fixed inset-x-0 bottom-4 z-30 flex justify-center px-4">
          <button onClick={() => setCartOpen(true)} className="animate-fade-up flex w-full max-w-md items-center justify-between rounded-full bg-ink px-5 py-3.5 text-paper shadow-2xl">
            <span className="flex items-center gap-2 text-sm font-semibold"><span className="grid size-6 place-items-center rounded-full bg-ember text-xs">{totals.count}</span>View order</span>
            <span className="font-serif text-lg">{naira(totals.total)}</span>
          </button>
        </div>
      )}

      <PublicFooter />
      <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} vatRate={vatRate} onCheckout={() => { setCartOpen(false); setCheckout(true) }} />
      {checkout && <CheckoutModal onClose={() => setCheckout(false)} vatRate={vatRate} />}
    </div>
  )
}
