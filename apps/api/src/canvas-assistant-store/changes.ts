import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { BusinessModels, BusinessTransaction, ConnectedBusinessClient } from '@optisensus/database'
import { CanvasError, parseCanvasDocument, type CanvasDocument, type CanvasProject } from '../canvas/index.js'
import { drainCanvasReleasesBestEffort, type CanvasResourceRelease } from '../canvas-resource-release.js'
import { commitResources, planResources } from './resources.js'
import { withAssistantHolds, type AssistantStorage, type PreparedResources } from './resource-holds.js'
import {
  assertChangeWithinAllowedNodes,
  assistantFail,
  type AssistantChangeStatus,
  type AssistantChangeView,
  type AssistantGrantRecord,
  type AssistantOperation,
  type AssistantScope,
} from '../canvas-assistant/index.js'
import { projectView, scopeWhere as canvasScopeWhere } from '../canvas-store-records.js'
import {
  changeDetail,
  changeView,
  grantRecordView,
  scopeWhere,
  type Row,
  type ChangeTargetInput,
} from './records.js'
import { verifyTurnBinding, type CheckMediaAccess } from './turn-binding.js'
import { confirmedTitle, restoredTitle } from './title.js'

type ChangeClient = BusinessModels
type ChangeTransaction = BusinessModels

export type CreateChangeRecordInput = {
  scope: AssistantScope
  canvasId: string
  grantId: string
  baseVersion: number
  summary: string
  operations: readonly AssistantOperation[]
  beforeDocument: unknown
  afterDocument: unknown
}

export type ConfirmChangeInput = ChangeTargetInput & {
  expectedVersion?: number
  adoptSuggestedTitle?: true
  checkMedia?: CheckMediaAccess
  storage?: () => Promise<AssistantStorage>
  onCommitted?: (release: CanvasResourceRelease) => Promise<void>
}
export type UndoChangeInput = ChangeTargetInput & {
  expectedVersion?: number
  storage?: () => Promise<AssistantStorage>
  onCommitted?: (release: CanvasResourceRelease) => Promise<void>
}

function changeDataFrom(document: unknown): CanvasDocument {
  try {
    return parseCanvasDocument(document)
  } catch (error) {
    if (error instanceof CanvasError) {
      return assistantFail('ASSISTANT_ILLEGAL_STRUCTURE', `画布变更结构不合法：${error.message}`)
    }
    throw error
  }
}

export async function createChangeRecord(
  client: BusinessModels,
  input: CreateChangeRecordInput,
  source: 'direct' | 'turn',
): Promise<AssistantChangeView> {
  const now = new Date()
  const row = await client.canvasAssistantChange.create({
    data: {
      id: `chg_${randomUUID()}`,
      ...scopeWhere(input.scope),
      canvasId: input.canvasId,
      grantId: input.grantId,
      baseVersion: input.baseVersion,
      status: 'pending',
      summary: input.summary,
      operations:
        source === 'direct' ? input.operations.map((op) => ({ ...op, source })) : [...input.operations],
      beforeDocument: input.beforeDocument,
      afterDocument: input.afterDocument,
      appliedVersion: null,
      createdAt: now,
      updatedAt: now,
      confirmedAt: null,
      undoneAt: null,
    },
  })
  return changeView(row)
}

export async function listChangeRecords(
  client: ChangeClient,
  input: { scope: AssistantScope; canvasId: string; status?: AssistantChangeStatus; limit: number },
): Promise<AssistantChangeView[]> {
  const rows = await client.canvasAssistantChange.findMany({
    where: {
      ...scopeWhere(input.scope),
      canvasId: input.canvasId,
      ...(input.status === undefined ? {} : { status: input.status }),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: input.limit,
  })
  return rows.map(changeView)
}

async function changeRow(client: ChangeClient, input: ChangeTargetInput): Promise<Row> {
  const row = await client.canvasAssistantChange.findFirst({
    where: { id: input.changeId, ...scopeWhere(input.scope), canvasId: input.canvasId },
  })
  if (!row) return assistantFail('ASSISTANT_CHANGE_NOT_FOUND', '画布变更不存在或无权访问')
  return row
}

export async function getChangeRecord(
  client: ChangeClient,
  input: ChangeTargetInput,
): Promise<ReturnType<typeof changeDetail>> {
  return changeDetail(await changeRow(client, input))
}

async function activeCanvas(
  transaction: ChangeTransaction,
  input: { scope: AssistantScope; canvasId: string },
): Promise<Row> {
  const row = await transaction.canvasProject.findFirst({
    where: { id: input.canvasId, ...canvasScopeWhere(input.scope), status: 'active' },
  })
  if (!row) return assistantFail('ASSISTANT_CHANGE_STALE', '画布不存在或已变化')
  return row
}

export async function lockActiveGrant(
  transaction: ChangeTransaction,
  input: { scope: AssistantScope; canvasId: string; grantId: string },
) {
  // Serialize with revocation until the canvas and pending status commit together.
  const locked = await transaction.canvasAssistantGrant.updateMany({
    where: { id: input.grantId, ...scopeWhere(input.scope), canvasId: input.canvasId, status: 'active' },
    data: { status: 'active' },
  })
  if (!locked.count) return assistantFail('ASSISTANT_GRANT_REVOKED', '画布助手授权已撤销')
}

async function requireActiveGrant(
  transaction: ChangeTransaction,
  input: { scope: AssistantScope; canvasId: string; grantId: string },
): Promise<AssistantGrantRecord> {
  await lockActiveGrant(transaction, input)
  const grant = await transaction.canvasAssistantGrant.findFirst({
    where: { id: input.grantId, ...scopeWhere(input.scope), canvasId: input.canvasId },
  })
  if (!grant || grant.status !== 'active') {
    return assistantFail('ASSISTANT_GRANT_REVOKED', '画布助手授权已撤销，变更不能继续执行')
  }
  return grantRecordView(grant)
}

function versionField(row: Row): number {
  if (typeof row.version === 'number' && Number.isSafeInteger(row.version) && row.version >= 1)
    return row.version
  throw new Error('画布记录版本字段损坏')
}

async function writeCanvasVersion(
  transaction: ChangeTransaction,
  input: {
    scope: AssistantScope
    canvasId: string
    existing: Row
    expectedVersion: number
    document: unknown
    name: string | undefined
  },
): Promise<CanvasProject> {
  const data = {
    document: changeDataFrom(input.document),
    ...(input.name === undefined ? {} : { name: input.name }),
    version: input.expectedVersion + 1,
    updatedAt: new Date(),
  }
  const updated = await transaction.canvasProject.updateMany({
    where: {
      id: input.canvasId,
      ...canvasScopeWhere(input.scope),
      status: 'active',
      version: input.expectedVersion,
      name: String(input.existing.name),
    },
    data,
  })
  if (updated.count === 0) return assistantFail('ASSISTANT_CHANGE_STALE', '画布版本已变化，请重新生成变更')
  return projectView({ ...input.existing, ...data })
}

async function writeChangeStatus(
  transaction: ChangeTransaction,
  input: {
    scope: AssistantScope
    canvasId: string
    changeId: string
    existing: Row
    expectedStatus: AssistantChangeStatus
    data: Row
  },
): Promise<AssistantChangeView> {
  const updated = await transaction.canvasAssistantChange.updateMany({
    where: {
      id: input.changeId,
      ...scopeWhere(input.scope),
      canvasId: input.canvasId,
      status: input.expectedStatus,
    },
    data: input.data,
  })
  if (updated.count === 0) return assistantFail('ASSISTANT_CHANGE_STATE_CONFLICT', '画布变更状态已变化')
  return changeView({ ...input.existing, ...input.data })
}

function pendingVersion(row: Row, expectedVersion: number | undefined): number {
  const baseVersion = versionField({ version: row.baseVersion })
  if (expectedVersion !== undefined && expectedVersion !== baseVersion) {
    return assistantFail('ASSISTANT_CHANGE_STALE', '画布版本已变化，请重新生成变更')
  }
  return baseVersion
}

type Action = { kind: 'confirm'; input: ConfirmChangeInput } | { kind: 'undo'; input: UndoChangeInput }
type Result = { change: AssistantChangeView; canvas: CanvasProject }

async function lockedCanvas(tx: BusinessTransaction, input: ChangeTargetInput, expectedVersion: number) {
  const key = { ...input.scope, canvasId: input.canvasId }
  const [locked] = await tx.$queryRaw<{ column1: boolean }[]>`
    VALUES (business.lock_canvas_project(${JSON.stringify(key)}::jsonb))
  `
  if (!locked?.column1) return assistantFail('ASSISTANT_CHANGE_STALE', '画布不存在或已变化')
  const canvas = await activeCanvas(tx, input)
  if (versionField(canvas) !== expectedVersion) {
    return assistantFail('ASSISTANT_CHANGE_STALE', '画布版本已变化，请重新生成变更')
  }
  return canvas
}

async function confirmContext(tx: BusinessTransaction, input: ConfirmChangeInput, existing: Row) {
  if (existing.status !== 'pending') {
    return assistantFail('ASSISTANT_CHANGE_STATE_CONFLICT', '只有待确认的变更可以确认')
  }
  const expectedVersion = pendingVersion(existing, input.expectedVersion)
  const grant = await requireActiveGrant(tx, {
    scope: input.scope,
    canvasId: input.canvasId,
    grantId: String(existing.grantId),
  })
  const canvas = await lockedCanvas(tx, input, expectedVersion)
  const from = changeDataFrom(canvas.document)
  if (!isDeepStrictEqual(from, changeDataFrom(existing.beforeDocument))) {
    return assistantFail('ASSISTANT_CHANGE_STALE', '画布原始内容已变化，请重新生成变更')
  }
  const to = changeDataFrom(existing.afterDocument)
  assertChangeWithinAllowedNodes(from, to, new Set(grant.allowedNodeIds))
  const mode = await verifyTurnBinding(tx, grant, existing, String(canvas.name), input.checkMedia)
  const name = () => confirmedTitle(tx, grant, existing, canvas, { mode, adopt: input.adoptSuggestedTitle })
  return { canvas, from, to, expectedVersion, name }
}

async function undoContext(tx: BusinessTransaction, input: UndoChangeInput, existing: Row) {
  if (existing.status !== 'applied') {
    return assistantFail('ASSISTANT_CHANGE_STATE_CONFLICT', '只有已确认的变更可以撤销')
  }
  const expectedVersion = versionField({ version: existing.appliedVersion })
  if (input.expectedVersion !== undefined && input.expectedVersion !== expectedVersion) {
    return assistantFail('ASSISTANT_CHANGE_STALE', '画布已继续变化，无法撤销该变更')
  }
  const canvas = await lockedCanvas(tx, input, expectedVersion)
  const from = changeDataFrom(existing.afterDocument)
  const to = changeDataFrom(existing.beforeDocument)
  if (!isDeepStrictEqual(changeDataFrom(canvas.document), from)) {
    return assistantFail('ASSISTANT_CHANGE_STALE', '画布已继续变化，无法撤销该变更')
  }
  const name = () => restoredTitle(tx, input, existing, canvas)
  return { canvas, from, to, expectedVersion, name }
}

async function transition(tx: BusinessTransaction, action: Action, prepared?: PreparedResources) {
  const { input } = action
  const existing = await changeRow(tx, input)
  const context =
    action.kind === 'confirm'
      ? await confirmContext(tx, action.input, existing)
      : await undoContext(tx, action.input, existing)
  const resources = await planResources(tx, input, existing, context, prepared)
  if (!prepared && resources.plan.some((ref) => ref.state === 'released')) {
    return { kind: 'reserve' as const, plan: resources.plan }
  }
  const canvas = await writeCanvasVersion(tx, {
    ...input,
    existing: context.canvas,
    expectedVersion: context.expectedVersion,
    document: context.to,
    name: await context.name(),
  })
  const now = new Date()
  const { release, releasedResources } = await commitResources(tx, resources, now)
  const change = await writeChangeStatus(tx, {
    ...input,
    existing,
    expectedStatus: resources.key.status,
    data:
      action.kind === 'confirm'
        ? {
            status: 'applied',
            appliedVersion: canvas.version,
            confirmedAt: now,
            updatedAt: now,
            releasedResources,
          }
        : { status: 'undone', undoneAt: now, updatedAt: now },
  })
  return { kind: 'committed' as const, result: { change, canvas }, release }
}

async function notifyRelease(input: ConfirmChangeInput | UndoChangeInput, release: CanvasResourceRelease) {
  if (input.onCommitted) return input.onCommitted(release)
  if (!input.storage || !(release.projectOutbox.length || release.personalOutbox.length)) return
  await drainCanvasReleasesBestEffort(await input.storage(), release)
}

async function applyChange(client: ConnectedBusinessClient, action: Action): Promise<Result> {
  const attempt = (prepared?: PreparedResources) =>
    client.$transaction((tx) => transition(tx, action, prepared))
  const first = await attempt()
  const outcome =
    first.kind === 'reserve' ? await withAssistantHolds(action.input.storage, first.plan, attempt) : first
  if (outcome.kind !== 'committed') return assistantFail('ASSISTANT_CHANGE_STALE', '画布引用已变化')
  await notifyRelease(action.input, outcome.release).catch(() => undefined)
  return outcome.result
}

export function confirmChangeRecord(client: ConnectedBusinessClient, input: ConfirmChangeInput) {
  return applyChange(client, { kind: 'confirm', input })
}

export function undoChangeRecord(client: ConnectedBusinessClient, input: UndoChangeInput) {
  return applyChange(client, { kind: 'undo', input })
}

export async function rejectChangeRecord(
  client: ConnectedBusinessClient,
  input: ChangeTargetInput,
): Promise<AssistantChangeView> {
  return client.$transaction(async (transaction) => {
    const existing = await changeRow(transaction, input)
    if (existing.status !== 'pending') {
      return assistantFail('ASSISTANT_CHANGE_STATE_CONFLICT', '只有待确认的变更可以拒绝')
    }
    const now = new Date()
    return writeChangeStatus(transaction, {
      ...input,
      existing,
      expectedStatus: 'pending',
      data: { status: 'rejected', updatedAt: now },
    })
  })
}
