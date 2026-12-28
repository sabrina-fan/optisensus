export function confirmedVersion(body: unknown): number | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const keys = Object.keys(body)
  if (keys.length !== 2 || !keys.includes('version') || !keys.includes('confirmed')) return null
  const { confirmed, version } = body as Record<string, unknown>
  return confirmed === true && validVersion(version) ? version : null
}
function validVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}
