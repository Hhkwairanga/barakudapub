import React, { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../lib/auth'
import { Field, Spinner } from '../../components/ui'

export default function Login() {
  const { user, login } = useAuth()
  const nav = useNavigate()
  const loc = useLocation()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (user) return <Navigate to="/staff" replace />

  const submit = async (e) => {
    e.preventDefault()
    const fd = new FormData(e.target)
    setBusy(true)
    setError('')
    try {
      await login(fd.get('username'), fd.get('password'))
      nav(loc.state?.from?.pathname || '/staff', { replace: true })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  return (
    <div className="grid min-h-screen place-items-center bg-[radial-gradient(60rem_30rem_at_20%_-10%,rgb(189_75_43/0.15),transparent)] px-4">
      <main className="card w-full max-w-sm p-8">
        <Link to="/"><img src="/logo.png" alt="Barakuda Pub" className="mx-auto h-14 rounded" /></Link>
        <h1 className="mt-6 text-center font-serif text-2xl font-semibold">Staff sign in</h1>
        <p className="mt-1 text-center text-sm text-muted">Orders, sales, menu and inventory</p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
          <Field label="Username" id="u"><input id="u" name="username" className="input" autoComplete="username" required /></Field>
          <Field label="Password" id="p"><input id="p" name="password" type="password" className="input" autoComplete="current-password" required /></Field>
          <button className="btn-primary w-full py-3" disabled={busy}>{busy && <Spinner />}{busy ? 'Signing in...' : 'Sign in'}</button>
        </form>
      </main>
    </div>
  )
}
