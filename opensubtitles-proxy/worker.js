// PLAYORA OpenSubtitles proxy.
// Runs as a Freebuff Site (Cloudflare Worker). The OpenSubtitles API key lives only in the
// Worker secret OPENSUBTITLES_API_KEY. The phone app calls this proxy; it never sees the key.
//
// Routes:
//   GET  /health                 -> { ok, keyConfigured, service }
//   GET  /subtitles?...          -> OpenSubtitles /api/v1/subtitles (same query string)
//   POST /login  {username,password} -> OpenSubtitles /api/v1/login (returns token)
//   POST /download {file_id}     -> OpenSubtitles /api/v1/download (returns link, quota)
//   POST /subtitle {file_id, username?, password?} -> downloads the file server-side and
//        returns { text, fileName, remaining, requests, message, reset_time_utc }.
//        The app uses this route so the WebView never fetches a third-party download link.

const UPSTREAM = 'https://api.opensubtitles.com/api/v1'
const USER_AGENT = 'PLAYORA v4.5.0'
const MAX_BODY_BYTES = 16 * 1024
const MAX_SUBTITLE_BYTES = 3 * 1024 * 1024

const SEARCH_PARAMS = [
  'query', 'languages', 'season_number', 'episode_number', 'type', 'year',
  'moviehash', 'moviebytesize', 'order_by', 'order_direction', 'page', 'per_page',
  'imdb_id', 'tmdb_id', 'parent_imdb_id', 'parent_tmdb_id', 'anime',
]

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
}

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  })
}

function textResponse(text, status, extra = {}) {
  return new Response(text, {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  })
}

async function readJsonBody(request) {
  const raw = await request.text()
  if (raw.length > MAX_BODY_BYTES) throw new Error('Request body is too large.')
  if (!raw) return {}
  return JSON.parse(raw)
}

async function upstreamFetch(path, init, apiKey) {
  return fetch(UPSTREAM + path, {
    ...init,
    redirect: 'follow',
    headers: {
      'Api-Key': apiKey,
      'User-Agent': USER_AGENT,
      'Accept': 'application/json',
      ...(init && init.headers ? init.headers : {}),
    },
  })
}

async function readJsonOrText(response) {
  const raw = await response.text()
  try { return { raw, data: JSON.parse(raw) } } catch { return { raw, data: null } }
}

async function handleLogin(request, apiKey) {
  let body
  try { body = await readJsonBody(request) } catch { return json({ message: 'Invalid request body.' }, 400) }
  const username = typeof body.username === 'string' ? body.username.trim() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  if (!username || !password) return json({ message: 'Enter your OpenSubtitles username and password.' }, 400)
  const res = await upstreamFetch('/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  }, apiKey)
  const { raw, data } = await readJsonOrText(res)
  if (!res.ok || !data || !data.token) {
    const status = res.status === 401 || res.status === 403 ? res.status : 401
    return json({ message: (data && data.message) || 'OpenSubtitles login failed. Check your username and password.' }, status)
  }
  // Only the short-lived login token goes back to the caller. Never return credentials.
  return json({ token: data.token, user: data.user || null, base_url: data.base_url || null })
}

async function requestDownload(fileId, token, apiKey) {
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers['Authorization'] = 'Bearer ' + token
  return upstreamFetch('/download', {
    method: 'POST',
    headers,
    body: JSON.stringify({ file_id: Number(fileId) }),
  }, apiKey)
}

async function handleDownload(request, apiKey) {
  let body
  try { body = await readJsonBody(request) } catch { return json({ message: 'Invalid request body.' }, 400) }
  const fileId = Number(body.file_id || body.fileId)
  if (!Number.isFinite(fileId) || fileId <= 0) return json({ message: 'Missing subtitle file id.' }, 400)
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim() || null
  const res = await requestDownload(fileId, token, apiKey)
  const { raw, data } = await readJsonOrText(res)
  if (!res.ok || !data) return textResponse(raw || JSON.stringify({ message: 'OpenSubtitles download failed.' }), res.status || 502)
  return json({
    link: data.link || '',
    file_name: data.file_name || data.fileName || '',
    remaining: data.remaining,
    requests: data.requests,
    message: data.message || '',
    reset_time_utc: data.reset_time_utc || '',
  })
}

async function handleSubtitle(request, apiKey) {
  let body
  try { body = await readJsonBody(request) } catch { return json({ message: 'Invalid request body.' }, 400) }
  const fileId = Number(body.file_id || body.fileId)
  if (!Number.isFinite(fileId) || fileId <= 0) return json({ message: 'Missing subtitle file id.' }, 400)

  let token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim() || ''
  const username = typeof body.username === 'string' ? body.username.trim() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  if (!token && username && password) {
    const login = await upstreamFetch('/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    }, apiKey)
    const parsed = await readJsonOrText(login)
    if (login.ok && parsed.data && parsed.data.token) {
      token = parsed.data.token
    } else {
      const message = (parsed.data && parsed.data.message) || ''
      const wrongAccount = login.status === 401 || login.status === 403 || /password|username|login|credential/i.test(message)
      if (wrongAccount) {
        return json({
          code: 'login_failed',
          message: 'OpenSubtitles did not accept your username or password.',
        }, 401)
      }
      // Other login problems (rate limit, server error): continue without the account.
    }
  }

  const res = await requestDownload(fileId, token, apiKey)
  const { raw, data } = await readJsonOrText(res)
  if (!res.ok || !data) {
    return textResponse(raw || JSON.stringify({ message: 'OpenSubtitles download failed.' }), res.status || 502)
  }
  const link = String(data.link || '')
  if (!link) return json({ message: 'OpenSubtitles did not return a download link.' }, 502)

  let host = ''
  try { host = new URL(link).hostname.toLowerCase() } catch { /* handled below */ }
  const allowedHost = host === 'opensubtitles.com' || host.endsWith('.opensubtitles.com') || host === 'opensubtitles.org' || host.endsWith('.opensubtitles.org')
  if (!/^https:\/\//i.test(link) || !allowedHost) return json({ message: 'The download link was not from OpenSubtitles.' }, 502)

  const fileRes = await fetch(link, { headers: { 'User-Agent': USER_AGENT }, redirect: 'follow' })
  if (!fileRes.ok) {
    return json({ message: 'The subtitle file could not be downloaded from OpenSubtitles (HTTP ' + fileRes.status + ').' }, 502)
  }
  const text = await fileRes.text()
  if (text.length > MAX_SUBTITLE_BYTES) return json({ message: 'The subtitle file is too large.' }, 413)
  if (!text.trim()) return json({ message: 'OpenSubtitles returned an empty subtitle file.' }, 502)

  return json({
    text,
    fileName: data.file_name || data.fileName || '',
    remaining: data.remaining,
    requests: data.requests,
    message: data.message || '',
    reset_time_utc: data.reset_time_utc || '',
  })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })

    const path = url.pathname.replace(/^\/opensubtitles(?=\/|$)/, '') || '/'

    if (request.method === 'GET' && (path === '/' || path === '/health')) {
      return json({
        ok: true,
        service: 'PLAYORA OpenSubtitles proxy',
        keyConfigured: !!(env && env.OPENSUBTITLES_API_KEY),
        version: USER_AGENT,
      })
    }

    const apiKey = env && env.OPENSUBTITLES_API_KEY
    if (!apiKey) {
      return json({
        message: 'Online subtitle search is not configured. The PLAYORA subtitle proxy is missing its OpenSubtitles API key.',
        code: 'server_not_configured',
      }, 503)
    }

    try {
      if (request.method === 'GET' && path === '/subtitles') {
        const target = new URL(UPSTREAM + '/subtitles')
        for (const key of SEARCH_PARAMS) {
          if (url.searchParams.has(key)) target.searchParams.set(key, url.searchParams.get(key))
        }
        const res = await upstreamFetch('/subtitles' + target.search, {}, apiKey)
        const raw = await res.text()
        return textResponse(raw, res.status, { 'X-Playora-Upstream-Status': String(res.status) })
      }
      if (request.method === 'POST' && path === '/login') return await handleLogin(request, apiKey)
      if (request.method === 'POST' && path === '/download') return await handleDownload(request, apiKey)
      if (request.method === 'POST' && path === '/subtitle') return await handleSubtitle(request, apiKey)
      return json({ message: 'Not found.' }, 404)
    } catch (error) {
      return json({
        message: 'The PLAYORA subtitle proxy could not reach OpenSubtitles. Check your internet connection and try again.',
        code: 'upstream_unreachable',
        detail: error && error.message ? String(error.message).slice(0, 180) : '',
      }, 502)
    }
  },
}
