// PLAYORA Studio: multitrack recording, mixing, soundboard, sound effects,
// noise reduction (noise gate) and WAV export. Uses Web Audio and MediaRecorder.
import { audioBufferToWav } from './audio'

export const SFX_NAMES = ['kick', 'snare', 'hat', 'clap', 'bass', 'chord', 'riser', 'laser'] as const
export type SfxName = typeof SFX_NAMES[number]

/** Schedule one synthesised sound effect on any AudioContext (live or offline). Returns its length in seconds. */
export function scheduleSfx(ctx: BaseAudioContext, name: SfxName, at = 0): number {
  const master = ctx.createGain()
  master.gain.value = 0.9
  master.connect(ctx.destination)
  const env = (g: GainNode, peak: number, attack: number, decay: number) => {
    g.gain.setValueAtTime(0.0001, at)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay)
  }
  if (name === 'kick') {
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(150, at)
    osc.frequency.exponentialRampToValueAtTime(42, at + 0.18)
    env(g, 1, 0.005, 0.32)
    osc.connect(g).connect(master)
    osc.start(at); osc.stop(at + 0.42)
    return 0.42
  }
  if (name === 'snare' || name === 'hat' || name === 'clap') {
    const dur = name === 'hat' ? 0.08 : name === 'clap' ? 0.22 : 0.24
    const len = Math.floor(ctx.sampleRate * dur)
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
    const src = ctx.createBufferSource(); src.buffer = buf
    const filter = ctx.createBiquadFilter()
    filter.type = name === 'hat' ? 'highpass' : name === 'clap' ? 'bandpass' : 'highpass'
    filter.frequency.value = name === 'hat' ? 7000 : name === 'clap' ? 1200 : 1800
    if (name === 'clap') filter.Q.value = 1.2
    const g = ctx.createGain()
    env(g, name === 'hat' ? 0.5 : 0.8, 0.002, dur)
    src.connect(filter).connect(g).connect(master)
    src.start(at)
    if (name === 'snare') {
      const osc = ctx.createOscillator(); osc.type = 'triangle'; osc.frequency.value = 190
      const og = ctx.createGain(); env(og, 0.35, 0.002, 0.14)
      osc.connect(og).connect(master); osc.start(at); osc.stop(at + 0.2)
    }
    return dur + 0.05
  }
  if (name === 'bass') {
    const osc = ctx.createOscillator(); osc.type = 'sawtooth'
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 500
    const g = ctx.createGain()
    osc.frequency.setValueAtTime(82, at); osc.frequency.exponentialRampToValueAtTime(55, at + 0.5)
    env(g, 0.7, 0.01, 0.55)
    osc.connect(filter).connect(g).connect(master)
    osc.start(at); osc.stop(at + 0.62)
    return 0.62
  }
  if (name === 'chord') {
    const freqs = [261.63, 329.63, 392, 523.25]
    freqs.forEach(f => {
      const osc = ctx.createOscillator(); osc.type = 'triangle'; osc.frequency.value = f
      const g = ctx.createGain(); env(g, 0.22, 0.02, 0.9)
      osc.connect(g).connect(master); osc.start(at); osc.stop(at + 1)
    })
    return 1
  }
  if (name === 'riser') {
    const osc = ctx.createOscillator(); osc.type = 'sawtooth'
    const filter = ctx.createBiquadFilter(); filter.type = 'bandpass'; filter.Q.value = 4
    filter.frequency.setValueAtTime(200, at); filter.frequency.exponentialRampToValueAtTime(5000, at + 1.1)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.5, at + 1.1); g.gain.exponentialRampToValueAtTime(0.0001, at + 1.3)
    osc.frequency.setValueAtTime(110, at); osc.frequency.exponentialRampToValueAtTime(880, at + 1.1)
    osc.connect(filter).connect(g).connect(master); osc.start(at); osc.stop(at + 1.35)
    return 1.35
  }
  // laser
  const osc = ctx.createOscillator(); osc.type = 'square'
  osc.frequency.setValueAtTime(1800, at); osc.frequency.exponentialRampToValueAtTime(180, at + 0.28)
  const g = ctx.createGain(); env(g, 0.4, 0.005, 0.32)
  osc.connect(g).connect(master); osc.start(at); osc.stop(at + 0.38)
  return 0.38
}

let liveCtx: AudioContext | null = null
export function getStudioContext(): AudioContext {
  if (!liveCtx || liveCtx.state === 'closed') liveCtx = new AudioContext()
  if (liveCtx.state === 'suspended') void liveCtx.resume()
  return liveCtx
}

export function playSfx(name: SfxName) {
  const ctx = getStudioContext()
  scheduleSfx(ctx, name, ctx.currentTime + 0.01)
}

/** Render a sound effect into an AudioBuffer so it can be mixed or exported. */
export async function renderSfx(name: SfxName, duration?: number): Promise<AudioBuffer> {
  const sr = 44100
  const lenSec = duration || 2
  const offline = new OfflineAudioContext(1, Math.ceil(sr * lenSec), sr)
  scheduleSfx(offline, name, 0)
  return await offline.startRendering()
}

/** Mix several buffers with gain and optional start offset. Muted tracks are skipped. */
export function mixBuffers(items: { buffer: AudioBuffer; gain: number; muted?: boolean; offset?: number }[]): AudioBuffer {
  const active = items.filter(i => i.buffer && !i.muted)
  if (!active.length) throw new Error('No active tracks to mix.')
  const sr = Math.max(...active.map(i => i.buffer.sampleRate))
  const channels = Math.max(...active.map(i => i.buffer.numberOfChannels), 1)
  let total = 0
  for (const it of active) total = Math.max(total, (it.offset || 0) + it.buffer.duration)
  const ctx = new OfflineAudioContext(Math.min(channels, 2), Math.max(1, Math.ceil(total * sr)), sr)
  const out = ctx.createBuffer(Math.min(channels, 2), Math.max(1, Math.ceil(total * sr)), sr)
  for (const it of active) {
    const start = Math.floor((it.offset || 0) * sr)
    const gain = Math.max(0, it.gain)
    for (let ch = 0; ch < out.numberOfChannels; ch++) {
      const srcCh = it.buffer.getChannelData(Math.min(ch, it.buffer.numberOfChannels - 1))
      const dst = out.getChannelData(ch)
      for (let i = 0; i < srcCh.length && start + i < dst.length; i++) {
        const v = dst[start + i] + srcCh[i] * gain
        dst[start + i] = Math.max(-1, Math.min(1, v))
      }
    }
  }
  return out
}

/** Simple noise gate: quiet parts below threshold are reduced. Works on every buffer. */
export function reduceNoise(buffer: AudioBuffer, threshold = 0.015, reduction = 0.85): AudioBuffer {
  const out = new AudioBuffer({ numberOfChannels: buffer.numberOfChannels, length: buffer.length, sampleRate: buffer.sampleRate })
  const attack = Math.max(1, Math.floor(buffer.sampleRate * 0.002))
  const release = Math.max(1, Math.floor(buffer.sampleRate * 0.08))
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch)
    const dst = out.getChannelData(ch)
    let env = 0
    for (let i = 0; i < src.length; i++) {
      const level = Math.abs(src[i])
      if (level > env) env += (level - env) / attack
      else env += (level - env) / release
      const open = env < threshold ? 1 - reduction : 1
      dst[i] = src[i] * open
    }
  }
  return out
}

export function bufferToWavBlob(buffer: AudioBuffer): Blob {
  return audioBufferToWav(buffer)
}

/** Start a microphone recording that can be stopped at any moment. */
export async function startMicRecording(): Promise<{ stop: () => Promise<Blob>; startedAt: number }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const mr = new MediaRecorder(stream)
  const chunks: Blob[] = []
  mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
  mr.start()
  const startedAt = Date.now()
  const stop = () => new Promise<Blob>((resolve) => {
    mr.onstop = () => {
      stream.getTracks().forEach(t => t.stop())
      resolve(new Blob(chunks, { type: mr.mimeType || 'audio/webm' }))
    }
    try { mr.stop() } catch { resolve(new Blob(chunks, { type: mr.mimeType || 'audio/webm' })) }
  })
  return { stop, startedAt }
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
