// Online subtitle search and download through the OpenSubtitles REST API.
// API docs: https://opensubtitles.stoplight.io/docs/opensubtitles-api
// The user needs a free OpenSubtitles.com account and an API key (consumer key).
// The key, and optionally the account name and password (needed to download), are
// stored on this device in PLAYORA settings. Nothing is sent anywhere else.
import { useStore } from '../store'
import { httpRequest } from './http'
import { parseMediaName, languageLabel } from './subtitles'

const API = 'https://api.opensubtitles.com/api/v1'
const USER_AGENT = 'PLAYORA v4.2.0'

export const SUBTITLE_LANGUAGES: { code: string; name: string }[] = [
  { code: 'en', name: 'English' }, { code: 'es', name: 'Spanish' }, { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' }, { code: 'it', name: 'Italian' }, { code: 'pt', name: 'Portuguese' },
  { code: 'ar', name: 'Arabic' }, { code: 'ru', name: 'Russian' }, { code: 'hi', name: 'Hindi' },
  { code: 'zh', name: 'Chinese' }, { code: 'ja', name: 'Japanese' }, { code: 'ko', name: 'Korean' },
  { code: 'tr', name: 'Turkish' }, { code: 'nl', name: 'Dutch' }, { code: 'pl', name: 'Polish' },
  { code: 'id', name: 'Indonesian' }, { code: 'fa', name: 'Persian' }, { code: 'ur', name: 'Urdu' },
  { code: 'sv', name: 'Swedish' }, { code: 'el', name: 'Greek' }, { code: 'he', name: 'Hebrew' },
  { code: 'uk', name: 'Ukrainian' }, { code: 'ro', name: 'Romanian' }, { code: 'vi', name: 'Vietnamese' },
  { code: 'th', name: 'Thai' }, { code: 'ta', name: 'Tamil' }, { code: 'te', name: 'Telugu' },
]

export interface SubtitleSearchResult {
  fileId: number
  language: string
  languageName: string
  release: string
  title: string
  year?: number
  season?: number
  episode?: number
  downloads: number
  format: string
}

export class SubtitleProviderError extends Error {
  code: 'no_key' | 'auth' | 'network' | 'quota' | 'other'
  constructor(code: SubtitleProviderError['code'], message: string) { super(message); this.code = code }
}

function getCreds() {
  const s = useStore.getState().settings
  return {
    key: (s.openSubtitlesKey || '').trim(),
    user: (s.openSubtitlesUser || '').trim(),
    pass: s.openSubtitlesPass || '',
  }
}

export function hasSubtitleProviderKey(): boolean {
  return !!getCreds().key
}

export function detectQueryFromFileName(fileName: string) {
  const p = parseMediaName(fileName)
  const isSeries = p.season !== undefined && p.episode !== undefined
  return { ...p, isSeries, query: p.title }
}

/** Search OpenSubtitles for subtitles that match a movie or episode. */
export async function searchOnlineSubtitles(opts: { fileName?: string; title?: string; season?: number; episode?: number; year?: number; language?: string }): Promise<SubtitleSearchResult[]> {
  const { key } = getCreds()
  if (!key) {
    throw new SubtitleProviderError('no_key', 'Online subtitle search needs a free OpenSubtitles API key. Add it in Settings → Subtitles & lyrics, then try again.')
  }
  const detected = opts.fileName ? detectQueryFromFileName(opts.fileName) : { title: '', season: undefined, episode: undefined, year: undefined, isSeries: false, query: '' }
  const query = (opts.title || detected.title || '').trim()
  if (!query) throw new SubtitleProviderError('other', 'Enter a movie or episode name to search.')
  const season = opts.season ?? detected.season
  const episode = opts.episode ?? detected.episode
  const year = opts.year ?? detected.year
  const params: string[] = ['query=' + encodeURIComponent(query)]
  if (opts.language) params.push('languages=' + encodeURIComponent(opts.language))
  if (season !== undefined) params.push('season_number=' + season)
  if (episode !== undefined) params.push('episode_number=' + episode)
  if (year !== undefined) params.push('year=' + year)
  const headers: Record<string, string> = { 'Api-Key': key, 'User-Agent': USER_AGENT, 'Accept': 'application/json' }
  const res = await httpRequest({ url: API + '/subtitles?' + params.join('&'), headers })
  if (res.status === 0) throw new SubtitleProviderError('network', 'No internet connection. Check your network and try again.')
  if (res.status === 401 || res.status === 403) throw new SubtitleProviderError('auth', 'OpenSubtitles refused the API key. Check the key in Settings → Subtitles & lyrics.')
  if (res.status === 429) throw new SubtitleProviderError('quota', 'OpenSubtitles rate limit reached. Wait a moment and try again.')
  if (!res.ok) throw new SubtitleProviderError('other', 'OpenSubtitles search failed (HTTP ' + res.status + ').')
  let json: any
  try { json = JSON.parse(res.text) } catch { throw new SubtitleProviderError('other', 'OpenSubtitles returned an unexpected answer.') }
  const data = Array.isArray(json?.data) ? json.data : []
  const out: SubtitleSearchResult[] = []
  for (const row of data) {
    const a = row?.attributes || {}
    const files = Array.isArray(a.files) ? a.files : []
    const fileId = Number(files[0]?.file_id)
    if (!fileId) continue
    const fd = a.feature_details || {}
    const lang = String(a.language || '').toLowerCase()
    const releases = Array.isArray(a.release) ? a.release : []
    out.push({
      fileId,
      language: lang,
      languageName: languageLabel(lang),
      release: String(a.release || releases[0] || a.release_group || 'Subtitle'),
      title: String(fd.title || fd.movie_name || query),
      year: fd.year ? Number(fd.year) : undefined,
      season: fd.season_number ? Number(fd.season_number) : undefined,
      episode: fd.episode_number ? Number(fd.episode_number) : undefined,
      downloads: Number(a.download_count || 0),
      format: String(files[0]?.file_name || '').split('.').pop()?.toUpperCase() || 'SRT',
    })
  }
  return out
}

let cachedToken = ''
let cachedTokenFor = ''

async function loginForDownload(): Promise<string> {
  const { key, user, pass } = getCreds()
  if (!user || !pass) {
    throw new SubtitleProviderError('auth', 'Downloading subtitles needs your OpenSubtitles account name and password. Add them in Settings → Subtitles & lyrics. (Search works with the API key alone.)')
  }
  const stamp = key + '|' + user
  if (cachedToken && cachedTokenFor === stamp) return cachedToken
  const res = await httpRequest({
    method: 'POST',
    url: API + '/login',
    headers: { 'Api-Key': key, 'User-Agent': USER_AGENT, 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ username: user, password: pass }),
  })
  if (res.status === 0) throw new SubtitleProviderError('network', 'No internet connection. Check your network and try again.')
  if (!res.ok) {
    let msg = ''
    try { msg = JSON.parse(res.text)?.message || '' } catch { /* ignore */ }
    throw new SubtitleProviderError('auth', 'OpenSubtitles login failed' + (msg ? ': ' + msg : '. Check your account name and password in Settings.'))
  }
  let token = ''
  try { token = String(JSON.parse(res.text)?.token || '') } catch { /* ignore */ }
  if (!token) throw new SubtitleProviderError('auth', 'OpenSubtitles did not return a login token.')
  cachedToken = token
  cachedTokenFor = stamp
  return token
}

/** Downloads a subtitle file (as text) for a search result. */
export async function downloadSubtitle(fileId: number): Promise<{ text: string; fileName: string }> {
  const { key } = getCreds()
  if (!key) throw new SubtitleProviderError('no_key', 'Add your OpenSubtitles API key in Settings → Subtitles & lyrics first.')
  const token = await loginForDownload()
  const res = await httpRequest({
    method: 'POST',
    url: API + '/download',
    headers: { 'Api-Key': key, 'Authorization': 'Bearer ' + token, 'User-Agent': USER_AGENT, 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ file_id: fileId }),
  })
  if (res.status === 0) throw new SubtitleProviderError('network', 'No internet connection. Check your network and try again.')
  if (res.status === 401 || res.status === 403) throw new SubtitleProviderError('auth', 'OpenSubtitles did not allow the download. Check your account details and daily download limits.')
  if (res.status === 406) throw new SubtitleProviderError('quota', 'OpenSubtitles download limit reached for today. Try again tomorrow or choose another subtitle.')
  if (!res.ok) throw new SubtitleProviderError('other', 'OpenSubtitles download failed (HTTP ' + res.status + ').')
  let link = '', fileName = 'subtitle.srt'
  try {
    const j = JSON.parse(res.text)
    link = String(j?.link || '')
    fileName = String(j?.file_name || fileName)
  } catch { /* ignore */ }
  if (!link) throw new SubtitleProviderError('other', 'OpenSubtitles did not return a download link.')
  const fileRes = await httpRequest({ url: link, headers: { 'User-Agent': USER_AGENT } })
  if (!fileRes.ok || !fileRes.text) throw new SubtitleProviderError('network', 'The subtitle file could not be downloaded.')
  return { text: fileRes.text, fileName }
}
