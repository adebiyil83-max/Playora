export function formatTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) sec = 0
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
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
