export function formatTime(sec: number, forceHours = false): string {
  if (!isFinite(sec) || sec < 0) sec = 0
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  if (h > 0 || forceHours) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${s.toString().padStart(2, '0')}`
}
/** Clock timestamp for seek indicators: always two-digit minutes (02:25), hours when needed (01:05:30). */
export function formatClock(sec: number, forceHours = false): string {
  if (!isFinite(sec) || sec < 0) sec = 0
  const total = Math.floor(sec)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0 || forceHours) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}
/** Duration for display (not a timestamp). Compact: "1h 10m", "2h 20m", "45m". Long: "1 hour 10 minutes". */
export function formatDuration(sec: number, style: 'compact' | 'long' = 'compact'): string {
  if (!isFinite(sec) || sec <= 0) return style === 'long' ? '0 minutes' : '0m'
  const totalMin = Math.max(1, Math.round(sec / 60))
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  if (style === 'compact') {
    if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`
    return `${totalMin}m`
  }
  if (h > 0) {
    const hs = `${h} ${h === 1 ? 'hour' : 'hours'}`
    return m > 0 ? `${hs} ${m} ${m === 1 ? 'minute' : 'minutes'}` : hs
  }
  return `${totalMin} ${totalMin === 1 ? 'minute' : 'minutes'}`
}
export function formatBytes(b: number): string {
  if (b < 1024) return b + ' B'
  if (b < 1024*1024) return (b/1024).toFixed(1) + ' KB'
  if (b < 1024*1024*1024) return (b/1024/1024).toFixed(1) + ' MB'
  return (b/1024/1024/1024).toFixed(2) + ' GB'
}
export function uid(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}
export function parseSrt(text: string): { start: number; end: number; text: string }[] {
  const cues: { start: number; end: number; text: string }[] = []
  const blocks = text.trim().split(/\n\s*\n/)
  const toSec = (t: string) => {
    const m = t.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/)
    if (!m) return 0
    return +m[1]*3600 + +m[2]*60 + +m[3] + +('0.'+m[4])
  }
  for (const b of blocks) {
    const lines = b.trim().split('\n')
    if (lines.length < 2) continue
    const timeLine = lines.find(l => l.includes('-->'))
    if (!timeLine) continue
    const [a, c] = timeLine.split('-->')
    const start = toSec(a), end = toSec(c)
    const ti = lines.indexOf(timeLine)
    const text = lines.slice(ti+1).join('\n').trim()
    if (text) cues.push({ start, end, text })
  }
  return cues
}
