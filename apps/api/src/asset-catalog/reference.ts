import { randomUUID } from 'node:crypto'
import type { BusinessModels } from '@optisensus/database'
import type { AuthorizedWorkbenchScope } from '../workbench-access.service.js'
import { conflict, denied, digest, identifier, missing, type Row } from './policy.js'
import { parseReferenceInput, type ReferenceInput } from './reference-input.js'
import { lockEntry } from './publications.js'

async function mediaBinding(tx: BusinessModels, userId: string, id?: string) {
  if (!id) return {}
  const row = await tx.assetCatalogEntry.findFirst({
    where: { id, userId, status: 'active', kind: { in: ['image', 'video'] } },
  })
  if (
    !row ||
    (row.rights as Row).basis !== 'own-upload' ||
    (row.rights as Row).reference !== true ||
    !row.assetVersionId
  )
    denied()
  await lockEntry(tx, row)
  return { mediaVersion: identifier(row.assetVersionId) }
}

export async function saveReference(tx: BusinessModels, actor: AuthorizedWorkbenchScope, input: unknown) {
  if (!actor.canWrite) denied()
  const { requestId, title, ...source } = parseReferenceInput(input)
  const { workspaceId, userId, ownerNamespace, workbench } = actor
  const where = { userId, requestId }
  const requestDigest = digest('reference', ownerNamespace, title, source)
  const prior = await tx.assetCatalogEntry.findFirst({ where })
  if (prior) {
    if (prior.status !== 'active' || prior.requestDigest !== requestDigest) conflict()
    return prior
  }
  const binding = await mediaBinding(tx, userId, source.mediaEntryId)
  return tx.assetCatalogEntry.create({
    data: {
      ...where,
      requestDigest,
      workspaceId,
      ownerNamespace,
      workbench,
      id: 'cat_' + randomUUID(),
      status: 'active',
      kind: 'text',
      title,
      category: '对标资料',
      content: source.summary,
      assetVersionId: null,
      source: { ...source, ...binding, version: 'ref_' + randomUUID() },
      rights: {
        basis: 'reference-summary',
        publishSummary: source.scope === 'summary',
        reference: false,
        generation: false,
      },
    },
  })
}
type Source = Omit<ReferenceInput, 'requestId' | 'title'> & { version: string; mediaVersion?: string }
export function referenceDetail(row: Row) {
  if ((row.rights as Row).basis !== 'reference-summary' || row.publicationId) missing()
  const source = row.source as Source
  return { id: identifier(row.id), title: String(row.title), ...source }
}
export async function readReference(tx: BusinessModels, actor: AuthorizedWorkbenchScope, id: string) {
  const row = await tx.assetCatalogEntry.findFirst({
    where: { userId: actor.userId, id: identifier(id), status: 'active' },
  })
  if (!row) missing()
  return referenceDetail(row)
}
