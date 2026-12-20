// Subtitle parsing, title detection and OpenSubtitles.com API client.
// OpenSubtitles REST API v1: https://opensubtitles.stoplight.io/docs/opensubtitles-api
// A free API key is required (consumer key from an opensubtitles.com account).
import { getNative, httpGetText, httpRequest } from './native'

export interface Cue { start: number; end: number; text: string }
export interface EmbeddedTrack {
  index: number
  label: string
  language: string
  format: string
  cues: Cue[]
}

const cleanText = (t: string) =>
  t
    .replace(/\{\\[^}]*\}/g, '')           // ASS override tags like {\an8}
    .replace(/<\/?[^>]+>/g, '')            // HTML/VTT tags
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\\N/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\h/g, ' ')
    .replace(/\r/g, '')
    .trim()

function tsToSec(raw: string): number {
  const s = raw.trim().replace(',', '.')
  const m = s.match(/(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?/)
  if (!m) return 0
  const h = m[1] ? +m[1] : 0
  let frac = m[4] || '0'
  if (frac.length === 2) frac = frac + '0'
  if (frac.length === 1) frac = frac + '00'
  return h * 3600 + +m[2] * 60 + +m[3] + (+frac) / 1000
}

function parseAss(text: string): Cue[] {
  const cues: Cue[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line.startsWith('Dialogue:')) continue
    const body = line.slice(9).trim()
    const parts = body.split(',')
    if (parts.length < 10) continue
    const start = tsToSec(parts[1])
    const end = tsToSec(parts[2])
    const txt = cleanText(parts.slice(9).join(','))
    if (txt) cues.push({ start, end, text: txt })
  }
  return cues.sort((a, b) => a.start - b.start)
}

function parseVtt(text: string): Cue[] {
  const cues: Cue[] = []
  const blocks = text.replace(/^\uFEFF/, '').replace(/\r/g, '').split(/\n\s*\n/)
  for (const block of blocks) {
    const lines = block.split('\n').map(l => l.trim())
    const idx = lines.findIndex(l => l.includes('-->'))
    if (idx < 0) continue
    if (lines[idx - 1]?.startsWith('NOTE')) continue
    const m = lines[idx].match(/(.+?)\s*-->\s*(\S+)/)
    if (!m) continue
    const start = tsToSec(m[1])
    const end = tsToSec(m[2])
    const txt = cleanText(lines.slice(idx + 1).join('\n'))
    if (txt) cues.push({ start, end, text: txt })
  }
  return cues.sort((a, b) => a.start - b.start)
}

function parseSrt(text: string): Cue[] {
  const cues: Cue[] = []
  const blocks = text.replace(/^\uFEFF/, '').replace(/\r/g, '').split(/\n\s*\n/)
  for (const block of blocks) {
    const lines = block.split('\n').map(l => l.trim())
    const idx = lines.findIndex(l => l.includes('-->'))
    if (idx < 0) continue
    const [a, c] = lines[idx].split('-->')
    const start = tsToSec(a)
    // Trim first: the end time starts after the arrow, so it begins with a space.
    const end = tsToSec((c || '').trim().split(/\s+/)[0] || '')
    if (!(end > start)) continue
    const txt = cleanText(lines.slice(idx + 1).join('\n'))
    if (txt) cues.push({ start, end, text: txt })
  }
  return cues.sort((a, b) => a.start - b.start)
}

/** Parse SRT, WebVTT, ASS or SSA text into cues. The format is detected from the content and file name. */
export function parseSubtitle(text: string, name = ''): Cue[] {
  text = text.replace(/^\uFEFF/, '')
  const lower = name.toLowerCase()
  const sample = text.slice(0, 4000)
  if (lower.endsWith('.ass') || lower.endsWith('.ssa') || /^\s*\[Script Info\]/im.test(sample) || /^\s*Dialogue:/m.test(sample)) {
    const ass = parseAss(text)
    if (ass.length) return ass
  }
  if (lower.endsWith('.vtt') || /^\s*WEBVTT/.test(sample)) {
    return parseVtt(text)
  }
  const srt = parseSrt(text)
  if (srt.length) return srt
  return parseVtt(text)
}

/** Detect a movie or series name from a video file name. */
export function detectMediaName(fileName: string): { title: string; season?: number; episode?: number; year?: number } {
  const original = (fileName || '').replace(/\.[^.]+$/, '')
  let base = original.replace(/[._]+/g, ' ').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim()
  let season: number | undefined
  let episode: number | undefined
  const patterns = [
    /s(\d{1,2})\s*e(\d{1,3})/i,
    /season\s*(\d{1,2})\s*episode\s*(\d{1,3})/i,
    /\b(\d{1,2})x(\d{1,3})\b/i,
  ]
  for (const re of patterns) {
    const m = base.match(re)
    if (m) { season = +m[1]; episode = +m[2]; base = base.slice(0, m.index).trim(); break }
  }
  // Drop common release tags and everything after them.
  const cut = base.search(/\b(1080p|720p|2160p|4k|480p|web[- ]?dl|webrip|bluray|blu[- ]?ray|hdrip|dvdrip|x264|x265|hevc|h\.?264|h\.?265|aac|dts|hdr|remux|proper|repack)\b/i)
  if (cut > 0) base = base.slice(0, cut).trim()
  // Use the last year-like number (1900..2029) as the release year and remove it from the title
  // when words come before it. This keeps titles like "1917" and "Blade Runner 2049" intact.
  let year: number | undefined
  const years = Array.from(base.matchAll(/\b(19\d{2}|20[0-2]\d)\b/g))
  if (years.length) {
    const last = years[years.length - 1]
    year = +last[1]
    const before = base.slice(0, last.index).replace(/[\s\-–—(]+$/g, '').trim()
    if (before.length >= 2) base = before
  }
  base = base.replace(/[-–—]+$/g, '').replace(/\s+/g, ' ').trim()
  const title = base || original.replace(/[._]+/g, ' ').trim() || (fileName || 'Video')
  return { title, season, episode, year }
}

/** Guess the subtitle language from a file name, for example Movie.en.srt or Movie.French.srt. */
export function subtitleLanguageOf(name: string): string {
  const n = (name || '').toLowerCase().replace(/\.[^.]+$/, '')
  const map: Record<string, string> = {
    en: 'English', english: 'English', eng: 'English',
    fr: 'French', french: 'French', fre: 'French',
    es: 'Spanish', spanish: 'Spanish', spa: 'Spanish',
    de: 'German', german: 'German', ger: 'German',
    it: 'Italian', italian: 'Italian', ita: 'Italian',
    pt: 'Portuguese', portuguese: 'Portuguese', por: 'Portuguese',
    ar: 'Arabic', arabic: 'Arabic', ara: 'Arabic',
    hi: 'Hindi', hindi: 'Hindi', hin: 'Hindi',
    ru: 'Russian', russian: 'Russian', rus: 'Russian',
    zh: 'Chinese', chinese: 'Chinese', chi: 'Chinese',
    ja: 'Japanese', japanese: 'Japanese', jpn: 'Japanese',
    ko: 'Korean', korean: 'Korean', kor: 'Korean',
    nl: 'Dutch', dutch: 'Dutch', tr: 'Turkish', turkish: 'Turkish',
    pl: 'Polish', polish: 'Polish', sv: 'Swedish', swedish: 'Swedish',
  }
  const tokens = n.split(/[.\-_\s]+/).filter(Boolean)
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (map[tokens[i]]) return map[tokens[i]]
  }
  const m = n.match(/\b(en|fr|es|de|it|pt|ar|hi|ru|zh|ja|ko)\b/)
  return m ? map[m[1]] || 'Unknown' : 'Unknown'
}

// ---------------------------------------------------------------------------
// Saved subtitle choice per video (persisted in localStorage)
// ---------------------------------------------------------------------------

export type SubtitleChoice =
  | { kind: 'off' }
  | { kind: 'embedded'; index: number; name?: string; language?: string }
  | { kind: 'url'; url: string; name: string; language?: string }
  | { kind: 'inline'; name: string; text: string; language?: string }

const SUB_KEY = (videoId: string) => 'playora-subtitle-choice-v1:' + videoId
const DOWNLOADED_KEY = (videoId: string) => 'playora-subtitle-downloads-v1:' + videoId

export function saveSubtitleChoice(videoId: string, choice: SubtitleChoice | null): void {
  try {
    if (!choice) localStorage.removeItem(SUB_KEY(videoId))
    else localStorage.setItem(SUB_KEY(videoId), JSON.stringify(choice))
  } catch { /* storage full */ }
}

export function loadSubtitleChoice(videoId: string): SubtitleChoice | null {
  try {
    const raw = localStorage.getItem(SUB_KEY(videoId))
    if (!raw) return null
    const v = JSON.parse(raw)
    return v && typeof v.kind === 'string' ? v as SubtitleChoice : null
  } catch { return null }
}

export interface DownloadedSubtitle { name: string; language?: string; text: string }
export function getDownloadedSubtitles(videoId: string): DownloadedSubtitle[] {
  try {
    const raw = localStorage.getItem(DOWNLOADED_KEY(videoId))
    const v = raw ? JSON.parse(raw) : []
    return Array.isArray(v) ? v.filter((x: any) => x && typeof x.text === 'string') : []
  } catch { return [] }
}
export function saveDownloadedSubtitle(videoId: string, sub: DownloadedSubtitle): DownloadedSubtitle[] {
  const list = getDownloadedSubtitles(videoId).filter(s => s.name !== sub.name)
  list.unshift({ ...sub, text: sub.text.slice(0, 400000) })
  const trimmed = list.slice(0, 4)
  try { localStorage.setItem(DOWNLOADED_KEY(videoId), JSON.stringify(trimmed)) } catch { /* ignore */ }
  return trimmed
}

// ---------------------------------------------------------------------------
// Embedded subtitle extraction through the Android bridge (MediaExtractor)
// ---------------------------------------------------------------------------

interface SubsWaiter { resolve: (tracks: EmbeddedTrack[]) => void }
const subsWaiters = new Map<string, SubsWaiter>()
let subsSeq = 0

function ensureSubsCallback() {
  const w = window as any
  if (typeof w.__playoraSubsResult !== 'function') {
    w.__playoraSubsResult = (id: string, raw: string | null) => {
      const waiter = subsWaiters.get(id)
      if (!waiter) return
      subsWaiters.delete(id)
      let tracks: EmbeddedTrack[] = []
      try {
        const v = typeof raw === 'string' ? JSON.parse(raw) : null
        if (Array.isArray(v?.tracks)) {
          tracks = v.tracks.map((t: any, i: number): EmbeddedTrack => ({
            index: typeof t.index === 'number' ? t.index : i,
            label: String(t.label || t.language || 'Subtitle ' + (i + 1)),
            language: String(t.language || ''),
            format: String(t.format || ''),
            cues: Array.isArray(t.cues) ? t.cues.filter((c: any) => c && typeof c.start === 'number' && typeof c.text === 'string')
              .map((c: any) => ({ start: +c.start, end: +c.end, text: cleanText(String(c.text)) })) : [],
          })).filter((t: EmbeddedTrack) => t.cues.length > 0)
        }
      } catch { tracks = [] }
      waiter.resolve(tracks)
    }
  }
}

/** Detect subtitle tracks embedded in the video file. Works on Android (MKV, MP4, WebM). */
export function extractEmbeddedSubtitles(url: string): Promise<EmbeddedTrack[]> {
  const n = getNative()
  if (!n || typeof n.startExtractSubtitles !== 'function' || !url) return Promise.resolve([])
  ensureSubsCallback()
  return new Promise((resolve) => {
    const id = 'sub-' + (++subsSeq) + '-' + Date.now()
    let done = false
    const finish = (tracks: EmbeddedTrack[]) => {
      if (done) return
      done = true
      window.clearTimeout(timer)
      subsWaiters.delete(id)
      resolve(tracks)
    }
    const timer = window.setTimeout(() => finish([]), 25000)
    subsWaiters.set(id, { resolve: finish })
    try { n.startExtractSubtitles!(url, id) } catch { finish([]) }
  })
}

// ---------------------------------------------------------------------------
// OpenSubtitles.com REST API v1
// ---------------------------------------------------------------------------

const OS_BASE = 'https://api.opensubtitles.com/api/v1'
const OS_UA = 'PLAYORA v4.3.0'

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English', fr: 'French', es: 'Spanish', de: 'German', pt: 'Portuguese', it: 'Italian', ar: 'Arabic',
  hi: 'Hindi', ru: 'Russian', zh: 'Chinese', ja: 'Japanese', ko: 'Korean', nl: 'Dutch', tr: 'Turkish',
  pl: 'Polish', sv: 'Swedish', da: 'Danish', fi: 'Finnish', no: 'Norwegian', cs: 'Czech', el: 'Greek',
  he: 'Hebrew', fa: 'Persian', id: 'Indonesian', ms: 'Malay', th: 'Thai', vi: 'Vietnamese', uk: 'Ukrainian',
  ro: 'Romanian', hu: 'Hungarian', bg: 'Bulgarian', sr: 'Serbian', hr: 'Croatian', sk: 'Slovak', sl: 'Slovenian',
  et: 'Estonian', lv: 'Latvian', lt: 'Lithuanian', sq: 'Albanian', bs: 'Bosnian', mk: 'Macedonian',
  'zh-cn': 'Chinese (Simplified)', 'zh-tw': 'Chinese (Traditional)', 'pt-br': 'Portuguese (Brazil)',
}

function languageLabel(code: string, fallback?: string): string {
  const key = (code || '').toLowerCase()
  if (LANGUAGE_NAMES[key]) return LANGUAGE_NAMES[key]
  if (fallback && fallback.trim()) return fallback.trim()
  return code ? code.toUpperCase() : 'Unknown'
}

export interface OnlineSubtitle {
  id: string
  fileId: number
  language: string
  languageCode: string
  release: string
  releaseName: string
  fileName: string
  downloads: number
  title: string
  year?: number
  hearingImpaired: boolean
  provider: string
  uploadDate: string
  format: string
  hashMatch: boolean
}

export interface OnlineSearchParams {
  /** Personal OpenSubtitles API key. Not needed when proxyUrl is set. */
  apiKey?: string
  /** Optional PLAYORA subtitle proxy base URL. The proxy adds the Api-Key on the server. */
  proxyUrl?: string
  query: string
  languages?: string
  season?: number
  episode?: number
  year?: number
  isSeries?: boolean
  /** OpenSubtitles movie hash (16 hex digits) and file size in bytes. */
  moviehash?: string
  moviebytesize?: number
}

const searchCache = new Map<string, { at: number; results: OnlineSubtitle[] }>()
const searchInflight = new Map<string, Promise<{ results: OnlineSubtitle[]; error?: string }>>()
const downloadCache = new Map<number, { text: string; fileName?: string }>()
const loginCache = new Map<string, { token: string; at: number }>()
const SEARCH_TTL_MS = 5 * 60 * 1000
const LOGIN_TTL_MS = 20 * 60 * 60 * 1000
const NEED_CREDENTIALS = 'OpenSubtitles needs an API key. Add a free key in Settings → Subtitles & lyrics (or set the PLAYORA subtitle proxy URL).'

function osBase(proxyUrl?: string): string {
  const p = (proxyUrl || '').trim().replace(/\/+$/, '')
  return p || OS_BASE
}

function usingProxy(proxyUrl?: string): boolean {
  return !!(proxyUrl || '').trim()
}

function osHeaders(apiKey: string | undefined, proxyUrl: string | undefined, token?: string): Record<string, string> {
  const h: Record<string, string> = { 'User-Agent': OS_UA, 'Accept': 'application/json', 'Content-Type': 'application/json' }
  // No API key is built into the app. Without a proxy the user's own key is sent from this device;
  // with a proxy the server adds the Api-Key header.
  if (!usingProxy(proxyUrl)) h['Api-Key'] = (apiKey || '').trim()
  if (token) h['Authorization'] = 'Bearer ' + token
  return h
}

function missingCredentials(apiKey?: string, proxyUrl?: string): boolean {
  return !usingProxy(proxyUrl) && !(apiKey || '').trim()
}

function osErrorMessage(status: number, body: string, fallback: string): string {
  let msg = fallback
  try { const j = JSON.parse(body); if (j && j.message) msg = String(j.message) } catch { /* ignore */ }
  if (status === 0) return msg || 'OpenSubtitles could not be reached. Check your internet connection.'
  if (status === 401 || status === 403) return 'OpenSubtitles refused the request. Check your API key, or your username and password in Settings.'
  if (status === 429) return 'OpenSubtitles rate limit reached. Wait a minute and try again.'
  return msg
}

/** Search OpenSubtitles.com. Requires an API key, or a PLAYORA proxy that adds the key on the server. */
export async function searchOpenSubtitles(p: OnlineSearchParams): Promise<{ results: OnlineSubtitle[]; error?: string }> {
  if (missingCredentials(p.apiKey, p.proxyUrl)) return { results: [], error: NEED_CREDENTIALS }
  const query = p.query.trim()
  if (!query) return { results: [], error: 'Enter a movie or series name.' }
  const base = osBase(p.proxyUrl)
  const cacheKey = [base, query.toLowerCase(), (p.languages || 'en').trim(), p.isSeries ? (p.season || 0) : 0, p.isSeries ? (p.episode || 0) : 0, p.year || 0, p.moviehash || '', p.moviebytesize || 0].join('|')
  const cached = searchCache.get(cacheKey)
  if (cached && Date.now() - cached.at < SEARCH_TTL_MS) return { results: cached.results }
  const running = searchInflight.get(cacheKey)
  if (running) return running
  const job = (async (): Promise<{ results: OnlineSubtitle[]; error?: string }> => {
    const q = new URLSearchParams()
    q.set('query', query)
    q.set('languages', (p.languages || 'en').trim())
    if (p.isSeries && p.season) q.set('season_number', String(p.season))
    if (p.isSeries && p.episode) q.set('episode_number', String(p.episode))
    if (p.isSeries && p.season && p.episode) q.set('type', 'episode')
    if (p.year) q.set('year', String(p.year))
    if (p.moviehash && p.moviebytesize) {
      q.set('moviehash', p.moviehash)
      q.set('moviebytesize', String(p.moviebytesize))
    }
    q.set('order_by', 'download_count')
    q.set('order_direction', 'desc')
    const res = await httpRequest('GET', base + '/subtitles?' + q.toString(), osHeaders(p.apiKey, p.proxyUrl))
    if (res.status < 200 || res.status >= 300) {
      return { results: [], error: osErrorMessage(res.status, res.body, res.error || 'OpenSubtitles search failed.') }
    }
    try {
      const json = JSON.parse(res.body)
      const data = Array.isArray(json && json.data) ? json.data : []
      const results: OnlineSubtitle[] = []
      for (const item of data) {
        const a = (item && item.attributes) || {}
        const file = Array.isArray(a.files) && a.files.length ? a.files[0] : null
        if (!file || !file.file_id) continue
        const fd = a.feature_details || {}
        const fileName = String(file.file_name || a.release || 'subtitle.srt')
        const langCode = String(a.language_code || a.language || '').toLowerCase()
        const releaseParts: string[] = []
        for (const part of [a.release, a.movieReleaseName, a.release_group]) {
          const s = typeof part === 'string' ? part.trim() : ''
          if (s && !releaseParts.includes(s)) releaseParts.push(s)
        }
        const ext = (fileName.match(/\.([a-z0-9]{2,4})$/i) || [])[1] || ''
        results.push({
          id: String(item.id != null ? item.id : file.file_id),
          fileId: Number(file.file_id),
          language: languageLabel(langCode, a.language),
          languageCode: langCode,
          release: releaseParts.join(' · ').slice(0, 140),
          releaseName: String(a.movieReleaseName || a.release || ''),
          fileName,
          downloads: Number(a.download_count != null ? a.download_count : 0),
          title: String(fd.title || p.query),
          year: fd.year ? Number(fd.year) : undefined,
          hearingImpaired: !!a.hearing_impaired,
          provider: 'OpenSubtitles',
          uploadDate: String(a.upload_date || ''),
          format: ext ? ext.toUpperCase() : 'SRT',
          hashMatch: !!a.moviehash_match,
        })
      }
      // Exact file-hash matches first, then the most downloaded subtitles.
      results.sort((a, b) => Number(b.hashMatch) - Number(a.hashMatch) || b.downloads - a.downloads)
      searchCache.set(cacheKey, { at: Date.now(), results })
      return { results }
    } catch {
      return { results: [], error: 'OpenSubtitles returned an unreadable answer.' }
    }
  })()
  searchInflight.set(cacheKey, job)
  try { return await job } finally { searchInflight.delete(cacheKey) }
}

async function osLogin(apiKey: string | undefined, proxyUrl: string | undefined, username: string, password: string): Promise<string | undefined> {
  if (!username.trim() || !password) return undefined
  const base = osBase(proxyUrl)
  const key = [base, username.trim()].join('|')
  const cached = loginCache.get(key)
  if (cached && Date.now() - cached.at < LOGIN_TTL_MS) return cached.token
  const res = await httpRequest('POST', base + '/login', osHeaders(apiKey, proxyUrl), JSON.stringify({ username: username.trim(), password }))
  if (res.status < 200 || res.status >= 300) return undefined
  try {
    const j = JSON.parse(res.body)
    const token = j && j.token
    if (typeof token === 'string' && token) {
      loginCache.set(key, { token, at: Date.now() })
      return token
    }
    return undefined
  } catch { return undefined }
}

/** Download one subtitle file from OpenSubtitles and return its text (SRT, ASS, SSA, VTT...). */
export async function downloadOpenSubtitle(opts: {
  apiKey?: string; proxyUrl?: string; username?: string; password?: string; fileId: number
}): Promise<{ text?: string; fileName?: string; error?: string }> {
  if (missingCredentials(opts.apiKey, opts.proxyUrl)) return { error: NEED_CREDENTIALS }
  const cached = downloadCache.get(opts.fileId)
  if (cached) return { text: cached.text, fileName: cached.fileName }
  const base = osBase(opts.proxyUrl)
  const token = opts.username && opts.password ? await osLogin(opts.apiKey, opts.proxyUrl, opts.username, opts.password) : undefined
  const res = await httpRequest('POST', base + '/download', osHeaders(opts.apiKey, opts.proxyUrl, token), JSON.stringify({ file_id: opts.fileId }))
  if (res.status < 200 || res.status >= 300) {
    let msg = res.error || 'OpenSubtitles download failed.'
    try { const j = JSON.parse(res.body); if (j && j.message) msg = String(j.message) } catch { /* ignore */ }
    if (res.status === 406) msg = 'This subtitle cannot be downloaded now. Try another result, or check your daily download limit.'
    if (res.status === 407) msg = 'OpenSubtitles download limit reached. Try again later or use another result.'
    if (res.status === 401 || res.status === 403) msg = 'OpenSubtitles needs a logged-in account for this download. Add your username and password in Settings.'
    if (res.status === 429) msg = 'OpenSubtitles rate limit reached. Wait a minute and try again.'
    return { error: msg }
  }
  let link = ''
  let fileName = ''
  try {
    const j = JSON.parse(res.body)
    link = String((j && j.link) || '')
    fileName = String((j && (j.file_name || j.fileName)) || '')
  } catch { /* ignore */ }
  if (!link) return { error: 'OpenSubtitles did not return a download link.' }
  const file = await httpRequest('GET', link, { 'User-Agent': OS_UA })
  if (file.status < 200 || file.status >= 300 || !file.body) {
    return { error: 'The subtitle file could not be downloaded.' }
  }
  if (file.body.length > 3000000) return { error: 'The subtitle file is too large.' }
  const got = { text: file.body, fileName: fileName || undefined }
  if (downloadCache.size >= 8) downloadCache.clear()
  downloadCache.set(opts.fileId, got)
  return got
}

/** Fetch a remote subtitle URL (for example a sidecar subtitle or a saved link) as text. */
export async function fetchSubtitleText(url: string): Promise<string> {
  if (!url) return ''
  if (url.startsWith('blob:') || url.startsWith('data:')) {
    try { const r = await fetch(url); return await r.text() } catch { return '' }
  }
  return httpGetText(url)
}
