const TOKEN_KEY = 'barakuda-staff-token'

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY)),
}

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message)
    this.status = status
    this.data = data
  }
  /** Field errors from DRF: { field: 'message' } */
  get fields() {
    const out = {}
    if (this.data && typeof this.data === 'object' && !Array.isArray(this.data)) {
      for (const [k, v] of Object.entries(this.data)) out[k] = Array.isArray(v) ? v.join(' ') : String(v)
    }
    return out
  }
}

function messageFrom(data, status) {
  if (!data) return status >= 500 ? 'The server had a problem. Please try again.' : 'Request failed.'
  if (typeof data === 'string') return data
  if (data.detail) return data.detail
  const first = Object.entries(data)[0]
  if (first) {
    const [k, v] = first
    const msg = Array.isArray(v) ? v.join(' ') : typeof v === 'object' ? JSON.stringify(v) : String(v)
    return k === 'non_field_errors' || k === 'items' ? msg : msg
  }
  return 'Request failed.'
}

async function apiRequest(path, { method = 'GET', body, params, auth = true, raw = false } = {}) {
  const url = new URL(`/api/${path.replace(/^\//, '')}`, window.location.origin)
  if (params) Object.entries(params).forEach(([k, v]) => { if (v !== '' && v != null) url.searchParams.set(k, v) })
  const headers = {}
  const token = auth ? tokenStore.get() : null
  if (token) headers.Authorization = `Token ${token}`
  let payload = body
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }
  let resp
  try {
    resp = await fetch(url, { method, headers, body: payload })
  } catch {
    throw new ApiError('Network error. Check your connection and try again.', 0, null)
  }
  if (resp.status === 401 && token) {
    tokenStore.set(null)
    window.dispatchEvent(new Event('barakuda:logged-out'))
  }
  if (raw && resp.ok) return resp
  if (resp.status === 204) return null
  const isJson = (resp.headers.get('content-type') || '').includes('application/json')
  const data = isJson ? await resp.json().catch(() => null) : null
  if (!resp.ok) throw new ApiError(messageFrom(data, resp.status), resp.status, data)
  return data
}

export async function download(path, params, fallback = 'download.csv') {
  const resp = await api(path, { params, raw: true })
  const cd = resp.headers.get('content-disposition') || ''
  const name = /filename="?([^";]+)"?/.exec(cd)?.[1] || fallback
  const blob = await resp.blob()
  const href = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href, download: name })
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(href), 1000)
}

export const results = (data) => (Array.isArray(data) ? data : data?.results || [])

let pendingWrites = 0
export const hasPendingWrites = () => pendingWrites > 0
export async function api(path, options = {}) {
  const writing = !['GET', 'HEAD'].includes((options.method || 'GET').toUpperCase())
  if (writing) pendingWrites++
  try { return await apiRequest(path, options) }
  finally { if (writing) pendingWrites-- }
}
