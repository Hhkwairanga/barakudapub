import React, { useEffect, useState } from 'react'
import { hasPendingWrites } from '../lib/api'

// Older deployments pick up this watcher on their first refresh. Subsequent
// deployments reload open tabs automatically without interrupting a submitted sale.
export default function ReleaseWatcher() {
  const [waiting, setWaiting] = useState(false)
  useEffect(() => {
    if (!import.meta.env.PROD) return
    let disposed = false, checking = false, target = null, timer, controller
    const reloadWhenReady = () => {
      if (disposed || !target) return
      if (hasPendingWrites() || document.querySelector('[role="dialog"], [aria-label="Your order"]')) {
        setWaiting(true)
        timer = window.setTimeout(reloadWhenReady, 2000)
        return
      }
      // Avoid refresh loops if an intermediary briefly serves stale HTML.
      try {
        if (sessionStorage.getItem('barakuda-reload-target') === target) {
          setWaiting(true)
          return
        }
        sessionStorage.setItem('barakuda-reload-target', target)
      } catch {}
      window.location.reload()
    }
    const check = async () => {
      if (disposed || checking || target || document.visibilityState === 'hidden') return
      checking = true
      controller = new AbortController()
      const timeout = window.setTimeout(() => controller.abort(), 10000)
      try {
        const response = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store', signal: controller.signal })
        if (!response.ok) return
        const data = await response.json()
        if (typeof data.version === 'string' && data.version && data.version !== __APP_VERSION__) {
          target = data.version
          timer = window.setTimeout(reloadWhenReady, 1000)
        }
      } catch { /* Offline or a release in progress: retry on the next check. */ }
      finally { window.clearTimeout(timeout); checking = false }
    }
    check()
    const interval = window.setInterval(check, 30000)
    window.addEventListener('focus', check)
    window.addEventListener('online', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      disposed = true
      controller?.abort()
      window.clearTimeout(timer)
      window.clearInterval(interval)
      window.removeEventListener('focus', check)
      window.removeEventListener('online', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  return waiting ? <div role="status" className="fixed inset-x-0 top-0 z-[100] bg-ink px-4 py-3 text-center text-sm text-paper shadow-lg">A new version is ready. Finish or close your open form to refresh automatically. <button className="ml-2 underline" onClick={() => { if (!hasPendingWrites()) window.location.reload() }}>Refresh now</button></div> : null
}
