import { createHash, randomBytes } from 'node:crypto'

const RESET_TOKEN_BYTES = 32

export function hashResetToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function newResetToken(): string {
  return randomBytes(RESET_TOKEN_BYTES).toString('base64url')
}
