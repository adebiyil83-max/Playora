// Small QR code encoder (byte mode, version 40, error correction L, mask 0).
// It is used to show pairing codes as a QR image. No external service is called.

const SIZE = 177
const VERSION = 40
const DATA_CODEWORDS = 2956
const ECC_PER_BLOCK = 30
const BLOCK_DATA = [118, 118, 118, 118, 118, 118, 118, 118, 118, 118, 118, 118, 118, 118, 118, 118, 118, 118, 118, 119, 119, 119, 119, 119, 119]
const ALIGN = [6, 30, 58, 86, 114, 142, 170]
export const QR_CAPACITY = 2953

const EXP = new Uint8Array(512)
const LOG = new Uint8Array(256)
;(() => {
  let x = 1
  for (let i = 0; i < 255; i++) {
    EXP[i] = x
    LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]
})()

function gmul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]
}

function rsGenerator(degree: number): number[] {
  let poly = [1]
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0)
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j]
      next[j + 1] ^= gmul(poly[j], EXP[i])
    }
    poly = next
  }
  return poly
}

function rsEncode(data: number[], degree: number): number[] {
  const gen = rsGenerator(degree)
  const res = new Array(degree).fill(0)
  for (const b of data) {
    const factor = b ^ res[0]
    res.shift()
    res.push(0)
    for (let i = 0; i < degree; i++) res[i] ^= gmul(gen[i + 1], factor)
  }
  return res
}

function formatBits(): number {
  const fmt = (0b01 << 3) | 0 // EC level L = 01, mask 0
  let d = fmt << 10
  for (let i = 14; i >= 10; i--) if ((d >> i) & 1) d ^= 0x537 << (i - 10)
  return ((fmt << 10) | (d & 0x3ff)) ^ 0x5412
}

function versionBits(): number {
  let d = VERSION << 12
  for (let i = 17; i >= 12; i--) if ((d >> i) & 1) d ^= 0x1f25 << (i - 12)
  return (VERSION << 12) | (d & 0xfff)
}

/** Make a QR matrix (true = dark) for the text. Returns null if the text is too long. */
export function qrMatrix(text: string): boolean[][] | null {
  const bytes = new TextEncoder().encode(text)
  if (bytes.length > QR_CAPACITY) return null
  const bits: number[] = []
  const push = (value: number, len: number) => { for (let i = len - 1; i >= 0; i--) bits.push((value >> i) & 1) }
  push(0b0100, 4) // byte mode
  push(bytes.length, 16) // character count for version 40
  for (const b of bytes) push(b, 8)
  const capBits = DATA_CODEWORDS * 8
  for (let i = 0; i < 4 && bits.length < capBits; i++) bits.push(0)
  while (bits.length % 8 !== 0) bits.push(0)
  const data: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j]
    data.push(v)
  }
  let pad = 0
  while (data.length < DATA_CODEWORDS) { data.push(pad % 2 === 0 ? 0xec : 0x11); pad++ }

  // split into blocks and add Reed-Solomon codewords
  const blocks: number[][] = []
  let off = 0
  for (const len of BLOCK_DATA) { blocks.push(data.slice(off, off + len)); off += len }
  const eccs = blocks.map(b => rsEncode(b, ECC_PER_BLOCK))
  const final: number[] = []
  const maxLen = Math.max(...BLOCK_DATA)
  for (let i = 0; i < maxLen; i++) for (const b of blocks) if (i < b.length) final.push(b[i])
  for (let i = 0; i < ECC_PER_BLOCK; i++) for (const e of eccs) final.push(e[i])

  // function patterns
  const matrix: boolean[][] = Array.from({ length: SIZE }, () => new Array(SIZE).fill(false))
  const reserved: boolean[][] = Array.from({ length: SIZE }, () => new Array(SIZE).fill(false))
  const setModule = (r: number, c: number, dark: boolean) => {
    if (r >= 0 && r < SIZE && c >= 0 && c < SIZE) { matrix[r][c] = dark; reserved[r][c] = true }
  }
  const finder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const inside = r >= 0 && r <= 6 && c >= 0 && c <= 6
        const dark = inside && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4))
        setModule(r0 + r, c0 + c, dark)
      }
    }
  }
  finder(0, 0)
  finder(0, SIZE - 7)
  finder(SIZE - 7, 0)

  for (let i = 0; i < SIZE; i++) {
    if (i >= 8 && i <= SIZE - 9) {
      setModule(6, i, i % 2 === 0)
      setModule(i, 6, i % 2 === 0)
    } else {
      reserved[6][i] = true
      reserved[i][6] = true
    }
  }

  for (const r of ALIGN) {
    for (const c of ALIGN) {
      if ((r === 6 && c === 6) || (r === 6 && c === SIZE - 7) || (r === SIZE - 7 && c === 6)) continue
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const ring = Math.max(Math.abs(dr), Math.abs(dc))
          setModule(r + dr, c + dc, ring !== 1)
        }
      }
    }
  }

  // dark module
  setModule(4 * VERSION + 9, 8, true)

  // format information areas (values are written later)
  for (let i = 0; i <= 8; i++) { reserved[8][i] = true; reserved[i][8] = true }
  for (let i = 0; i < 8; i++) reserved[8][SIZE - 1 - i] = true
  for (let i = 0; i < 7; i++) reserved[SIZE - 1 - i][8] = true

  // version information areas
  for (let i = 0; i < 18; i++) {
    reserved[SIZE - 11 + (i % 3)][Math.floor(i / 3)] = true
    reserved[Math.floor(i / 3)][SIZE - 11 + (i % 3)] = true
  }

  // data bits with mask 0 ((row + col) % 2 === 0)
  const totalBits = final.length * 8
  let bitIdx = 0
  const nextBit = (): boolean => {
    if (bitIdx >= totalBits) { bitIdx++; return false }
    const b = (final[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1
    bitIdx++
    return b === 1
  }
  let upward = true
  for (let col = SIZE - 1; col > 0; col -= 2) {
    if (col === 6) col = 5
    for (let i = 0; i < SIZE; i++) {
      const row = upward ? SIZE - 1 - i : i
      for (let j = 0; j < 2; j++) {
        const c = col - j
        if (reserved[row][c]) continue
        let dark = nextBit()
        if ((row + c) % 2 === 0) dark = !dark
        matrix[row][c] = dark
      }
    }
    upward = !upward
  }

  // format information, two copies (positions use row, column)
  const fmt = formatBits()
  const putFmt = (r: number, c: number, i: number) => { matrix[r][c] = ((fmt >> i) & 1) === 1 }
  for (let i = 0; i < 15; i++) {
    // first copy: around the top-left finder
    if (i < 6) putFmt(i, 8, i)
    else if (i === 6) putFmt(7, 8, i)
    else if (i === 7) putFmt(8, 8, i)
    else if (i === 8) putFmt(8, 7, i)
    else putFmt(8, 14 - i, i)
    // second copy: row 8 at the right edge (8 bits), column 8 at the bottom (7 bits,
    // the dark module sits above them at row size-8)
    if (i < 8) putFmt(8, SIZE - 1 - i, i)
    else putFmt(SIZE - 15 + i, 8, i)
  }

  // version information, two copies
  const ver = versionBits()
  for (let i = 0; i < 18; i++) {
    const dark = ((ver >> i) & 1) === 1
    matrix[SIZE - 11 + (i % 3)][Math.floor(i / 3)] = dark
    matrix[Math.floor(i / 3)][SIZE - 11 + (i % 3)] = dark
  }

  return matrix
}

/** Draw the QR text on a canvas and return a PNG data URL, or null if the text is too long. */
export function qrDataUrl(text: string, scale = 3): string | null {
  const m = qrMatrix(text)
  if (!m) return null
  const quiet = 4
  const n = SIZE + quiet * 2
  const canvas = document.createElement('canvas')
  canvas.width = n * scale
  canvas.height = n * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#000000'
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (m[r][c]) ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale)
    }
  }
  return canvas.toDataURL('image/png')
}
