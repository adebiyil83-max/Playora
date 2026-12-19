export async function deriveKey(pin: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder()
  const base = await crypto.subtle.importKey('raw', enc.encode(pin) as any, 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as any, iterations: 100000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt','decrypt']
  )
}

export async function encryptText(pin: string, text: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(pin, salt as any)
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text))
  const out = new Uint8Array(salt.length + iv.length + ct.byteLength)
  out.set(salt,0); out.set(iv, salt.length); out.set(new Uint8Array(ct), salt.length+iv.length)
  return btoa(String.fromCharCode(...out))
}

export async function decryptText(pin: string, blob: string): Promise<string> {
  const data = Uint8Array.from(atob(blob), c => c.charCodeAt(0))
  const salt = data.slice(0,16)
  const iv = data.slice(16,28)
  const ct = data.slice(28)
  const key = await deriveKey(pin, salt as any)
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct)
  return new TextDecoder().decode(pt)
}

export function hashPin(pin: string): string {
  // simple non-crypto hash for local lock (not for real security)
  let h = 0
  for (let i=0;i<pin.length;i++) h = (h*31 + pin.charCodeAt(i)) >>> 0
  return h.toString(16)
}