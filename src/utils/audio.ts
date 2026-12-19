export async function decodeAudioFile(file: File): Promise<AudioBuffer> {
  const ctx = new AudioContext()
  const arr = await file.arrayBuffer()
  const buf = await ctx.decodeAudioData(arr)
  ctx.close()
  return buf
}

export function audioBufferToWav(buffer: AudioBuffer): Blob {
  const numCh = buffer.numberOfChannels
  const sampleRate = buffer.sampleRate
  const length = buffer.length
  const bytesPerSample = 2
  const dataSize = length * numCh * bytesPerSample
  const ab = new ArrayBuffer(44 + dataSize)
  const view = new DataView(ab)
  const writeStr = (off: number, s: string) => { for (let i=0;i<s.length;i++) view.setUint8(off+i, s.charCodeAt(i)) }
  writeStr(0,'RIFF'); view.setUint32(4, 36+dataSize, true); writeStr(8,'WAVE')
  writeStr(12,'fmt '); view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,numCh,true)
  view.setUint32(24,sampleRate,true); view.setUint32(28,sampleRate*numCh*bytesPerSample,true)
  view.setUint16(32,numCh*bytesPerSample,true); view.setUint16(34,16,true)
  writeStr(36,'data'); view.setUint32(40,dataSize,true)
  let off = 44
  for (let i=0;i<length;i++) {
    for (let ch=0; ch<numCh; ch++) {
      let v = buffer.getChannelData(ch)[i]
      v = Math.max(-1, Math.min(1, v))
      view.setInt16(off, v < 0 ? v*0x8000 : v*0x7FFF, true)
      off += 2
    }
  }
  return new Blob([ab], { type: 'audio/wav' })
}

export function trimBuffer(buf: AudioBuffer, start: number, end: number): AudioBuffer {
  const ctx = new OfflineAudioContext(buf.numberOfChannels, Math.max(1, Math.floor((end-start)*buf.sampleRate)), buf.sampleRate)
  const src = ctx.createBufferSource()
  src.buffer = buf
  src.connect(ctx.destination)
  src.start(0, start, end-start)
  // synchronous slice fallback
  const channels = buf.numberOfChannels
  const sr = buf.sampleRate
  const s0 = Math.floor(start*sr)
  const s1 = Math.min(buf.length, Math.floor(end*sr))
  const out = ctx.createBuffer(channels, s1-s0, sr)
  for (let ch=0; ch<channels; ch++) {
    const data = buf.getChannelData(ch).subarray(s0, s1)
    out.getChannelData(ch).set(data)
  }
  return out
}

export function mergeBuffers(buffers: AudioBuffer[]): AudioBuffer {
  if (!buffers.length) throw new Error('no buffers')
  const channels = buffers[0].numberOfChannels
  const sr = buffers[0].sampleRate
  const total = buffers.reduce((a,b) => a + b.length, 0)
  const out = new AudioContext().createBuffer(channels, total, sr)
  let offset = 0
  for (const b of buffers) {
    for (let ch=0; ch<channels; ch++) {
      out.getChannelData(ch).set(b.getChannelData(ch), offset)
    }
    offset += b.length
  }
  return out
}

export function detectSilence(buf: AudioBuffer, threshold = 0.01): { start: number; end: number }[] {
  const ch = buf.getChannelData(0)
  const sr = buf.sampleRate
  const win = Math.floor(sr * 0.1)
  const regions: { start: number; end: number }[] = []
  let inSil = false, s = 0
  for (let i=0; i<ch.length; i+=win) {
    let peak = 0
    for (let j=i; j<Math.min(i+win, ch.length); j++) peak = Math.max(peak, Math.abs(ch[j]))
    const t = i/sr
    if (peak < threshold) {
      if (!inSil) { inSil = true; s = t }
    } else {
      if (inSil) { regions.push({ start: s, end: t }); inSil = false }
    }
  }
  if (inSil) regions.push({ start: s, end: buf.duration })
  return regions
}

export function computeRMS(buf: AudioBuffer): number {
  const ch = buf.getChannelData(0)
  let sum = 0
  for (let i=0;i<ch.length;i++) sum += ch[i]*ch[i]
  return Math.sqrt(sum/ch.length)
}

export async function recordAudio(seconds: number): Promise<Blob> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const mr = new MediaRecorder(stream)
  const chunks: Blob[] = []
  mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
  mr.start()
  await new Promise(res => setTimeout(res, seconds*1000))
  mr.stop()
  await new Promise(res => { mr.onstop = () => res(null) })
  stream.getTracks().forEach(t => t.stop())
  return new Blob(chunks, { type: mr.mimeType || 'audio/webm' })
}