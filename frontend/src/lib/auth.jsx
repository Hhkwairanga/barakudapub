import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api, tokenStore } from './api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(Boolean(tokenStore.get()))

  useEffect(() => {
    if (!tokenStore.get()) return
    api('auth/me/').then(setUser).catch(() => { tokenStore.set(null); setUser(null) }).finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    const onOut = () => setUser(null)
    window.addEventListener('barakuda:logged-out', onOut)
    return () => window.removeEventListener('barakuda:logged-out', onOut)
  }, [])

  const login = useCallback(async (username, password) => {
    const data = await api('auth/login/', { method: 'POST', body: { username, password }, auth: false })
    tokenStore.set(data.token)
    setUser(data.user)
    return data.user
  }, [])

  const logout = useCallback(async () => {
    try { await api('auth/logout/', { method: 'POST' }) } catch {}
    tokenStore.set(null)
    setUser(null)
  }, [])

  const role = user?.role_value
  return (
    <AuthContext.Provider value={{ user, role, loading, login, logout, isAdmin: role === 'ADMIN', isCashier: role === 'ADMIN' || role === 'CASHIER' }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
