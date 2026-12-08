/**
 * Generates sortable, collision-resistant identifiers: a millisecond timestamp prefix followed by
 * random characters. Sortable IDs keep inserts append-only in the primary-key index.
 */
const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz'
let lastTime = 0
let counter = 0

export function newId(prefix = ''): string {
  const now = Date.now()
  if (now === lastTime) {
    counter++
  } else {
    lastTime = now
    counter = 0
  }
  let random = ''
  for (let index = 0; index < 10; index++) random += alphabet[Math.floor(Math.random() * alphabet.length)]
  return `${prefix}${now.toString(36)}${counter.toString(36).padStart(2, '0')}${random}`
}
