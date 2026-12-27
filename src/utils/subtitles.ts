// Subtitle parsing (SRT, WebVTT, ASS, SSA), filename title detection and
// embedded subtitle extraction through the native Android bridge.
import { hasNative } from './native'

export type Cue = { start: number; end: number; text: string }

export interface EmbeddedSubtitleTrack {
  index: number
  label: string
  language: string
  mime: string
}

export interface SubtitleOption {
  key: string
  label: string
  language: string
  source: 'embedded' | 'file' | 'online' | 'texttrack'
  trackIndex?: number
  url?: string
}

function toSec(raw: string): number {
  const t = raw.trim().replace(',', '.')
  const m = t.match(/(\d+):(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?/)
  if (m) return +m[1] * 3600 + +m[2] * 60 + +m[3] + (m[4] ? +('0.' + m[4].padEnd(3, '0')) : 0)
  const m2 = t.match(/(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?/)
  if (m2) return +m2[1] * 60 + +m2[2] + (m2[3] ? +('0.' + m2[3].padEnd(3, '0')) : 0)
  return 0
}

function cleanAss(text: string): string {
  return text
    .replace(/\{[^}]*\}/g, '')
    .replace(/\\N/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\h/g, ' ')
    .trim()
}

function parseAss(text: string): Cue[] {
  const cues: Cue[] = []
  const lines = text.replace(/\r/g, '').split('\n')
  let fields: string[] = []
  let inEvents = false
  for (const line of lines) {
    const t = line.trim()
    if (/^\[.*\]$/.test(t)) { inEvents = /^\[events\]$/i.test(t); continue }
    if (!inEvents) continue
    if (/^format\s*:/i.test(t)) {
      fields = t.slice(t.indexOf(':') + 1).split(',').map(f => f.trim().toLowerCase())
      continue
    }
    if (!/^dialogue\s*:/i.test(t)) continue
    const body = t.slice(t.indexOf(':') + 1).trim()
    const parts = body.split(',')
    if (parts.length < 4) continue
    let startIdx = fields.indexOf('start'), endIdx = fields.indexOf('end'), textIdx = fields.indexOf('text')
    if (startIdx < 0) { startIdx = 1; endIdx = 2; textIdx = 3 }
    if (endIdx < 0) endIdx = startIdx + 1
    const start = toSec(parts[startIdx] || '')
    const end = toSec(parts[endIdx] || '')
    const rawText = textIdx >= 0 && textIdx < parts.length ? parts.slice(textIdx).join(',') : parts.slice(3).join(',')
    const txt = cleanAss(rawText)
    if (txt && end > start) cues.push({ start, end, text: txt })
  }
  return cues.sort((a, b) => a.start - b.start)
}

function parseTimedBlocks(text: string): Cue[] {
  const cues: Cue[] = []
  const blocks = text.replace(/\r/g, '').replace(/^\uFEFF/, '').trim().split(/\n\s*\n/)
  for (const block of blocks) {
    const lines = block.split('\n')
    const ti = lines.findIndex(l => l.includes('-->'))
    if (ti < 0) continue
    const [left, right] = lines[ti].split('-->')
    if (!right) continue
    const start = toSec(left)
    const endRaw = right.trim().split(/\s+/)[0]
    let end = toSec(endRaw)
    if (!(end > start)) end = start + 3
    const cueText = lines.slice(ti + 1).join('\n').replace(/<[^>]+>/g, '').trim()
    if (cueText) cues.push({ start, end, text: cueText })
  }
  return cues.sort((a, b) => a.start - b.start)
}

/** Parses SRT, WebVTT, ASS and SSA subtitle text into timed cues. */
export function parseSubtitle(text: string): Cue[] {
  if (!text) return []
  if (/^\s*WEBVTT/i.test(text) || /-->/.test(text) && !/^dialogue\s*:/im.test(text)) {
    let t = text
    if (/^\s*WEBVTT/i.test(t)) {
      // drop the header block
      const firstBlank = t.search(/\n\s*\n/)
      if (firstBlank > 0) t = t.slice(firstBlank)
    }
    return parseTimedBlocks(t)
  }
  if (/\[events\]/i.test(text) || /^dialogue\s*:/im.test(text)) return parseAss(text)
  if (/-->/.test(text)) return parseTimedBlocks(text)
  // ASS-like file without an [Events] header
  if (/^dialogue\s*:/im.test(text)) return parseAss(text)
  return []
}

export function subtitleExtension(name: string): string {
  const i = name.lastIndexOf('.')
  return i > 0 ? name.slice(i + 1).toLowerCase() : ''
}

export function languageLabel(code: string): string {
  const c = (code || '').toLowerCase()
  const map: Record<string, string> = {
    en: 'English', eng: 'English', english: 'English',
    es: 'Spanish', spa: 'Spanish', spanish: 'Spanish',
    fr: 'French', fra: 'French', fre: 'French', french: 'French',
    de: 'German', deu: 'German', ger: 'German', german: 'German',
    it: 'Italian', ita: 'Italian', italian: 'Italian',
    pt: 'Portuguese', por: 'Portuguese', portuguese: 'Portuguese',
    ar: 'Arabic', ara: 'Arabic', arabic: 'Arabic',
    ru: 'Russian', rus: 'Russian', russian: 'Russian',
    hi: 'Hindi', hin: 'Hindi', hindi: 'Hindi',
    zh: 'Chinese', zho: 'Chinese', chi: 'Chinese', chinese: 'Chinese',
    ja: 'Japanese', jpn: 'Japanese', japanese: 'Japanese',
    ko: 'Korean', kor: 'Korean', korean: 'Korean',
    tr: 'Turkish', tur: 'Turkish', turkish: 'Turkish',
    nl: 'Dutch', nld: 'Dutch', dut: 'Dutch', dutch: 'Dutch',
    pl: 'Polish', pol: 'Polish', polish: 'Polish',
    id: 'Indonesian', ind: 'Indonesian', indonesian: 'Indonesian',
    fa: 'Persian', fas: 'Persian', per: 'Persian', persian: 'Persian',
    ur: 'Urdu', urd: 'Urdu', urdu: 'Urdu',
    sv: 'Swedish', swe: 'Swedish', swedish: 'Swedish',
    no: 'Norwegian', nor: 'Norwegian', norwegian: 'Norwegian',
    da: 'Danish', dan: 'Danish', danish: 'Danish',
    fi: 'Finnish', fin: 'Finnish', finnish: 'Finnish',
    el: 'Greek', ell: 'Greek', gre: 'Greek', greek: 'Greek',
    he: 'Hebrew', heb: 'Hebrew', hebrew: 'Hebrew',
    th: 'Thai', tha: 'Thai', thai: 'Thai',
    vi: 'Vietnamese', vie: 'Vietnamese', vietnamese: 'Vietnamese',
    uk: 'Ukrainian', ukr: 'Ukrainian', ukrainian: 'Ukrainian',
    ro: 'Romanian', ron: 'Romanian', rum: 'Romanian', romanian: 'Romanian',
    cs: 'Czech', ces: 'Czech', cze: 'Czech', czech: 'Czech',
    hu: 'Hungarian', hun: 'Hungarian', hungarian: 'Hungarian',
    bn: 'Bengali', ben: 'Bengali', bengali: 'Bengali',
    ta: 'Tamil', tam: 'Tamil', tamil: 'Tamil',
    te: 'Telugu', tel: 'Telugu', telugu: 'Telugu',
  }
  if (!c || c === 'und' || c === 'unknown') return 'Unknown language'
  return map[c] || code.toUpperCase()
}

/** Finds the best default subtitle track for a preferred app language. */
export function pickDefaultTrack<T extends { language?: string }>(tracks: T[], preferred: string): T | null {
  if (!tracks.length) return null
  const pref = (preferred || 'en').toLowerCase()
  const match = tracks.find(t => {
    const l = (t.language || '').toLowerCase()
    return l === pref || l.startsWith(pref) || languageLabel(l).toLowerCase() === languageLabel(pref).toLowerCase()
  })
  return match || tracks[0]
}

/** Detects a movie or episode title from a file name. */
export function parseMediaName(fileName: string): { title: string; year?: number; season?: number; episode?: number } {
  let base = (fileName || '').replace(/\.[a-z0-9]{2,5}$/i, '')
  base = base.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim()
  const yearMatch = base.match(/[\(\[\.\s]((?:19|20)\d{2})[\)\]\.\s]|$/)
  const year = yearMatch ? +yearMatch[1] : undefined
  let season: number | undefined
  let episode: number | undefined
  const se = base.match(/[Ss](\d{1,2})[\s._-]*[Ee](\d{1,3})/) || base.match(/[Ss]eason[\s._-]*(\d{1,2})[\s._-]*[Ee]pisode[\s._-]*(\d{1,3})/i)
  if (se) { season = +se[1]; episode = +se[2] }
  if (season === undefined) {
    const alt = base.match(/(?:^|\s)(\d{1,2})[xX](\d{1,3})(?:\s|$)/)
    if (alt) { season = +alt[1]; episode = +alt[2] }
  }
  let title = base
  const cutTokens = /\b(1080p|720p|480p|2160p|4k|uhd|bluray|blu-ray|brrip|web-?dl|webrip|hdtv|dvdrip|x264|x265|h\.?264|h\.?265|hevc|aac|ac3|dts|10bit|proper|repack|extended|unrated|remux|yify|yts|amzn|nf|dsnp)\b/i
  const cut = title.search(cutTokens)
  if (cut > 0) title = title.slice(0, cut)
  title = title.replace(/[\(\[].*?[\)\]]/g, ' ').replace(/\s*-\s*$/, ' ').replace(/[\._]+/g, ' ').replace(/\s+/g, ' ').trim()
  title = title.replace(/\s*(?:s\d{1,2}e\d{1,3}|\d{1,2}x\d{1,3}|season\s*\d+\s*episode\s*\d+)\s*/i, ' ').trim()
  if (year) title = title.replace(new RegExp('[\\s\\._\\-\\(\\[]*' + year + '[\\s\\._\\-\\)\\]]*$'), '').trim()
  title = title.replace(/\s*-\s*$/, '').replace(/\s+\(?\d{4}\)?$/, '').trim()
  return { title: title || base, year, season, episode }
}

// -------------------- Native bridge wrappers --------------------

const subTrackWaiters = new Map<string, (json: string | null) => void>()
const subCueWaiters = new Map<string, (json: string | null) => void>()
let subSeq = 0

function ensureSubCallbacks() {
  const w = window as any
  if (typeof w.__playoraSubTitlesResult !== 'function') {
    w.__playoraSubTitlesResult = (id: string, json: string | null) => {
      const fn = subTrackWaiters.get(id)
      if (fn) { subTrackWaiters.delete(id); fn(typeof json === 'string' ? json : null) }
    }
  }
  if (typeof w.__playoraSubCuesResult !== 'function') {
    w.__playoraSubCuesResult = (id: string, json: string | null) => {
      const fn = subCueWaiters.get(id)
      if (fn) { subCueWaiters.delete(id); fn(typeof json === 'string' ? json : null) }
    }
  }
}

export async function nativeSubtitleTracks(uri: string): Promise<EmbeddedSubtitleTrack[]> {
  if (!uri || !hasNative('startSubtitleTracks')) return []
  ensureSubCallbacks()
  const raw = await new Promise<string | null>((resolve) => {
    const id = 'subtracks-' + (++subSeq) + '-' + Date.now()
    let done = false
    const finish = (v: string | null) => { if (done) return; done = true; window.clearTimeout(timer); subTrackWaiters.delete(id); resolve(v) }
    const timer = window.setTimeout(() => finish(null), 20000)
    subTrackWaiters.set(id, finish)
    try { (window as any).PlayoraNative.startSubtitleTracks(uri, id) } catch { finish(null) }
  })
  if (!raw) return []
  try {
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    return arr.filter(t => t && typeof t.index === 'number').map(t => ({
      index: t.index,
      label: typeof t.label === 'string' && t.label ? t.label : 'Subtitle ' + (t.index + 1),
      language: typeof t.language === 'string' ? t.language : '',
      mime: typeof t.mime === 'string' ? t.mime : '',
    }))
  } catch { return [] }
}

export async function nativeSubtitleCues(uri: string, trackIndex: number): Promise<Cue[]> {
  if (!uri || !hasNative('startSubtitleCues')) return []
  ensureSubCallbacks()
  const raw = await new Promise<string | null>((resolve) => {
    const id = 'subcues-' + (++subSeq) + '-' + Date.now()
    let done = false
    const finish = (v: string | null) => { if (done) return; done = true; window.clearTimeout(timer); subCueWaiters.delete(id); resolve(v) }
    const timer = window.setTimeout(() => finish(null), 30000)
    subCueWaiters.set(id, finish)
    try { (window as any).PlayoraNative.startSubtitleCues(uri, trackIndex, id) } catch { finish(null) }
  })
  if (!raw) return []
  try {
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    return arr.filter(c => c && typeof c.start === 'number' && typeof c.text === 'string')
      .map(c => ({ start: +c.start, end: +c.end, text: String(c.text) }))
      .sort((a, b) => a.start - b.start)
  } catch { return [] }
}

export interface SidecarSubtitle { name: string; uri: string; url: string }

/** Lists subtitle files (.srt, .vtt, .ass, .ssa) stored next to a device video. */
export async function nativeSidecarSubtitles(videoUri: string): Promise<SidecarSubtitle[]> {
  if (!videoUri || !hasNative('startSidecarSubtitles')) return []
  const w = window as any
  if (typeof w.__playoraSidecarsResult !== 'function') {
    w.__playoraSidecarsResult = (id: string, json: string | null) => {
      const fn = sidecarWaiters.get(id)
      if (fn) { sidecarWaiters.delete(id); fn(typeof json === 'string' ? json : null) }
    }
  }
  const raw = await new Promise<string | null>((resolve) => {
    const id = 'sidecars-' + (++subSeq) + '-' + Date.now()
    let done = false
    const finish = (v: string | null) => { if (done) return; done = true; window.clearTimeout(timer); sidecarWaiters.delete(id); resolve(v) }
    const timer = window.setTimeout(() => finish(null), 15000)
    sidecarWaiters.set(id, finish)
    try { w.PlayoraNative.startSidecarSubtitles(videoUri, id) } catch { finish(null) }
  })
  if (!raw) return []
  try {
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    return arr.filter((s: any) => s && typeof s.url === 'string').map((s: any) => ({ name: String(s.name || 'Subtitle'), uri: String(s.uri || ''), url: String(s.url) }))
  } catch { return [] }
}

const sidecarWaiters = new Map<string, (json: string | null) => void>()

// -------------------- Saved external subtitle (remembered per video) --------------------

const extPrefix = 'playora-sub-ext:'
const choicePrefix = 'playora-sub-choice:'

export function saveSubtitleChoice(videoId: string, key: string) {
  // 'off' remembers that the user turned subtitles off for this video.
  try { localStorage.setItem(choicePrefix + videoId, key || 'off') } catch { /* ignore */ }
}
export function loadSubtitleChoice(videoId: string): string {
  try {
    const v = localStorage.getItem(choicePrefix + videoId) || ''
    return v === 'off' ? '' : v
  } catch { return '' }
}
export function hasSubtitleChoice(videoId: string): boolean {
  try { return localStorage.getItem(choicePrefix + videoId) !== null } catch { return false }
}

export function saveExternalSubtitle(videoId: string, name: string, text: string) {
  try {
    if (text.length > 2500000) text = text.slice(0, 2500000)
    localStorage.setItem(extPrefix + videoId, JSON.stringify({ name, text }))
  } catch { /* storage full: keep in memory only */ }
}
export function loadExternalSubtitle(videoId: string): { name: string; text: string } | null {
  try {
    const raw = localStorage.getItem(extPrefix + videoId)
    if (!raw) return null
    const v = JSON.parse(raw)
    if (v && typeof v.text === 'string') return { name: typeof v.name === 'string' ? v.name : 'Subtitle', text: v.text }
    return null
  } catch { return null }
}
export function clearExternalSubtitle(videoId: string) {
  try { localStorage.removeItem(extPrefix + videoId) } catch { /* ignore */ }
}
