import React, { useEffect, useRef, useState } from 'react'

const PATHS = {
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  x: 'M6 6l12 12M18 6L6 18',
  bag: 'M6 8h12l-1 12H7L6 8zM9 8a3 3 0 016 0',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5',
  check: 'M5 12l5 5L20 7',
  menu: 'M4 6h16M4 12h16M4 18h16',
  home: 'M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z',
  receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  chef: 'M7 14h10v6H7zM6 10a4 4 0 117-3 4 4 0 115 3 3 3 0 01-1 4H7a3 3 0 01-1-4z',
  box: 'M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7M12 11v10',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  users: 'M16 19v-1a4 4 0 00-4-4H6a4 4 0 00-4 4v1M9 10a3 3 0 100-6 3 3 0 000 6zM22 19v-1a4 4 0 00-3-3.9M16 4.1a3 3 0 010 5.8',
  logout: 'M15 4h4a1 1 0 011 1v14a1 1 0 01-1 1h-4M10 16l-4-4 4-4M6 12h12',
  edit: 'M4 20h4L19 9l-4-4L4 16v4z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  upload: 'M12 20V9M7 14l5-5 5 5M5 4h14',
  clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2',
  alert: 'M12 9v4M12 17h.01M10.3 3.9L2 18a2 2 0 001.7 3h16.6A2 2 0 0022 18L13.7 3.9a2 2 0 00-3.4 0z',
  cash: 'M3 7h18v10H3zM12 15a3 3 0 100-6 3 3 0 000 6z',
  tag: 'M3 12l9 9 9-9-9-9H3v9zM7.5 7.5h.01',
  refresh: 'M4 4v6h6M20 20v-6h-6M5 15a7 7 0 0012 3l3-4M19 9A7 7 0 007 6L4 10',
  pin: 'M12 21s7-6 7-12a7 7 0 10-14 0c0 6 7 12 7 12zM12 11a2 2 0 100-4 2 2 0 000 4z',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a1 1 0 01-1 1A16 16 0 014 5a1 1 0 011-1z',
}

export function Icon({ name, className = 'size-5', strokeWidth = 1.8 }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={PATHS[name] || ''} />
    </svg>
  )
}

export function Spinner({ className = 'size-4' }) {
  return <span className={`inline-block animate-spin rounded-full border-2 border-current border-r-transparent ${className}`} aria-hidden="true" />
}

export function Loading({ label = 'Loading...' }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted" role="status">
      <Spinner /> {label}
    </div>
  )
}

export function Empty({ icon = 'box', title, children, action }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <span className="mb-3 grid size-12 place-items-center rounded-full bg-paper-2 text-muted"><Icon name={icon} /></span>
      <p className="font-semibold">{title}</p>
      {children && <p className="mt-1 max-w-sm text-sm text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function ErrorBox({ message, onRetry }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center" role="alert">
      <span className="mb-3 grid size-12 place-items-center rounded-full bg-red-50 text-red-600"><Icon name="alert" /></span>
      <p className="font-semibold">Something went wrong</p>
      <p className="mt-1 text-sm text-muted">{message}</p>
      {onRetry && <button className="btn-ghost btn-sm mt-4" onClick={onRetry}>Try again</button>}
    </div>
  )
}

const TONES = {
  green: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15',
  amber: 'bg-amber-50 text-amber-800 ring-1 ring-amber-600/20',
  red: 'bg-red-50 text-red-700 ring-1 ring-red-600/15',
  blue: 'bg-sky-50 text-sky-700 ring-1 ring-sky-600/15',
  gray: 'bg-stone-100 text-stone-600 ring-1 ring-stone-500/15',
  ember: 'bg-ember text-white',
}

export function Chip({ tone = 'gray', children, className = '' }) {
  return <span className={`chip ${TONES[tone]} ${className}`}>{children}</span>
}

const STATUS_TONE = {
  PLACED: 'blue', PREPARING: 'amber', READY: 'green', COMPLETED: 'gray', CANCELLED: 'red',
  PENDING: 'amber', PAID: 'green', VOID: 'red',
}
export function StatusChip({ status, label }) {
  return <Chip tone={STATUS_TONE[status] || 'gray'}>{label || status?.charAt(0) + status?.slice(1).toLowerCase()}</Chip>
}

export function Modal({ title, onClose, children, footer, wide = false }) {
  const ref = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const prev = document.activeElement
    ;(ref.current?.querySelector('input,select,textarea,button[data-autofocus]') || ref.current)?.focus()
    const onKey = (e) => { if (e.key === 'Escape') closeRef.current?.() }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; prev?.focus?.() }
  }, [])
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="modal-title"
        className={`animate-fade-up flex max-h-[92vh] w-full flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}>
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h2 id="modal-title" className="font-serif text-xl font-semibold">{title}</h2>
          <button className="rounded-full p-1.5 hover:bg-paper" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </div>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>}
      </div>
    </div>
  )
}

export function Field({ label, error, hint, children, id }) {
  return (
    <div>
      {label && <label className="label" htmlFor={id}>{label}</label>}
      {children}
      {error ? <p className="mt-1 text-xs font-medium text-red-600" id={id ? `${id}-error` : undefined}>{error}</p>
        : hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  )
}

export function toast(message, type = 'success') {
  window.dispatchEvent(new CustomEvent('barakuda:toast', { detail: { message, type } }))
}

export function Toaster() {
  const [items, setItems] = useState([])
  useEffect(() => {
    const on = (e) => {
      const id = Math.random()
      setItems(l => [...l.slice(-2), { id, ...e.detail }])
      setTimeout(() => setItems(l => l.filter(t => t.id !== id)), e.detail.type === 'error' ? 6000 : 3500)
    }
    window.addEventListener('barakuda:toast', on)
    return () => window.removeEventListener('barakuda:toast', on)
  }, [])
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4" aria-live="polite">
      {items.map(t => (
        <div key={t.id} role={t.type === 'error' ? 'alert' : 'status'}
          className={`animate-fade-up pointer-events-auto flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium shadow-lg ${t.type === 'error' ? 'bg-red-600 text-white' : 'bg-ink text-paper'}`}>
          <Icon name={t.type === 'error' ? 'alert' : 'check'} className="size-4" />{t.message}
        </div>
      ))}
    </div>
  )
}

export function StatCard({ label, value, hint, icon, tone = 'ink' }) {
  const toneCls = { ink: 'bg-ink/5 text-ink', ember: 'bg-ember/10 text-ember', leaf: 'bg-emerald-50 text-emerald-700', amber: 'bg-amber-50 text-amber-700' }[tone]
  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
          <p className="mt-1.5 truncate font-serif text-2xl font-semibold">{value}</p>
          {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
        </div>
        {icon && <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${toneCls}`}><Icon name={icon} /></span>}
      </div>
    </div>
  )
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-serif text-3xl font-semibold">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}
