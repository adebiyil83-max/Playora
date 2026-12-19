// PLAYORA Share: local transfer between two devices with a WebRTC data channel.
// The pairing code (offer / answer) is exchanged by copy-paste or QR. No server is used.
// Files are sent in chunks, can be paused and resumed, and are checked with SHA-256 on arrival.
import { sha256Bytes } from './organiser'

export interface ShareItem { name: string; mime: string; blob: Blob }
export interface ReceivedItem { name: string; mime: string; blob: Blob; sha256: string; verified: boolean; kind: 'file' | 'playlist' }
export interface TransferProgress { sent: number; total: number; index: number; count: number; name: string; receiving: boolean }

export type SessionState = 'connecting' | 'ready' | 'sending' | 'paused' | 'receiving' | 'done' | 'error' | 'cancelled' | 'closed'

const CHUNK = 32 * 1024
const HIGH_WATER = 1_000_000

const sleep = (ms: number) => new Promise(res => setTimeout(res, ms))

export function isPlaylistItemName(name: string): boolean {
  return /\.playora-playlist\.json$/i.test(name)
}

// ---------- base64 + gzip for pairing codes ----------
function bytesToB64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)) as any)
  }
  return btoa(bin)
}
function b64ToBytes(text: string): Uint8Array {
  const bin = atob(text)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function gzip(data: Uint8Array): Promise<Uint8Array> {
  const CS = (window as any).CompressionStream
  if (typeof CS !== 'function') throw new Error('no-compression')
  const stream = new Blob([data as any]).stream().pipeThrough(new CS('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
async function gunzip(data: Uint8Array): Promise<Uint8Array> {
  const DS = (window as any).DecompressionStream
  if (typeof DS !== 'function') throw new Error('This browser cannot open compressed pairing codes.')
  const stream = new Blob([data as any]).stream().pipeThrough(new DS('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Pack an SDP into a short text code. Compressed codes start with P1., plain codes with P0. */
export async function sdpToCode(sdp: string): Promise<string> {
  const raw = new TextEncoder().encode(sdp)
  try {
    const z = await gzip(raw)
    return 'P1.' + bytesToB64(z)
  } catch {
    return 'P0.' + bytesToB64(raw)
  }
}

export async function codeToSdp(code: string): Promise<string> {
  const clean = code.trim().replace(/\s+/g, '')
  if (clean.startsWith('P1.')) {
    return new TextDecoder().decode(await gunzip(b64ToBytes(clean.slice(3))))
  }
  if (clean.startsWith('P0.')) {
    return new TextDecoder().decode(b64ToBytes(clean.slice(3)))
  }
  throw new Error('This is not a PLAYORA pairing code. Copy the full code and try again.')
}

/** QR codes hold up to 2953 bytes. Compressed pairing codes usually fit. */
export const QR_MAX_BYTES = 2953
export function codeFitsQr(code: string): boolean {
  return new TextEncoder().encode(code).length <= QR_MAX_BYTES
}

const RTC_CONFIG: RTCConfiguration = { iceServers: [] }

async function waitForIce(pc: RTCPeerConnection, timeoutMs = 3000): Promise<void> {
  if (pc.iceGatheringState === 'complete') return
  await new Promise<void>((resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      clearTimeout(timer)
      pc.removeEventListener('icegatheringstatechange', check)
      resolve()
    }
    const check = () => { if (pc.iceGatheringState === 'complete') finish() }
    const timer = setTimeout(finish, timeoutMs)
    pc.addEventListener('icegatheringstatechange', check)
  })
}

export interface SessionOptions {
  onProgress?: (p: TransferProgress) => void
  onItem?: (item: ReceivedItem) => void
  onState?: (s: SessionState) => void
}

interface IncomingMeta { id: number; name: string; mime: string; size: number; sha256: string; index: number; count: number }

export class TransferSession {
  pc: RTCPeerConnection
  channel: RTCDataChannel | null = null
  state: SessionState = 'connecting'
  opened: Promise<void>
  received: ReceivedItem[] = []
  private opts: SessionOptions
  private paused = false
  private cancelled = false
  private incoming: { meta: IncomingMeta; chunks: ArrayBuffer[]; got: number } | null = null
  private ackWA: { resolve: (ok: boolean) => void } | null = null
  private openResolve: (() => void) | null = null
  private openReject: ((e: Error) => void) | null = null

  constructor(pc: RTCPeerConnection, channel: RTCDataChannel | null, opts: SessionOptions = {}) {
    this.pc = pc
    this.opts = opts
    this.opened = new Promise<void>((resolve, reject) => {
      this.openResolve = resolve
      this.openReject = reject
      setTimeout(() => reject(new Error('The connection did not open. Check that both devices are on the same network and use fresh codes.')), 30000)
    })
    // avoid unhandled rejection noise when nobody awaits yet
    this.opened.catch(() => {})
    if (channel) this.bindChannel(channel)
    try {
      pc.addEventListener('connectionstatechange', () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          if (this.state !== 'done' && this.state !== 'cancelled') this.setState(pc.connectionState === 'failed' ? 'error' : 'closed')
        }
      })
    } catch {}
  }

  private setState(s: SessionState) {
    this.state = s
    this.opts.onState?.(s)
  }

  /** Attach the data channel (for the receiving side, the channel arrives with ondatachannel). */
  bindChannel(channel: RTCDataChannel) {
    this.channel = channel
    channel.binaryType = 'arraybuffer'
    channel.bufferedAmountLowThreshold = CHUNK * 4
    channel.onopen = () => {
      this.setState('ready')
      this.openResolve?.()
    }
    channel.onclose = () => {
      this.openReject?.(new Error('The connection closed before it opened.'))
      if (this.state !== 'done' && this.state !== 'cancelled') this.setState('closed')
      this.ackWA?.resolve(false)
    }
    channel.onerror = () => {
      this.openReject?.(new Error('The data channel reported an error.'))
    }
    channel.onmessage = (ev) => { void this.handleMessage(ev.data) }
  }

  private async handleMessage(data: any) {
    if (typeof data === 'string') {
      let msg: any
      try { msg = JSON.parse(data) } catch { return }
      if (msg.t === 'meta') {
        this.incoming = { meta: msg as IncomingMeta, chunks: [], got: 0 }
        this.setState('receiving')
        this.opts.onProgress?.({ sent: 0, total: msg.size || 0, index: msg.index || 0, count: msg.count || 1, name: msg.name, receiving: true })
        return
      }
      if (msg.t === 'end') {
        const inc = this.incoming
        this.incoming = null
        if (!inc) return
        const blob = new Blob(inc.chunks, { type: inc.meta.mime || 'application/octet-stream' })
        const actual = await sha256Bytes(await blob.arrayBuffer())
        const verified = actual === inc.meta.sha256
        const item: ReceivedItem = {
          name: inc.meta.name, mime: inc.meta.mime, blob, sha256: actual, verified,
          kind: isPlaylistItemName(inc.meta.name) ? 'playlist' : 'file',
        }
        if (verified) {
          this.received.push(item)
          this.opts.onItem?.(item)
          this.opts.onProgress?.({ sent: inc.got, total: inc.meta.size, index: inc.meta.index, count: inc.meta.count, name: inc.meta.name, receiving: true })
        }
        try { this.channel?.send(JSON.stringify({ t: 'ack', ok: verified })) } catch {}
        return
      }
      if (msg.t === 'ack') {
        const wa = this.ackWA
        this.ackWA = null
        wa?.resolve(!!msg.ok)
        return
      }
      if (msg.t === 'cancel') {
        this.cancelled = true
        this.ackWA?.resolve(false)
        this.setState('cancelled')
        try { this.pc.close() } catch {}
        return
      }
      return
    }
    // binary chunk
    const buf: ArrayBuffer = data instanceof ArrayBuffer ? data : (data?.buffer ? data.buffer : new ArrayBuffer(0))
    const inc = this.incoming
    if (!inc) return
    inc.chunks.push(buf)
    inc.got += buf.byteLength
    this.opts.onProgress?.({ sent: inc.got, total: inc.meta.size, index: inc.meta.index, count: inc.meta.count, name: inc.meta.name, receiving: true })
  }

  private async waitWhilePaused() {
    while (this.paused && !this.cancelled) await sleep(80)
  }

  private async waitBuffer() {
    let guard = 0
    while (this.channel && this.channel.bufferedAmount > HIGH_WATER && !this.cancelled && guard < 3000) {
      await sleep(20)
      guard++
    }
  }

  pause() {
    if (this.state !== 'sending') return
    this.paused = true
    this.setState('paused')
  }

  resume() {
    if (!this.paused) return
    this.paused = false
    if (!this.cancelled) this.setState('sending')
  }

  cancel() {
    this.cancelled = true
    this.paused = false
    this.ackWA?.resolve(false)
    try { this.channel?.send(JSON.stringify({ t: 'cancel' })) } catch {}
    try { this.pc.close() } catch {}
    this.setState('cancelled')
  }

  close() {
    this.cancelled = true
    this.ackWA?.resolve(false)
    try { this.pc.close() } catch {}
    this.setState('closed')
  }

  /** Send files one by one. Resolves when the other side has checked every file. */
  async send(items: ShareItem[]): Promise<void> {
    await this.opened
    const ch = this.channel
    if (!ch) throw new Error('No data channel is open.')
    this.setState('sending')
    const total = items.reduce((a, it) => a + it.blob.size, 0)
    let sent = 0
    for (let index = 0; index < items.length; index++) {
      if (this.cancelled) throw new Error('Transfer cancelled.')
      await this.waitWhilePaused()
      const item = items[index]
      const buf = await item.blob.arrayBuffer()
      const hash = await sha256Bytes(buf)
      const meta: IncomingMeta = { id: index, name: item.name, mime: item.mime || item.blob.type || 'application/octet-stream', size: buf.byteLength, sha256: hash, index, count: items.length }
      ch.send(JSON.stringify({ t: 'meta', ...meta }))
      this.opts.onProgress?.({ sent, total, index, count: items.length, name: item.name, receiving: false })
      let off = 0
      while (off < buf.byteLength) {
        if (this.cancelled) throw new Error('Transfer cancelled.')
        await this.waitWhilePaused()
        if (this.cancelled) throw new Error('Transfer cancelled.')
        await this.waitBuffer()
        const end = Math.min(buf.byteLength, off + CHUNK)
        ch.send(buf.slice(off, end))
        sent += end - off
        off = end
        this.opts.onProgress?.({ sent: Math.min(total, sent), total, index, count: items.length, name: item.name, receiving: false })
      }
      ch.send(JSON.stringify({ t: 'end', id: index }))
      const ok = await new Promise<boolean>((resolve) => {
        this.ackWA = { resolve }
        setTimeout(() => { if (this.ackWA?.resolve === resolve) { this.ackWA = null; resolve(false) } }, 20000)
      })
      if (this.cancelled) throw new Error('Transfer cancelled.')
      if (!ok) throw new Error(`Integrity check failed for ${item.name}. The file may be damaged.`)
    }
    try { ch.send(JSON.stringify({ t: 'done' })) } catch {}
    this.setState('done')
  }
}

/** Sender side: create the offer code (show it as text or QR). */
export async function createOfferSession(opts: SessionOptions = {}): Promise<{ session: TransferSession; code: string }> {
  const pc = new RTCPeerConnection(RTC_CONFIG)
  const channel = pc.createDataChannel('playora', { ordered: true })
  const session = new TransferSession(pc, channel, opts)
  const offer = await pc.createOffer()
  await pc.setLocalDescription(offer)
  await waitForIce(pc)
  const code = await sdpToCode(pc.localDescription?.sdp || '')
  return { session, code }
}

/** Receiver side: paste the offer code, get the answer code back. */
export async function acceptOfferCode(code: string, opts: SessionOptions = {}): Promise<{ session: TransferSession; answer: string }> {
  const sdp = await codeToSdp(code)
  const pc = new RTCPeerConnection(RTC_CONFIG)
  const session = new TransferSession(pc, null, opts)
  pc.ondatachannel = (ev) => session.bindChannel(ev.channel)
  await pc.setRemoteDescription({ type: 'offer', sdp })
  const answer = await pc.createAnswer()
  await pc.setLocalDescription(answer)
  await waitForIce(pc)
  const answerCode = await sdpToCode(pc.localDescription?.sdp || '')
  return { session, answer: answerCode }
}

/** Sender side: paste the answer code from the other device to finish pairing. */
export async function completeAnswerCode(session: TransferSession, answerCode: string): Promise<void> {
  const sdp = await codeToSdp(answerCode)
  await session.pc.setRemoteDescription({ type: 'answer', sdp })
}

// ---------- playlist payload helpers ----------
export interface SharedPlaylistPayload {
  app: 'PLAYORA'
  kind: 'playlist-share'
  version: 1
  name: string
  permission: 'view' | 'suggest' | 'edit'
  note?: string
  tracks: { name: string; artist: string; album?: string; duration?: number }[]
}

export function buildSharedPlaylistPayload(playlist: { name: string; sharePermission?: string }, tracks: { name: string; artist: string; album?: string; duration?: number }[], note?: string): SharedPlaylistPayload {
  return {
    app: 'PLAYORA', kind: 'playlist-share', version: 1, name: playlist.name,
    permission: (playlist.sharePermission as any) || 'view', note,
    tracks: tracks.map(t => ({ name: t.name, artist: t.artist, album: t.album, duration: t.duration })),
  }
}

export async function itemFromPlaylistPayload(payload: SharedPlaylistPayload): Promise<ShareItem> {
  const name = (payload.name || 'Shared playlist').replace(/[\\/:*?"<>|]/g, '_') + '.playora-playlist.json'
  return { name, mime: 'application/json', blob: new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }) }
}
