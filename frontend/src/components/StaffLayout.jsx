import React, { useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { Icon, Loading } from './ui'

const NAV = [
  { to: '/staff', label: 'Dashboard', icon: 'home', end: true, roles: ['ADMIN', 'CASHIER', 'KITCHEN'] },
  { to: '/staff/orders', label: 'Orders', icon: 'receipt', roles: ['ADMIN', 'CASHIER', 'KITCHEN'] },
  { to: '/staff/sales', label: 'Sales', icon: 'chart', roles: ['ADMIN', 'CASHIER'] },
  { to: '/staff/menu', label: 'Menu', icon: 'chef', roles: ['ADMIN', 'CASHIER', 'KITCHEN'] },
  { to: '/staff/inventory', label: 'Inventory', icon: 'box', roles: ['ADMIN', 'CASHIER', 'KITCHEN'] },
  { to: '/staff/team', label: 'Staff', icon: 'users', roles: ['ADMIN'] },
]

export function RequireRole({ roles, children }) {
  const { role } = useAuth()
  if (!roles.includes(role)) return <Navigate to="/staff" replace />
  return children
}

export default function StaffLayout() {
  const { user, role, loading, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const location = useLocation()
  useEffect(() => setOpen(false), [location.pathname])

  if (loading) return <Loading label="Loading your workspace..." />
  if (!user) return <Navigate to="/staff/login" state={{ from: location }} replace />

  const items = NAV.filter(n => n.roles.includes(role))
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username
  return (
    <div className="flex min-h-screen bg-paper">
      <a href="#staff-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-full focus:bg-white focus:px-4 focus:py-2">Skip to content</a>
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-ink text-paper transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`} aria-label="Staff navigation">
        <Link to="/" className="flex items-center gap-2 px-5 py-5">
          <img src="/logo.png" alt="" className="h-9 rounded" />
          <span className="text-xs font-semibold uppercase tracking-widest text-paper/50">Staff</span>
        </Link>
        <nav className="flex-1 space-y-1 px-3">
          {items.map(n => (
            <NavLink key={n.to} to={n.to} end={n.end}
              className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${isActive ? 'bg-white/10 text-white' : 'text-paper/65 hover:bg-white/5 hover:text-white'}`}>
              <Icon name={n.icon} className="size-[18px]" />{n.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-white/10 p-4">
          <p className="truncate text-sm font-semibold">{name}</p>
          <p className="text-xs text-paper/50">{role?.charAt(0) + role?.slice(1).toLowerCase()}</p>
          <div className="mt-3 flex gap-2">
            <Link to="/" className="flex-1 rounded-lg bg-white/5 px-3 py-2 text-center text-xs hover:bg-white/10">View menu</Link>
            <button onClick={logout} className="flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-2 text-xs hover:bg-white/10"><Icon name="logout" className="size-3.5" />Sign out</button>
          </div>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-ink/40 lg:hidden" onClick={() => setOpen(false)} aria-hidden="true" />}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-line bg-paper/90 px-4 py-3 backdrop-blur lg:hidden">
          <button className="rounded-lg p-2 hover:bg-white" onClick={() => setOpen(o => !o)} aria-label="Open navigation" aria-expanded={open}><Icon name="menu" /></button>
          <img src="/logo.png" alt="Barakuda Pub" className="h-8 rounded" />
        </header>
        <main id="staff-main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8"><Outlet /></main>
      </div>
    </div>
  )
}
