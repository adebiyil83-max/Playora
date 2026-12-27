// Small HTTP helper. Uses the native Android bridge when present (no CORS limits),
// otherwise the browser fetch API.
import { hasNative } from './native'

export interface HttpResult { ok: boolean; status: number; text: string }

let seq = 0
const waiters = new Map<string, (status: number, body: string) => void>()

export async function httpRequest(opts: { method?: string; url: string; headers?: Record<string, string>; body?: string }): Promise<HttpResult> {
  const method = (opts.method || 'GET').toUpperCase()
  const headers = opts.headers || {}
  if (hasNative('startHttpRequest')) {
    const w = window as any
    const n = w.PlayoraNative
    if (typeof w.__playoraHttpResult !== 'function') {
      w.__playoraHttpResult = (id: string, status: number, body: string | null) => {
        const fn = waiters.get(id)
        if (fn) { waiters.delete(id); fn(Number(status) || 0, typeof body === 'string' ? body : '') }
      }
    }
    return new Promise<HttpResult>((resolve) => {
      const id = 'http-' + (++seq) + '-' + Date.now()
      let settled = false
      const finish = (status: number, body: string) => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        waiters.delete(id)
        resolve({ ok: status >= 200 && status < 300, status, text: body })
      }
      const timer = window.setTimeout(() => finish(0, ''), 45000)
      waiters.set(id, finish)
      try {
        n.startHttpRequest(id, method, opts.url, JSON.stringify(headers), opts.body || '')
      } catch {
        finish(0, '')
      }
    })
  }
  try {
    const res = await fetch(opts.url, { method, headers, body: opts.body })
    const text = await res.text()
    return { ok: res.ok, status: res.status, text }
  } catch {
    return { ok: false, status: 0, text: '' }
  }
}
