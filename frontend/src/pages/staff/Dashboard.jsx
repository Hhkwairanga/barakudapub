import React, { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { naira } from '../../lib/pricing'
import { Chip, ErrorBox, Icon, Loading, PageHeader, StatCard } from '../../components/ui'

export default function Dashboard() {
  const { user, isCashier } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(() => api('dashboard/').then(setData).catch(e => setError(e.message)), [])
  useEffect(() => {
    load()
    const t = setInterval(load, 20000)
    return () => clearInterval(t)
  }, [load])

  if (error && !data) return <ErrorBox message={error} onRetry={load} />
  if (!data) return <Loading />
  const a = data.active_orders
  return (
    <div>
      <PageHeader title={`Hello, ${user.first_name || user.username}`} subtitle={new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
        actions={<Link to="/staff/orders" className="btn-ember"><Icon name="receipt" className="size-4" />Open order board</Link>} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {isCashier && <StatCard label="Revenue today" value={naira(data.revenue_today)} icon="cash" tone="leaf" hint="Confirmed payments" />}
        <StatCard label="Orders today" value={data.orders_today} icon="receipt" />
        {isCashier && <StatCard label="Awaiting payment" value={data.awaiting_payment} icon="clock" tone="amber" hint={naira(data.awaiting_payment_total)} />}
        <StatCard label="Low stock items" value={data.low_stock_count} icon="alert" tone={data.low_stock_count ? 'ember' : 'ink'} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="card p-6 lg:col-span-2">
          <h2 className="font-serif text-xl font-semibold">Live orders</h2>
          <div className="mt-4 grid grid-cols-3 gap-3">
            {[['PLACED', 'New', 'bg-sky-50 text-sky-800'], ['PREPARING', 'Preparing', 'bg-amber-50 text-amber-800'], ['READY', 'Ready', 'bg-emerald-50 text-emerald-800']].map(([k, l, cls]) => (
              <Link key={k} to={`/staff/orders?status=${k}`} className={`rounded-2xl p-4 transition hover:scale-[1.02] ${cls}`}>
                <p className="text-3xl font-bold">{a[k]}</p>
                <p className="text-sm font-medium">{l}</p>
              </Link>
            ))}
          </div>
          <div className="mt-6 grid grid-cols-3 gap-3 text-center text-sm">
            <div className="rounded-xl bg-paper p-3"><p className="text-lg font-semibold">{data.menu.total}</p><p className="text-muted">Dishes</p></div>
            <div className="rounded-xl bg-paper p-3"><p className="text-lg font-semibold">{data.menu.available}</p><p className="text-muted">Available</p></div>
            <div className="rounded-xl bg-paper p-3"><p className="text-lg font-semibold">{data.menu.discounted}</p><p className="text-muted">On discount</p></div>
          </div>
        </div>
        <div className="card p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-xl font-semibold">Low stock</h2>
            <Link to="/staff/inventory?low=true" className="text-sm font-medium text-ember hover:underline">View all</Link>
          </div>
          {data.low_stock.length === 0 ? <p className="mt-4 text-sm text-muted">Everything is well stocked.</p> : (
            <ul className="mt-3 divide-y divide-line">
              {data.low_stock.map(i => (
                <li key={i.id} className="flex items-center justify-between py-2.5 text-sm">
                  <span className="font-medium">{i.name}</span>
                  <Chip tone={Number(i.quantity) <= 0 ? 'red' : 'amber'}>{Number(i.quantity)} {i.unit}</Chip>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
