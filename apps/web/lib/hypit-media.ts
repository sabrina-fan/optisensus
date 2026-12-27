import { asRecord } from './identity-client.ts'
export const mediaLimit = 64 * 1024 * 1024
export const mediaId = (id: unknown): id is string =>
  typeof id === 'string' && /^[\w:-][\w.:-]{0,159}$/u.test(id)
export const positive = (n: unknown, max = Number.MAX_SAFE_INTEGER): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= max
export function validPageRequest(request: Request, body: ArrayBuffer | undefined) {
  if (new URL(request.url).search || !body || body.byteLength > 4096) return false
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return false
  try {
    const data = asRecord(JSON.parse(new TextDecoder().decode(body)))
    return validPage(data)
  } catch {
    return false
  }
}
export function mediaType(type: string | null) {
  return type === 'video/mp4' || type === 'image/jpeg'
}
function validPage(data: Record<string, unknown> | undefined) {
  return (
    !!data &&
    Object.keys(data).length === 4 &&
    mediaId(data.turnKey) &&
    mediaId(data.grantId) &&
    mediaId(data.profileKey) &&
    positive(data.page, 200)
  )
}
