import { isDeepStrictEqual } from 'node:util'
import type { BusinessTransaction } from '@optisensus/database'
import { CanvasError, diffCanvasNodeResources, type CanvasDocument } from '../canvas/index.js'
import { assistantFail } from '../canvas-assistant/errors.js'
import {
  canvasDocumentRelease,
  databaseErrorHasMarker,
  parseCanvasPersonalSnapshot,
  releaseCanvasResourcesInTransaction,
  writeCanvasPersonalReceiptsInTransaction,
  type CanvasResourceRelease,
} from '../canvas-resource-release.js'
import { isRecord } from '../mp-005-contract.js'
import type { ChangeTargetInput, Row } from './records.js'
import type { AssistantReference, PreparedResources } from './resource-holds.js'

type Query = Pick<BusinessTransaction, '$queryRaw'>
type Key = ChangeTargetInput['scope'] & {
  canvasId: string
  changeId: string
  status: 'pending' | 'applied'
  introduced: string[]
}
type Resources = PreparedResources & { key: Key; previous: unknown; from: CanvasDocument; to: CanvasDocument }

function conflict(): never {
  return assistantFail('ASSISTANT_CHANGE_STALE', '画布素材引用已变化')
}

function databaseFailure(error: unknown): never {
  if (databaseErrorHasMarker(error, 'IC011_STALE_RESOURCE')) return conflict()
  if (databaseErrorHasMarker(error, 'IC011_INVALID_RESOURCE'))
    throw new CanvasError('INVALID_CANVAS_INPUT', '画布素材或引用不可用')
  throw error
}

function isReference(row: unknown): row is AssistantReference {
  if (!isRecord(row) || typeof row.referenceId !== 'string' || typeof row.holderId !== 'string') return false
  if (row.state !== 'active' && row.state !== 'released') return false
  if (row.kind === 'project') return typeof row.versionId === 'string'
  if (row.kind !== 'personal' || typeof row.target !== 'string') return false
  return validPersonalVersion(row)
}

function validPersonalVersion(row: Row) {
  return (
    Number.isSafeInteger(row.generation) &&
    Number(row.generation) >= 1 &&
    (row.versionId === null || typeof row.versionId === 'string')
  )
}

function introducedNodes(from: CanvasDocument, to: CanvasDocument) {
  const changed = new Set(diffCanvasNodeResources(to, from).changedNodeIds)
  return to.nodes
    .filter((node) => {
      if (!changed.has(node.id)) return false
      const m = node.metadata
      return (
        m.assetReference !== undefined ||
        m.sourceAssetReference !== undefined ||
        m.importRequestId !== undefined ||
        (typeof m.storageKey === 'string' && m.storageKey.startsWith('canvas-personal:'))
      )
    })
    .map((node) => node.id)
}

async function readPlan(tx: Query, key: Key): Promise<AssistantReference[]> {
  const [row] = await tx.$queryRaw<{ column1: string }[]>`
    VALUES (business.ic_assistant_resource_plan(${JSON.stringify(key)}::jsonb)::text)
  `.catch(databaseFailure)
  const plan: unknown = JSON.parse(row!.column1)
  if (!Array.isArray(plan) || !plan.every(isReference)) throw new Error('画布助手引用计划无效')
  return plan
}

export async function planResources(
  tx: Query,
  input: ChangeTargetInput,
  existing: Row,
  docs: { from: CanvasDocument; to: CanvasDocument },
  prepared?: PreparedResources,
) {
  const { scope, canvasId, changeId } = input
  const status = existing.status === 'pending' ? 'pending' : 'applied'
  const introduced = status === 'pending' ? introducedNodes(docs.from, docs.to) : []
  const key: Key = { ...scope, canvasId, changeId, status, introduced }
  const previous = status === 'applied' ? existing.releasedResources : null
  const plan = previous || introduced.length ? await readPlan(tx, key) : []
  if (prepared && !isDeepStrictEqual(plan, prepared.plan)) return conflict()
  return { key, previous, ...docs, plan, reservations: prepared?.reservations ?? [] }
}

function appendPending(release: CanvasResourceRelease, previous: unknown) {
  if (!isRecord(previous) || !Array.isArray(previous.references)) return
  for (const row of previous.references) {
    if (!isRecord(row) || typeof row.outboxId !== 'string') continue
    if (typeof row.versionId !== 'string' || typeof row.holderId !== 'string') return conflict()
    const rows = row.kind === 'project' ? release.projectOutbox : release.personalOutbox
    rows.push({ outboxId: row.outboxId, holderId: row.holderId, platformVersionId: row.versionId })
  }
}

async function applyResources(tx: Query, resources: Resources, release: CanvasResourceRelease) {
  const { key, plan, reservations } = resources
  const payload = { ...key, plan, reservations }
  const [row] = await tx.$queryRaw<{ column1: string }[]>`
    VALUES (business.apply_ic_assistant_resources(${JSON.stringify(payload)}::jsonb)::text)
  `.catch(databaseFailure)
  const result: unknown = JSON.parse(row!.column1)
  if (!isRecord(result) || !Array.isArray(result.personalUsers)) throw new Error('画布助手引用结果无效')
  for (const user of result.personalUsers) {
    const parsed = parseCanvasPersonalSnapshot(user)
    if (!parsed) throw new Error('画布助手个人库快照无效')
    release.personalUsers.push(parsed)
  }
  if (key.status === 'pending' && !isRecord(result.releasedResources)) return conflict()
  return result.releasedResources
}

export async function commitResources(tx: Query, resources: Resources, now: Date) {
  const { key, from, to, plan, previous } = resources
  const releasing = canvasDocumentRelease(key.canvasId, from, to)
  const kept = new Set(plan.filter((r) => r.state === 'active').map((r) => r.target))
  releasing.personalTargets = releasing.personalTargets.filter((target) => !kept.has(target))
  const release = await releaseCanvasResourcesInTransaction(tx, key, { ...releasing, now })
  const releasedResources = await applyResources(tx, resources, release)
  // Personal receipts must see the final state if a replacement both releases and restores.
  await writeCanvasPersonalReceiptsInTransaction(tx, key, release.personalUsers, now)
  appendPending(release, previous)
  return { release, releasedResources }
}
