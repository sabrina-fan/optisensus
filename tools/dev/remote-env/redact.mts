const MAX_TEXT = 240

export function redactText(raw: string): string {
  const cleaned = raw
    .replace(/(https?:\/\/)[^@\s/]+@/giu, '$1***@')
    .replace(/(Authorization:\s*Bearer\s+)[^\s]+/giu, '$1***')
    .replace(/([?&](?:sig|token|password|signature)=)[^&\s]+/giu, '$1***')
    .replace(/\s+/gu, ' ')
    .trim()
  return cleaned.length > MAX_TEXT ? `${cleaned.slice(0, MAX_TEXT)}…` : cleaned
}

export function errorCodeOf(error: unknown): string {
  if (typeof error !== 'object' || error === null || !('code' in error)) return 'UNKNOWN'
  return typeof error.code === 'string' ? error.code : 'UNKNOWN'
}

export function shortError(error: unknown): string {
  const code = errorCodeOf(error)
  const message = error instanceof Error ? error.message : String(error)
  return redactText(code === 'UNKNOWN' ? message : `${code}: ${message}`)
}
