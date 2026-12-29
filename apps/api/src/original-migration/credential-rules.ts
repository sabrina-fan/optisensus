import { isRecord, isSensitiveKey } from './util.ts'

export function jsonCredentialBearing(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(jsonCredentialBearing)
  if (!isRecord(value)) return false
  return Object.entries(value).some(([key, child]) => isSensitiveKey(key) || jsonCredentialBearing(child))
}

export function textCredentialBearing(data: Buffer): boolean {
  const text = data.subarray(0, Math.min(data.length, 512 * 1024)).toString('utf8')
  return (
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/u.test(text) ||
    /(?:^|\n)\s*(?:password(?:[_-]?hash)?|passwd|passphrase|token(?!s)|access[_-]?token|refresh[_-]?token|api[_-]?key|private[_-]?key|client[_-]?secret|secret|cookie|cookies|authorization|oauth|dpapi|bearer)\s*[:=]\s*\S+/iu.test(
      text,
    )
  )
}
