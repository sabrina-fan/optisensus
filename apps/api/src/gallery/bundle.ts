import { randomUUID } from 'node:crypto'
import { GalleryError } from './errors.ts'
import { parseCreateTemplateBody } from './policy-template.ts'
import { recordOf } from './policy-common.ts'

// Only a server lookup of a published original can supply scope and provenance.
function publishedItem(value: unknown, id: string) {
  const item = recordOf(recordOf(value)?.item)
  const p = recordOf(item?.payload)
  if (
    !item ||
    !p ||
    item.id !== id ||
    item.source !== 'cy' ||
    item.visibility !== 'shared' ||
    item.kind !== 'cy-style'
  )
    throw new GalleryError('GALLERY_UNAUTHORIZED')
  return { item, p }
}
export function publishedTemplate(value: unknown, id: string) {
  const { item, p } = publishedItem(value, id)
  if (
    !Number.isSafeInteger(item.version) ||
    typeof item.key !== 'string' ||
    typeof item.title !== 'string' ||
    p.kind === 'engine'
  )
    throw new GalleryError('GALLERY_UNAUTHORIZED')
  const label = item.key + ' · v' + String(item.version)
  const body = {
    name: item.title + ' · ' + label + ' · ' + randomUUID().slice(0, 8),
    style: {
      entryId: null,
      name: item.title,
      library: p.library,
      kind: p.kind,
      family: p.family,
      note: p.note,
    },
    cover: { source: p.coverSource ?? 'hub-example', label },
    preview: p.previewSource ? { source: p.previewSource, label } : null,
    authorization: { status: 'authorized', scope: 'CY 随包风格 · ' + label, licenseId: id, expiresAt: null },
  }
  return parseCreateTemplateBody(body)
}
