// Subtitle parsing, title detection and OpenSubtitles.com API client.
// OpenSubtitles REST API v1: https://opensubtitles.stoplight.io/docs/opensubtitles-api
// Requests go through the PLAYORA subtitle proxy. The OpenSubtitles Api-Key lives only on
// that server (Worker secret) and is never stored in the app or the APK.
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

const OS_UA = 'PLAYORA v4.5.0'
/** Public PLAYORA subtitle proxy. It adds the OpenSubtitles Api-Key on the server. */
export const DEFAULT_SUBTITLE_PROXY_URL = 'https://playora-subtitles-proxy-g8xetw-preview.freebuff.site'
export const SUBTITLE_LANGUAGES: { code: string; label: string }[] = [
  { code: 'en', label: 'English' }, { code: 'fr', label: 'French' }, { code: 'es', label: 'Spanish' },
  { code: 'de', label: 'German' }, { code: 'pt', label: 'Portuguese' }, { code: 'it', label: 'Italian' },
  { code: 'ar', label: 'Arabic' }, { code: 'hi', label: 'Hindi' }, { code: 'ru', label: 'Russian' },
  { code: 'zh', label: 'Chinese' }, { code: 'ja', label: 'Japanese' }, { code: 'ko', label: 'Korean' },
  { code: 'nl', label: 'Dutch' }, { code: 'tr', label: 'Turkish' }, { code: 'pl', label: 'Polish' },
  { code: 'sv', label: 'Swedish' }, { code: 'id', label: 'Indonesian' }, { code: 'vi', label: 'Vietnamese' },
  { code: 'uk', label: 'Ukrainian' }, { code: 'ro', label: 'Romanian' }, { code: 'el', label: 'Greek' },
  { code: 'he', label: 'Hebrew' }, { code: 'cs', label: 'Czech' }, { code: 'da', label: 'Danish' },
  { code: 'fi', label: 'Finnish' }, { code: 'no', label: 'Norwegian' }, { code: 'hu', label: 'Hungarian' },
]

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
  /** Optional override for the PLAYORA subtitle proxy base URL. */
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
const SEARCH_TTL_MS = 5 * 60 * 1000

type OsContext = 'search' | 'download' | 'login' | 'proxy'

/** The app always talks to a proxy. The OpenSubtitles Api-Key is added on the server. */
export function osBase(proxyUrl?: string): string {
  const p = (proxyUrl || '').trim().replace(/\/+$/, '')
  return p || DEFAULT_SUBTITLE_PROXY_URL
}

function osHeaders(token?: string): Record<string, string> {
  const h: Record<string, string> = { 'User-Agent': OS_UA, 'Accept': 'application/json', 'Content-Type': 'application/json' }
  if (token) h['Authorization'] = 'Bearer ' + token
  return h
}

function osErrorMessage(status: number, body: string, fallback: string, context: OsContext = 'search'): string {
  let msg = fallback
  let code = ''
  try {
    const j = JSON.parse(body)
    if (j && j.message) msg = String(j.message)
    if (j && j.code) code = String(j.code)
  } catch { /* ignore */ }
  if (code === 'login_failed' || code === 'server_not_configured') {
    if (code === 'login_failed') return 'OpenSubtitles did not accept your username or password. Check your account details in Settings → Subtitles & lyrics.'
    return 'The subtitle server is not configured for OpenSubtitles yet.'
  }
  if (status === 0) return msg || 'OpenSubtitles could not be reached. Check your internet connection and try again.'
  if (status === 503) return 'Online subtitle search is not set up on the subtitle server yet.'
  if (status === 429) return 'OpenSubtitles rate limit reached. Wait a minute and try again.'
  if (status === 407) return 'OpenSubtitles download limit reached. Wait for the daily quota to reset, or connect your OpenSubtitles account in Settings → Subtitles & lyrics.'
  if (status === 406) return 'OpenSubtitles could not give a download link for this subtitle. Try another result.'
  if (status === 401 || status === 403) {
    if (context === 'login') return 'OpenSubtitles did not accept your username or password. Check your account details in Settings → Subtitles & lyrics.'
    if (context === 'download') return 'OpenSubtitles needs a logged-in account for this download. Connect your OpenSubtitles account in Settings → Subtitles & lyrics, or choose another result.'
    return 'OpenSubtitles refused the request. The subtitle server key may be invalid or has no access.'
  }
  return msg
}

/** Check that the PLAYORA subtitle proxy is online and has its OpenSubtitles key. */
export async function checkSubtitleProxy(proxyUrl?: string): Promise<{ ok: boolean; keyConfigured: boolean; error?: string }> {
  const base = osBase(proxyUrl)
  const res = await httpRequest('GET', base + '/health', { 'Accept': 'application/json' })
  if (res.status < 200 || res.status >= 300) {
    return { ok: false, keyConfigured: false, error: res.error || 'The subtitle server is not available. Check your internet connection.' }
  }
  let j: any = null
  try { j = JSON.parse(res.body) } catch { /* ignore */ }
  if (!j || !j.ok) return { ok: false, keyConfigured: false, error: 'The subtitle server sent an unexpected answer.' }
  if (!j.keyConfigured) return { ok: false, keyConfigured: false, error: 'The subtitle server has no OpenSubtitles API key yet.' }
  return { ok: true, keyConfigured: true }
}

/** Search OpenSubtitles.com through the PLAYORA subtitle proxy. */
export async function searchOpenSubtitles(p: OnlineSearchParams): Promise<{ results: OnlineSubtitle[]; error?: string }> {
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
    q.set('per_page', '25')
    const res = await httpRequest('GET', base + '/subtitles?' + q.toString(), osHeaders())
    if (res.status < 200 || res.status >= 300) {
      return { results: [], error: osErrorMessage(res.status, res.body, res.error || 'OpenSubtitles search failed.', 'search') }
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

/**
 * Download one subtitle file through the PLAYORA subtitle proxy and return its text.
 * The proxy calls OpenSubtitles /download, fetches the temporary file link, and sends back
 * the subtitle text. The optional OpenSubtitles account is used for the account quota; it
 * is sent only in this request and is never stored on the proxy.
 */
export async function downloadOpenSubtitle(opts: {
  proxyUrl?: string; username?: string; password?: string; fileId: number
}): Promise<{ text?: string; fileName?: string; remaining?: number; message?: string; error?: string }> {
  const cached = downloadCache.get(opts.fileId)
  if (cached) return { text: cached.text, fileName: cached.fileName }
  const base = osBase(opts.proxyUrl)
  const username = (opts.username || '').trim()
  const password = opts.password || ''
  const payload: Record<string, unknown> = { file_id: opts.fileId }
  if (username && password) { payload.username = username; payload.password = password }
  const res = await httpRequest('POST', base + '/subtitle', osHeaders(), JSON.stringify(payload))
  if (res.status < 200 || res.status >= 300) {
    let context: OsContext = 'download'
    try {
      const j = JSON.parse(res.body)
      if (j && j.code === 'login_failed') context = 'login'
    } catch { /* ignore */ }
    return { error: osErrorMessage(res.status, res.body, res.error || 'OpenSubtitles download failed.', context) }
  }
  let j: any = null
  try { j = JSON.parse(res.body) } catch { /* ignore */ }
  const text = j && typeof j.text === 'string' ? j.text : ''
  if (!text) return { error: 'OpenSubtitles did not return subtitle text.' }
  if (text.length > 3000000) return { error: 'The subtitle file is too large.' }
  const got = {
    text,
    fileName: j.fileName ? String(j.fileName) : undefined,
    remaining: typeof j.remaining === 'number' ? j.remaining : undefined,
    message: j.message ? String(j.message) : undefined,
  }
  if (downloadCache.size >= 8) downloadCache.clear()
  downloadCache.set(opts.fileId, { text: got.text, fileName: got.fileName })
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
