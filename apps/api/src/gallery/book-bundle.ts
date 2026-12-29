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
  if (payload.codexStyle !== undefined) {
    if (payload.codexStyle !== true) return false
    if (payload.kind === 'style') return true
  }
  return hasEvidence(payload)
}

function hasEvidence(payload: Record<string, unknown>) {
  const attachments = recordOf(payload.attachments)
  return hasMember(attachments?.source) || hasMember(attachments?.guide) || payload.referenceAllowed === true
}

export function bundleBookStyle(row: BookBundleRow, now: Date) {
  const payload = recordOf(row.payload)
  if (!payload || payload.kind !== 'style' || !available(payload, now)) return undefined
  if (row.sourceKey.length > 64 || /^(?:CY|STY|BOOK|FREE)-/u.test(row.sourceKey)) return undefined
  const { library, kind, family, note } = payload
  const style = parseStyle({ name: row.title, library, kind, family, note })
  if (!style || !libraries.has(style.library)) return undefined
  const referenceAllowed =
    payload.referenceAllowed === true &&
    typeof payload.previewSource === 'string' &&
    ['source', 'native', 'official', 'catalog'].includes(payload.previewSource)
  return { ...style, referenceAllowed }
}

export type BookBundleRow = { sourceKey: string; title: string; payload: unknown }

export function bundleBookEffect(row: BookBundleRow, now: Date) {
  const payload = recordOf(row.payload)
  if (!payload || payload.kind !== 'effect' || !available(payload, now)) return undefined
  const { library, kind, family, note } = payload
  return parseStyle({ name: row.title, library, kind, family, note })
}
