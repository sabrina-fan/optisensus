import { authorizationActive } from './domain.ts'
import { parseAuthorization, parseStyle, recordOf } from './policy-common.ts'

const libraries = new Set(['local', 'opus', 'hat9', 'showreel', 'studio', 'shotcraft'])

function hasMember(value: unknown) {
  return Array.isArray(value) && value.some((id) => typeof id === 'string' && /^[a-f0-9]{64}$/u.test(id))
}

function available(payload: Record<string, unknown>, now: Date) {
  if (payload.authorization !== undefined) {
    const auth = parseAuthorization(payload.authorization)
    if (!auth || !authorizationActive(auth, now)) return false
  }
  if (payload.codexStyle !== undefined) return payload.codexStyle === true
  const attachments = recordOf(payload.attachments)
  return hasMember(attachments?.source) || hasMember(attachments?.guide) || payload.referenceAllowed === true
}

export function bundleBookStyle(row: { sourceKey: string; title: string; payload: unknown }, now: Date) {
  const payload = recordOf(row.payload)
  if (!payload || payload.kind !== 'style' || !available(payload, now)) return undefined
  if (row.sourceKey.length > 64 || /^(?:CY|STY|BOOK|FREE)-/u.test(row.sourceKey)) return undefined
  const { library, kind, family, note } = payload
  const style = parseStyle({ name: row.title, library, kind, family, note })
  return style && libraries.has(style.library) ? style : undefined
}
