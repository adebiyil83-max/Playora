// Subtitle translation helpers.
// Basic Translate uses MyMemory (free machine translation, no key).
// Pro AI Translate uses an OpenAI-compatible chat service. The endpoint, model and key
// are set only in the hidden Developer options. If no AI service is configured, the
// feature reports "not configured" and does nothing.
import type { Cue } from './subtitles'
import { httpRequest } from './native'

export interface TranslationLanguage {
  code: string
  label: string
}

export const TRANSLATION_LANGUAGES: TranslationLanguage[] = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'it', label: 'Italian' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'hi', label: 'Hindi' },
  { code: 'ar', label: 'Arabic' },
  { code: 'ru', label: 'Russian' },
  { code: 'zh', label: 'Chinese' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'tr', label: 'Turkish' },
  { code: 'id', label: 'Indonesian' },
  { code: 'nl', label: 'Dutch' },
  { code: 'pl', label: 'Polish' },
  { code: 'sw', label: 'Swahili' },
  { code: 'yo', label: 'Yoruba' },
  { code: 'ha', label: 'Hausa' },
  { code: 'ig', label: 'Igbo' },
]

export function translationLanguageLabel(code: string): string {
  return TRANSLATION_LANGUAGES.find(l => l.code === code)?.label || code.toUpperCase()
}

export interface AiConfig {
  aiEndpoint: string
  aiApiKey: string
  aiModel: string
}

/** True when an AI service is ready to use (endpoint filled and key filled for remote services). */
export function aiConfigured(cfg: AiConfig): boolean {
  const endpoint = (cfg.aiEndpoint || '').trim()
  const key = (cfg.aiApiKey || '').trim()
  if (!endpoint) return false
  // A local service (localhost / 127.0.0.1 / 10.0.2.2) can work without a key.
  if (/^https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:|\/|$)/i.test(endpoint)) return true
  return key.length > 0
}

async function myMemoryTranslate(text: string, source: string, target: string): Promise<{ text: string; error?: string }> {
  const sl = /^[a-z]{2}$/.test(source) ? source : 'autodetect'
  const url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text) + '&langpair=' + encodeURIComponent(sl + '|' + target)
  const res = await httpRequest('GET', url)
  if (res.status < 200 || res.status >= 300) {
    return { text, error: res.error || `Translation service returned ${res.status}.` }
  }
  try {
    const v = JSON.parse(res.body)
    if (v?.quotaFinished) return { text, error: 'The free translation quota for today is finished.' }
    const status = Number(v?.responseStatus)
    if (status && status !== 200) return { text, error: String(v?.responseDetails || 'Translation failed.') }
    const t = v?.responseData?.translatedText
    if (typeof t !== 'string' || !t.trim()) return { text, error: 'The translation service sent an empty answer.' }
    // MyMemory can return an HTML warning or an untranslated copy; treat "NO QUERY SPECIFIED" as an error.
    if (/NO QUERY SPECIFIED|MYMEMORY WARNING/i.test(t)) return { text, error: 'The translation service refused this text.' }
    return { text: t }
  } catch {
    return { text, error: 'The translation service sent a response PLAYORA could not read.' }
  }
}

/**
 * Basic Translate: translate every cue with MyMemory and keep the original timing.
 * source: ISO code or 'auto'. onProgress(done, total) is called after each cue.
 */
export async function translateCuesBasic(
  cues: Cue[],
  target: string,
  source: string,
  onProgress?: (done: number, total: number) => void,
): Promise<{ cues: Cue[]; error?: string }> {
  const out: Cue[] = []
  let failures = 0
  let lastError = ''
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i]
    const text = c.text.replace(/\r/g, '').trim()
    if (!text) { out.push({ ...c }); onProgress?.(i + 1, cues.length); continue }
    // The free service accepts about 500 characters per request.
    const parts: string[] = []
    let rest = text
    while (rest.length > 450) {
      let cut = rest.lastIndexOf(' ', 450)
      if (cut < 200) cut = 450
      parts.push(rest.slice(0, cut))
      rest = rest.slice(cut).trimStart()
    }
    if (rest) parts.push(rest)
    const translated: string[] = []
    let failed = false
    for (const part of parts) {
      const r = await myMemoryTranslate(part, source, target)
      if (r.error) { failures++; lastError = r.error; failed = true; break }
      translated.push(r.text)
    }
    out.push(failed ? { ...c } : { ...c, text: translated.join(' ') })
    onProgress?.(i + 1, cues.length)
  }
  if (failures > 0 && failures >= cues.length) return { cues: out, error: lastError || 'The translation service is not available.' }
  if (failures > 0) return { cues: out, error: `${failures} of ${cues.length} lines could not be translated (${lastError}). The other lines were translated.` }
  return { cues: out }
}

/**
 * Pro AI Translate: send all cue lines to an OpenAI-compatible chat service and ask for a
 * JSON array with one translated line per cue. Throws a readable Error on failure.
 */
export async function translateCuesAi(
  cues: Cue[],
  target: string,
  cfg: AiConfig,
  onProgress?: (done: number, total: number) => void,
): Promise<Cue[]> {
  if (!aiConfigured(cfg)) throw new Error('AI translate is not configured. Add the AI service in Developer options.')
  const targetName = translationLanguageLabel(target)
  const out: Cue[] = cues.map(c => ({ ...c }))
  // Translate in blocks of 40 lines so long subtitles do not exceed the model context.
  const BLOCK = 40
  for (let start = 0; start < cues.length; start += BLOCK) {
    const block = cues.slice(start, start + BLOCK)
    const lines = block.map((c, i) => ({ i, text: c.text.replace(/\r/g, '').trim() }))
    const body = JSON.stringify({
      model: (cfg.aiModel || 'gpt-4o-mini').trim(),
      temperature: 0.2,
      messages: [
        { role: 'system', content: `You translate subtitle lines into ${targetName}. Keep the meaning natural and short. Return ONLY a JSON array of strings with the same length and order as the input JSON array. Do not add notes.` },
        { role: 'user', content: JSON.stringify(lines.map(l => l.text)) },
      ],
    })
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (cfg.aiApiKey.trim()) headers.Authorization = 'Bearer ' + cfg.aiApiKey.trim()
    const res = await httpRequest('POST', cfg.aiEndpoint.trim(), headers, body)
    if (res.status < 200 || res.status >= 300) {
      const msg = res.error || `AI service returned HTTP ${res.status}.`
      throw new Error(res.status === 401 || res.status === 403 ? 'The AI service refused the key. Check the key in Developer options.' : msg)
    }
    let content = ''
    try {
      const v = JSON.parse(res.body)
      content = v?.choices?.[0]?.message?.content ?? ''
    } catch { throw new Error('The AI service sent a response PLAYORA could not read.') }
    if (typeof content !== 'string' || !content.trim()) throw new Error('The AI service sent an empty answer.')
    const jsonText = content.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim()
    let arr: unknown
    try { arr = JSON.parse(jsonText) } catch {
      const m = jsonText.match(/\[[\s\S]*\]/)
      try { arr = m ? JSON.parse(m[0]) : null } catch { arr = null }
    }
    if (!Array.isArray(arr) || arr.length !== block.length) {
      throw new Error('The AI service did not return one line per subtitle cue.')
    }
    arr.forEach((t, i) => { if (typeof t === 'string' && t.trim()) out[start + i] = { ...out[start + i], text: t.trim() } })
    onProgress?.(Math.min(cues.length, start + BLOCK), cues.length)
  }
  return out
}
