const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** Standard base64 with padding. Written out because not every JS runtime provides btoa. */
export function toBase64(bytes: Uint8Array): string {
  const parts: string[] = []
  let chunk = ''
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index]!
    const b = bytes[index + 1]
    const c = bytes[index + 2]
    const triple = (a << 16) | ((b ?? 0) << 8) | (c ?? 0)
    chunk += alphabet[(triple >> 18) & 63]! + alphabet[(triple >> 12) & 63]! + (b === undefined ? '=' : alphabet[(triple >> 6) & 63]!) + (c === undefined ? '=' : alphabet[triple & 63]!)
    // Flush periodically so very large files do not build one enormous rope string.
    if (chunk.length >= 8192) {
      parts.push(chunk)
      chunk = ''
    }
  }
  parts.push(chunk)
  return parts.join('')
}
