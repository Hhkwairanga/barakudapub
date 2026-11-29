import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { api, results } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { discountLabel, naira } from '../../lib/pricing'
import { Chip, Empty, ErrorBox, Field, Icon, Loading, Modal, PageHeader, Spinner, toast } from '../../components/ui'

function ItemForm({ item, categories, inventory, onClose, onSaved }) {
  const editing = Boolean(item?.id)
  const [form, setForm] = useState(() => ({
    name: item?.name || '', category: item?.category || categories[0]?.id || '', description: item?.description || '',
    price: item?.price ? String(Number(item.price)) : '', discount_type: item?.discount_type || 'NONE',
    discount_value: item?.discount_value && Number(item.discount_value) ? String(Number(item.discount_value)) : '',
    discount_label: item?.discount_label || '', discount_ends_at: item?.discount_ends_at ? item.discount_ends_at.slice(0, 16) : '',
    is_available: item?.is_available ?? true, is_featured: item?.is_featured ?? false,
  }))
  const [components, setComponents] = useState(() => (item?.components || []).map(c => ({ inventory_item: c.inventory_item, quantity: String(Number(c.quantity)) })))
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(item?.thumbnail || null)
  const [clearThumb, setClearThumb] = useState(false)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  useEffect(() => {
    if (!file) return undefined
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const price = Number(form.price || 0)
  const dv = Number(form.discount_value || 0)
  const finalPrice = form.discount_type === 'PERCENT' ? price * (1 - Math.min(dv, 100) / 100) : form.discount_type === 'FIXED' ? Math.max(0, price - dv) : price

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setErrors({})
    const fd = new FormData()
    Object.entries(form).forEach(([k, v]) => {
      if (k === 'discount_value') fd.append(k, form.discount_type === 'NONE' ? '0' : (v || '0'))
      else if (k === 'discount_ends_at') fd.append(k, v ? new Date(v).toISOString() : '')
      else fd.append(k, typeof v === 'boolean' ? String(v) : v)
    })
    fd.append('components', JSON.stringify(components.filter(c => c.inventory_item && c.quantity).map(c => ({ inventory_item: Number(c.inventory_item), quantity: c.quantity }))))
    if (file) fd.append('thumbnail_file', file)
    if (clearThumb && !file) fd.append('clear_thumbnail', 'true')
    try {
      const saved = await api(editing ? `menu-items/${item.id}/` : 'menu-items/', { method: editing ? 'PATCH' : 'POST', body: fd })
      toast(editing ? 'Dish updated' : 'Dish added')
      onSaved(saved)
    } catch (err) {
      setErrors({ ...err.fields, detail: err.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal wide title={editing ? `Edit ${item.name}` : 'Add a dish'} onClose={onClose} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button form="item-form" className="btn-primary" disabled={busy}>{busy && <Spinner />}{editing ? 'Save changes' : 'Add dish'}</button>
    </>}>
      <form id="item-form" onSubmit={submit} className="grid gap-6 md:grid-cols-[220px_1fr]" noValidate>
        {errors.detail && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 md:col-span-2" role="alert">{errors.detail}</p>}
        <div>
          <p className="label">Thumbnail</p>
          <div className="relative aspect-square overflow-hidden rounded-2xl border border-dashed border-line bg-paper">
            {preview && !clearThumb ? <img src={preview} alt="Dish preview" className="size-full object-cover" />
              : <div className="grid size-full place-items-center text-center text-xs text-muted"><div><Icon name="upload" className="mx-auto mb-2 size-6" />JPG, PNG or WEBP<br />up to 5 MB</div></div>}
          </div>
          <label className="btn-ghost btn-sm mt-3 w-full cursor-pointer">
            <Icon name="upload" className="size-4" />{preview ? 'Replace image' : 'Upload image'}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={e => { setFile(e.target.files?.[0] || null); setClearThumb(false) }} />
          </label>
          {preview && editing && !file && (
            <label className="mt-2 flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={clearThumb} onChange={e => setClearThumb(e.target.checked)} />Remove image</label>
          )}
          {errors.thumbnail_file && <p className="mt-1 text-xs text-red-600">{errors.thumbnail_file}</p>}
        </div>
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" id="f-name" error={errors.name}><input id="f-name" className="input" value={form.name} onChange={set('name')} required /></Field>
            <Field label="Category" id="f-cat" error={errors.category}>
              <select id="f-cat" className="input" value={form.category} onChange={set('category')}>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            </Field>
          </div>
          <Field label="Description (optional)" id="f-desc"><textarea id="f-desc" rows={2} className="input" value={form.description} onChange={set('description')} /></Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Price (NGN)" id="f-price" error={errors.price}><input id="f-price" className="input" inputMode="decimal" value={form.price} onChange={e => setForm(f => ({ ...f, price: e.target.value.replace(/[^0-9.]/g, '') }))} required /></Field>
            <Field label="Discount" id="f-dt">
              <select id="f-dt" className="input" value={form.discount_type} onChange={set('discount_type')}>
                <option value="NONE">No discount</option><option value="PERCENT">% off</option><option value="FIXED">Amount off</option>
              </select>
            </Field>
            {form.discount_type !== 'NONE' && (
              <Field label={form.discount_type === 'PERCENT' ? 'Percent' : 'Amount (NGN)'} id="f-dv" error={errors.discount_value}>
                <input id="f-dv" className="input" inputMode="decimal" value={form.discount_value} onChange={e => setForm(f => ({ ...f, discount_value: e.target.value.replace(/[^0-9.]/g, '') }))} />
              </Field>
            )}
          </div>
          {form.discount_type !== 'NONE' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Promo label (optional)" id="f-dl"><input id="f-dl" className="input" placeholder="Happy hour" value={form.discount_label} onChange={set('discount_label')} /></Field>
              <Field label="Discount ends (optional)" id="f-de" hint="Leave empty to keep it running" error={errors.discount_ends_at}><input id="f-de" type="datetime-local" className="input" value={form.discount_ends_at} onChange={set('discount_ends_at')} /></Field>
            </div>
          )}
          <p className="rounded-xl bg-paper px-3 py-2 text-sm">Customers pay <b>{naira(finalPrice)}</b>{finalPrice < price && <span className="text-muted"> (was {naira(price)})</span>}</p>
          <div className="flex flex-wrap gap-5 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.is_available} onChange={set('is_available')} className="size-4 accent-ink" />Show on menu</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.is_featured} onChange={set('is_featured')} className="size-4 accent-ink" />Chef's pick</label>
          </div>
          <div>
            <p className="label">Recipe - stock used per portion (optional)</p>
            <p className="mb-2 text-xs text-muted">Linked stock is deducted automatically when an order is placed, and the dish shows as sold out when stock runs low.</p>
            <div className="space-y-2">
              {components.map((c, i) => (
                <div key={i} className="flex gap-2">
                  <select aria-label="Inventory item" className="input" value={c.inventory_item} onChange={e => setComponents(cs => cs.map((x, j) => j === i ? { ...x, inventory_item: e.target.value } : x))}>
                    <option value="">Choose stock item</option>
                    {inventory.map(inv => <option key={inv.id} value={inv.id}>{inv.name} ({inv.unit})</option>)}
                  </select>
                  <input aria-label="Quantity per portion" className="input w-28" inputMode="decimal" placeholder="Qty" value={c.quantity} onChange={e => setComponents(cs => cs.map((x, j) => j === i ? { ...x, quantity: e.target.value.replace(/[^0-9.]/g, '') } : x))} />
                  <button type="button" className="rounded-xl px-2 text-muted hover:bg-paper hover:text-red-600" onClick={() => setComponents(cs => cs.filter((_, j) => j !== i))} aria-label="Remove ingredient"><Icon name="trash" className="size-4" /></button>
                </div>
              ))}
            </div>
            {errors.components && <p className="mt-1 text-xs text-red-600">{errors.components}</p>}
            <button type="button" className="btn-ghost btn-sm mt-2" onClick={() => setComponents(cs => [...cs, { inventory_item: '', quantity: '' }])} disabled={!inventory.length}>
              <Icon name="plus" className="size-4" />Add stock item
            </button>
            {!inventory.length && <p className="mt-1 text-xs text-muted">Add items on the Inventory page first.</p>}
          </div>
        </div>
      </form>
    </Modal>
  )
}

function CategoryManager({ categories, onChange, onClose }) {
  const [name, setName] = useState('')
  const [subtitle, setSubtitle] = useState('')
  const add = async (e) => {
    e.preventDefault()
    try {
      await api('categories/', { method: 'POST', body: { name, subtitle, sort_order: categories.length } })
      setName(''); setSubtitle(''); onChange(); toast('Category added')
    } catch (err) { toast(err.message, 'error') }
  }
  const patch = async (c, body) => { try { await api(`categories/${c.id}/`, { method: 'PATCH', body }); onChange() } catch (err) { toast(err.message, 'error') } }
  const remove = async (c) => {
    if (!window.confirm(`Delete ${c.name}?`)) return
    try { await api(`categories/${c.id}/`, { method: 'DELETE' }); onChange(); toast('Category deleted') } catch (err) { toast(err.message, 'error') }
  }
  return (
    <Modal title="Categories" onClose={onClose}>
      <ul className="divide-y divide-line">
        {categories.map(c => (
          <li key={c.id} className="flex items-center gap-3 py-2.5">
            <div className="min-w-0 flex-1"><p className="font-medium">{c.name}</p><p className="truncate text-xs text-muted">{c.item_count} dishes{c.subtitle ? ` - ${c.subtitle}` : ''}</p></div>
            <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={c.is_active} onChange={e => patch(c, { is_active: e.target.checked })} />Visible</label>
            <button className="rounded-lg p-1.5 text-muted hover:bg-paper hover:text-red-600" onClick={() => remove(c)} aria-label={`Delete ${c.name}`}><Icon name="trash" className="size-4" /></button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="mt-4 space-y-2 border-t border-line pt-4">
        <p className="label">New category</p>
        <input className="input" placeholder="Name, e.g. Drinks" value={name} onChange={e => setName(e.target.value)} required aria-label="Category name" />
        <input className="input" placeholder="Subtitle (optional)" value={subtitle} onChange={e => setSubtitle(e.target.value)} aria-label="Category subtitle" />
        <button className="btn-primary btn-sm">Add category</button>
      </form>
    </Modal>
  )
}

export default function MenuAdmin() {
  const { isAdmin } = useAuth()
  const [items, setItems] = useState(null)
  const [categories, setCategories] = useState([])
  const [inventory, setInventory] = useState([])
  const [error, setError] = useState('')
  const [filters, setFilters] = useState({ category: '', search: '', available: '', discounted: '' })
  const [editing, setEditing] = useState(null)
  const [showCats, setShowCats] = useState(false)

  const loadCats = useCallback(() => api('categories/').then(d => setCategories(results(d))), [])
  const load = useCallback(() => {
    setError('')
    api('menu-items/', { params: { page_size: 200, ...filters } }).then(d => setItems(results(d))).catch(e => setError(e.message))
  }, [filters])
  useEffect(() => { loadCats(); api('inventory/', { params: { page_size: 200 } }).then(d => setInventory(results(d))).catch(() => {}) }, [loadCats])
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t) }, [load])

  const toggle = async (item) => {
    try {
      const u = await api(`menu-items/${item.id}/toggle-availability/`, { method: 'POST' })
      setItems(list => list.map(x => x.id === u.id ? u : x))
    } catch (e) { toast(e.message, 'error') }
  }
  const remove = async (item) => {
    if (!window.confirm(`Delete ${item.name}? Past sales keep their records.`)) return
    try { await api(`menu-items/${item.id}/`, { method: 'DELETE' }); setItems(list => list.filter(x => x.id !== item.id)); toast('Dish deleted') }
    catch (e) { toast(e.message, 'error') }
  }
  const counts = useMemo(() => ({ total: items?.length || 0, hidden: items?.filter(i => !i.is_available).length || 0 }), [items])

  return (
    <div>
      <PageHeader title="Menu" subtitle={isAdmin ? 'Add dishes with thumbnails, set prices and discounts, and control what visitors see.' : 'Current dishes and availability.'}
        actions={isAdmin && <>
          <button className="btn-ghost" onClick={() => setShowCats(true)}>Categories</button>
          <button className="btn-primary" onClick={() => setEditing({})} disabled={!categories.length}><Icon name="plus" className="size-4" />Add dish</button>
        </>} />
      <div className="card mb-5 flex flex-wrap items-center gap-2 p-3">
        <label className="relative min-w-[200px] flex-1">
          <span className="sr-only">Search dishes</span>
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input type="search" className="input py-2 pl-9" placeholder="Search dishes..." value={filters.search} onChange={e => setFilters(f => ({ ...f, search: e.target.value }))} />
        </label>
        <select aria-label="Category" className="input w-auto py-2" value={filters.category} onChange={e => setFilters(f => ({ ...f, category: e.target.value }))}>
          <option value="">All categories</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select aria-label="Availability" className="input w-auto py-2" value={filters.available} onChange={e => setFilters(f => ({ ...f, available: e.target.value }))}>
          <option value="">Any status</option><option value="true">On menu</option><option value="false">Hidden</option>
        </select>
        <label className="flex items-center gap-2 px-2 text-sm"><input type="checkbox" checked={filters.discounted === 'true'} onChange={e => setFilters(f => ({ ...f, discounted: e.target.checked ? 'true' : '' }))} />Discounted only</label>
        <span className="ml-auto text-xs text-muted">{counts.total} dishes - {counts.hidden} hidden</span>
      </div>
      {error ? <ErrorBox message={error} onRetry={load} /> : !items ? <Loading /> : items.length === 0 ? (
        <div className="card"><Empty icon="chef" title="No dishes found" action={isAdmin && <button className="btn-primary btn-sm" onClick={() => setEditing({})}>Add a dish</button>}>Try different filters or add a new dish.</Empty></div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map(i => (
            <article key={i.id} className={`card flex gap-4 p-3 ${!i.is_available ? 'opacity-70' : ''}`}>
              {i.thumbnail ? <img src={i.thumbnail} alt="" className="size-24 shrink-0 rounded-xl object-cover" /> : <div className="grid size-24 shrink-0 place-items-center rounded-xl bg-paper-2 font-serif text-2xl text-muted">{i.name[0]}</div>}
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate font-semibold">{i.name}</h3>
                    <p className="text-xs text-muted">{i.category_name}{i.units_sold ? ` - ${i.units_sold} sold` : ''}</p>
                  </div>
                  {isAdmin && (
                    <div className="flex shrink-0">
                      <button className="rounded-lg p-1.5 text-muted hover:bg-paper hover:text-ink" onClick={() => setEditing(i)} aria-label={`Edit ${i.name}`}><Icon name="edit" className="size-4" /></button>
                      <button className="rounded-lg p-1.5 text-muted hover:bg-paper hover:text-red-600" onClick={() => remove(i)} aria-label={`Delete ${i.name}`}><Icon name="trash" className="size-4" /></button>
                    </div>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-baseline gap-2">
                  <span className="font-semibold">{naira(i.effective_price)}</span>
                  {i.discount_active && <><span className="text-xs text-muted line-through">{naira(i.price)}</span><Chip tone="ember">{i.discount_label || discountLabel(i)}</Chip></>}
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-2">
                  {!i.in_stock && <Chip tone="red">Out of stock</Chip>}
                  {Number(i.price) === 0 && <Chip tone="amber">No price</Chip>}
                  {i.components?.length > 0 && <Chip tone="gray">{i.components.length} stock link{i.components.length > 1 ? 's' : ''}</Chip>}
                  {isAdmin ? (
                    <button onClick={() => toggle(i)} role="switch" aria-checked={i.is_available} aria-label={`Show ${i.name} on menu`}
                      className={`ml-auto flex h-6 w-11 items-center rounded-full p-0.5 transition ${i.is_available ? 'bg-leaf' : 'bg-stone-300'}`}>
                      <span className={`size-5 rounded-full bg-white shadow transition ${i.is_available ? 'translate-x-5' : ''}`} />
                    </button>
                  ) : <Chip tone={i.is_available ? 'green' : 'gray'} className="ml-auto">{i.is_available ? 'On menu' : 'Hidden'}</Chip>}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      {editing && <ItemForm item={editing} categories={categories} inventory={inventory} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); loadCats() }} />}
      {showCats && <CategoryManager categories={categories} onChange={() => { loadCats(); load() }} onClose={() => setShowCats(false)} />}
    </div>
  )
}
