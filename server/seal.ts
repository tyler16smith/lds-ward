import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

/** Null unless it's 32 bytes in base64, which is what `openssl rand -base64 32` makes. */
function key() {
  const bytes = Buffer.from(process.env.CONNECTION_ENCRYPTION_KEY?.trim() ?? '', 'base64')
  return bytes.length === 32 ? bytes : null
}

export const canSeal = () => key() !== null

/**
 * Encrypts something we have to read back, like Google's tokens. `context` says what it belongs to,
 * and it only opens with the same one, so a value copied to someone else's row is useless.
 */
export function seal(context: string, value: unknown) {
  const secret = key()
  if (!secret) throw new Error('CONNECTION_ENCRYPTION_KEY must be 32 bytes in base64.')
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', secret, iv).setAAD(Buffer.from(context))
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
  return ['v1', iv, cipher.getAuthTag(), body].map((part) => (typeof part === 'string' ? part : part.toString('base64url'))).join('.')
}

/** Null if it was sealed with another key or for something else, or was changed. */
export function unseal<T>(context: string, sealed: string): T | null {
  const secret = key()
  const [version, iv, tag, body] = sealed.split('.')
  if (!secret || version !== 'v1' || !iv || !tag || !body) return null
  try {
    const cipher = createDecipheriv('aes-256-gcm', secret, Buffer.from(iv, 'base64url'), { authTagLength: 16 })
      .setAAD(Buffer.from(context))
      .setAuthTag(Buffer.from(tag, 'base64url'))
    return JSON.parse(cipher.update(body, 'base64url', 'utf8') + cipher.final('utf8')) as T
  } catch {
    return null
  }
}
