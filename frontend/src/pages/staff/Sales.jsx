import React, { useCallback, useEffect, useState } from 'react'
import { api, download, results } from '../../lib/api'
import { naira } from '../../lib/pricing'
import RecordSale from '../../components/RecordSale'
import OrderReceipt from '../../components/OrderReceipt'
import { Empty, ErrorBox, Icon, Loading, PageHeader, StatCard, StatusChip, toast } from '../../components/ui'

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d) }
const PRESETS = [['Today', 0], ['7 days', 6], ['30 days', 29]]

function DailyChart({ days }) {
  const max = Math.max(1, ...days.map(d => Number(d.total)))
  return (
    <div className="flex h-44 items-end gap-1.5" role="img" aria-label="Revenue per day">
      {days.map(d => {
        const h = (Number(d.total) / max) * 100
        const label = new Date(`${d.date}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
        return (
          <div key={d.date} className="group relative flex h-full flex-1 flex-col justify-end">
            <div className="rounded-t-md bg-ink/80 transition group-hover:bg-ember" style={{ height: `${Math.max(h, Number(d.total) ? 3 : 1)}%` }} />
            <span className="pointer-events-none absolute -top-7 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-ink px-2 py-0.5 text-[11px] text-paper group-hover:block">{label}: {naira(d.total)}</span>
            {days.length <= 14 && <span className="mt-1 text-center text-[10px] text-muted">{label.split(' ')[0]}</span>}
          </div>
        )
      })}
    </div>
  )
}

export default function Sales() {
  const [range, setRange] = useState({ date_from: daysAgo(6), date_to: iso(new Date()) })
  const [filters, setFilters] = useState({ payment_status: '', payment_method: '', source: '', search: '' })
  const [summary, setSummary] = useState(null)
  const [sales, setSales] = useState(null)
  const [count, setCount] = useState(0)
  const [error, setError] = useState('')
  const [recording, setRecording] = useState(false)
  const [receipt, setReceipt] = useState(null)
  const [receiptLoading, setReceiptLoading] = useState(null)
  const [page, setPage] = useState(1)

  const load = useCallback(() => {
    setError('')
    Promise.all([
      api('sales/summary/', { params: range }),
      api('sales/', { params: { ...range, ...filters, page_size: 50, page } }),
    ]).then(([s, l]) => { setSummary(s); setSales(results(l)); setCount(l.count ?? results(l).length) }).catch(e => setError(e.message))
  }, [range, filters, page])
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t) }, [load])

  useEffect(() => setPage(1), [range, filters])
  const showReceipt = async sale => {
    setReceiptLoading(sale.id)
    try { const order = await api(`orders/${sale.order}/`); if (order.status !== "COMPLETED" || order.sale?.payment_status !== "PAID") throw new Error("Receipts are available for completed, paid sales."); setReceipt(order) } catch (e) { toast(e.message, 'error') } finally { setReceiptLoading(null) }
  }
  const exportCsv = () => download('sales/export/', { ...range, ...filters }, 'sales.csv').catch(() => toast('Export failed', 'error'))
  const methodLabel = { CASH: 'Cash', POS: 'Card (POS)', TRANSFER: 'Transfer' }
  const topMax = Math.max(1, ...(summary?.top_items || []).map(t => t.quantity))

  return (
    <div>
      <PageHeader title="Sales" subtitle="Record counter sales, drinks and custom items alongside paid menu orders."
        actions={<><button className="btn-primary" onClick={() => setRecording(true)}><Icon name="plus" className="size-4" />Record sale</button><button className="btn-ghost" onClick={exportCsv}><Icon name="download" className="size-4" />Export CSV</button></>} />
      <div className="card mb-5 flex flex-wrap items-end gap-3 p-3">
        <div className="flex gap-1.5">
          {PRESETS.map(([l, n]) => {
            const on = range.date_from === daysAgo(n) && range.date_to === iso(new Date())
            return <button key={l} onClick={() => setRange({ date_from: daysAgo(n), date_to: iso(new Date()) })} aria-pressed={on}
              className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${on ? 'bg-ink text-paper' : 'bg-paper'}`}>{l}</button>
          })}
        </div>
        <label className="text-xs text-muted">From<input type="date" className="input mt-1 py-1.5" value={range.date_from} max={range.date_to} onChange={e => setRange(r => ({ ...r, date_from: e.target.value }))} /></label>
        <label className="text-xs text-muted">To<input type="date" className="input mt-1 py-1.5" value={range.date_to} min={range.date_from} onChange={e => setRange(r => ({ ...r, date_to: e.target.value }))} /></label>
      </div>
      {error ? <ErrorBox message={error} onRetry={load} /> : !summary ? <Loading /> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Revenue" value={naira(summary.revenue)} icon="cash" tone="leaf" hint={`${summary.orders_paid} paid sales`} />
            <StatCard label="Average sale" value={naira(summary.average_ticket)} icon="receipt" />
            <StatCard label="Awaiting payment" value={naira(summary.pending_total)} icon="clock" tone="amber" hint={`${summary.pending_count} order(s)`} />
            <StatCard label="Discounts given" value={naira(summary.discounts_given)} icon="tag" tone="ember" hint={`VAT collected ${naira(summary.vat_collected)}`} />
          </div>
          <div className="mt-4 rounded-2xl border border-line bg-white p-5 sm:flex sm:items-center sm:justify-between sm:gap-6"><div><p className="eyebrow">Estimated gross profit</p><p className="mt-2 font-serif text-3xl font-semibold">{naira(summary.estimated_profit)}</p></div><p className="mt-3 max-w-lg text-sm text-muted">From {summary.profit_sales_count} paid sale(s) with complete recorded costs. {summary.uncosted_paid_count} paid sale(s) excluded because costs are unknown. Uses purchase costs saved at the time of sale; excludes VAT and overheads.</p></div>
          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            <div className="card p-6 lg:col-span-2">
              <h2 className="mb-6 font-serif text-xl font-semibold">Revenue by day</h2>
              <DailyChart days={summary.daily} />
            </div>
            <div className="card p-6">
              <h2 className="font-serif text-xl font-semibold">Payment methods</h2>
              <ul className="mt-4 space-y-3">
                {Object.keys(methodLabel).map(m => {
                  const r = summary.by_method[m]
                  const share = r && Number(summary.revenue) ? (Number(r.total) / Number(summary.revenue)) * 100 : 0
                  return (
                    <li key={m}>
                      <div className="flex justify-between text-sm"><span className="font-medium">{methodLabel[m]}</span><span>{naira(r?.total || 0)} <span className="text-muted">({r?.count || 0})</span></span></div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-paper-2"><div className="h-full rounded-full bg-ember" style={{ width: `${share}%` }} /></div>
                    </li>
                  )
                })}
              </ul>
              <h2 className="mt-8 font-serif text-xl font-semibold">Best sellers</h2>
              {summary.top_items.length === 0 ? <p className="mt-2 text-sm text-muted">No paid sales in this period.</p> : (
                <ol className="mt-3 space-y-2">
                  {summary.top_items.map(t => (
                    <li key={t.name} className="text-sm">
                      <div className="flex justify-between"><span className="truncate pr-2">{t.name}</span><span className="font-semibold">{t.quantity}</span></div>
                      <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-paper-2"><div className="h-full rounded-full bg-ink/70" style={{ width: `${(t.quantity / topMax) * 100}%` }} /></div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
          <div className="card mt-6 overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
              <h2 className="mr-auto px-2 font-serif text-xl font-semibold">Sales register <span className="text-sm font-normal text-muted">({count})</span></h2>
              <input type="search" aria-label="Search sales" className="input w-48 py-1.5" placeholder="Order or customer" value={filters.search} onChange={e => setFilters(f => ({ ...f, search: e.target.value }))} />
              <select aria-label="Sale source" className="input w-auto py-1.5" value={filters.source} onChange={e => setFilters(f => ({ ...f, source: e.target.value }))}><option value="">All sources</option><option value="DIRECT">Direct sales</option><option value="MENU">Menu orders</option></select>
              <select aria-label="Payment status" className="input w-auto py-1.5" value={filters.payment_status} onChange={e => setFilters(f => ({ ...f, payment_status: e.target.value }))}>
                <option value="">All statuses</option><option value="PAID">Paid</option><option value="PENDING">Awaiting payment</option><option value="VOID">Void</option>
              </select>
              <select aria-label="Payment method" className="input w-auto py-1.5" value={filters.payment_method} onChange={e => setFilters(f => ({ ...f, payment_method: e.target.value }))}>
                <option value="">All methods</option>{Object.entries(methodLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            {!sales?.length ? <Empty icon="chart" title="No sales in this period" /> : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="table-head border-b border-line bg-paper/60"><tr><th>Sale / order</th><th>Time</th><th>Customer</th><th className="!text-right">Items</th><th className="!text-right">Total</th><th>Status</th><th>Method</th><th>Confirmed by</th><th className="!text-right">Est. profit</th><th>Receipt</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {sales.map(s => (
                      <tr key={s.id} className="table-row">
                        <td className="font-mono font-semibold">{s.order_code}<span className="block font-sans text-xs font-normal text-muted">{s.source === 'DIRECT' ? 'Direct sale' : 'Menu order'}</span></td>
                        <td className="whitespace-nowrap text-muted">{new Date(s.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</td>
                        <td>{s.customer_name}<span className="block text-xs text-muted">{s.order_type === 'DINE_IN' ? `Table ${s.table_number}` : 'Takeaway'}</span></td>
                        <td className="text-right">{s.item_count}</td>
                        <td className="whitespace-nowrap text-right font-semibold">{naira(s.total)}</td>
                        <td><StatusChip status={s.payment_status} label={s.payment_status_display} /></td>
                        <td>{s.payment_method_display || '-'}</td>
                        <td className="text-muted">{s.confirmed_by_name || '-'}</td>
                        <td className="whitespace-nowrap text-right">{s.estimated_profit == null ? 'Unknown cost' : naira(s.estimated_profit)}</td>
                        <td>{s.payment_status === 'PAID' && s.order_status === 'COMPLETED' && <button className="btn-ghost btn-sm" disabled={receiptLoading === s.id} onClick={() => showReceipt(s)}>Receipt</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-line p-3"><button className="btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button><span className="text-sm">Page {page}</span><button className="btn-ghost btn-sm" disabled={page * 50 >= count} onClick={() => setPage(p => p + 1)}>Next</button></div>
          </div>
        </>
      )}
      {recording && <RecordSale onClose={() => setRecording(false)} onSaved={order => { setRecording(false); setReceipt(order); load(); toast('Sale recorded') }} />}
      {receipt && <OrderReceipt order={receipt} onClose={() => setReceipt(null)} />}
    </div>
  )
}
