import React, { useCallback, useEffect, useState } from 'react'
import { api, results } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { Chip, ErrorBox, Field, Icon, Loading, Modal, PageHeader, Spinner, toast } from '../../components/ui'

const ROLES = [['CASHIER', 'Cashier', 'Takes payments, manages orders, sees sales'], ['KITCHEN', 'Kitchen', 'Sees orders and moves them through preparation'], ['ADMIN', 'Admin', 'Full access: menu, prices, inventory, staff']]

function StaffModal({ member, onClose, onSaved }) {
  const editing = Boolean(member?.id)
  const [form, setForm] = useState({ username: member?.username || '', first_name: member?.first_name || '', last_name: member?.last_name || '', role: member?.role_value || 'CASHIER', password: '', is_active: member?.is_active ?? true })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    const body = { ...form }
    if (editing && !body.password) delete body.password
    try {
      await api(editing ? `staff/${member.id}/` : 'staff/', { method: editing ? 'PATCH' : 'POST', body })
      toast(editing ? 'Staff updated' : 'Staff account created')
      onSaved()
    } catch (err) { setErrors(Object.keys(err.fields).length ? err.fields : { detail: err.message }) }
    finally { setBusy(false) }
  }
  return (
    <Modal title={editing ? `Edit ${member.username}` : 'Add staff member'} onClose={onClose} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button form="staff-form" className="btn-primary" disabled={busy}>{busy && <Spinner />}Save</button>
    </>}>
      <form id="staff-form" onSubmit={submit} className="space-y-4">
        {errors.detail && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{errors.detail}</p>}
        <div className="grid grid-cols-2 gap-4">
          <Field label="First name" id="s-fn"><input id="s-fn" className="input" value={form.first_name} onChange={set('first_name')} /></Field>
          <Field label="Last name" id="s-ln"><input id="s-ln" className="input" value={form.last_name} onChange={set('last_name')} /></Field>
        </div>
        <Field label="Username" id="s-un" error={errors.username}><input id="s-un" className="input" value={form.username} onChange={set('username')} required autoComplete="off" /></Field>
        <Field label={editing ? 'New password (leave blank to keep)' : 'Password'} id="s-pw" error={errors.password} hint="At least 8 characters, not too common">
          <input id="s-pw" type="password" className="input" value={form.password} onChange={set('password')} autoComplete="new-password" required={!editing} />
        </Field>
        <div>
          <p className="label">Role</p>
          <div className="space-y-2">
            {ROLES.map(([v, l, d]) => (
              <label key={v} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${form.role === v ? 'border-ink bg-paper' : 'border-line'}`}>
                <input type="radio" name="role" value={v} checked={form.role === v} onChange={set('role')} className="mt-1 accent-ink" />
                <span><span className="block text-sm font-semibold">{l}</span><span className="text-xs text-muted">{d}</span></span>
              </label>
            ))}
          </div>
        </div>
        {editing && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.is_active} onChange={set('is_active')} />Account active</label>}
      </form>
    </Modal>
  )
}

export default function Team() {
  const { user } = useAuth()
  const [staff, setStaff] = useState(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null)
  const load = useCallback(() => api('staff/').then(d => setStaff(results(d))).catch(e => setError(e.message)), [])
  useEffect(() => { load() }, [load])
  const deactivate = async (m) => {
    if (!window.confirm(`Deactivate ${m.username}? They will be signed out.`)) return
    try { await api(`staff/${m.id}/`, { method: 'DELETE' }); load(); toast('Account deactivated') } catch (e) { toast(e.message, 'error') }
  }
  return (
    <div>
      <PageHeader title="Staff" subtitle="Accounts for cashiers, kitchen staff and admins." actions={<button className="btn-primary" onClick={() => setEditing({})}><Icon name="plus" className="size-4" />Add staff</button>} />
      {error ? <ErrorBox message={error} onRetry={load} /> : !staff ? <Loading /> : (
        <div className="card divide-y divide-line">
          {staff.map(m => (
            <div key={m.id} className="flex flex-wrap items-center gap-3 p-4">
              <span className="grid size-10 place-items-center rounded-full bg-ink text-sm font-bold text-paper">{(m.first_name || m.username)[0].toUpperCase()}</span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{[m.first_name, m.last_name].filter(Boolean).join(' ') || m.username} {m.id === user.id && <span className="text-xs font-normal text-muted">(you)</span>}</p>
                <p className="text-xs text-muted">@{m.username}{m.last_login ? ` - last seen ${new Date(m.last_login).toLocaleDateString()}` : ' - never signed in'}</p>
              </div>
              <Chip tone={m.role_value === 'ADMIN' ? 'ember' : m.role_value === 'CASHIER' ? 'blue' : 'amber'}>{m.role_value}</Chip>
              {!m.is_active && <Chip tone="gray">Inactive</Chip>}
              <button className="btn-ghost btn-sm" onClick={() => setEditing(m)}>Edit</button>
              {m.id !== user.id && m.is_active && <button className="btn-ghost btn-sm text-red-700" onClick={() => deactivate(m)}>Deactivate</button>}
            </div>
          ))}
        </div>
      )}
      {editing && <StaffModal member={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
    </div>
  )
}
