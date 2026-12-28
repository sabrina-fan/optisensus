import { randomUUID } from 'node:crypto'
import type { BusinessTransaction } from '@optisensus/database'
import type { HoldOutboxRecord } from './asset-records.js'
import type { AssetStore } from './asset-store.ts'
import { CanvasError, diffCanvasNodeResources } from './canvas/index.ts'
import { snapshotDigest } from './personal-assets/canonical.ts'
import type { PersonalAssetRecord } from './personal-assets/types.ts'
import type { PlatformAssetsClient, PlatformCaller } from './platform-assets.client.ts'

type CanvasProjectReferenceRelease = {
  assetId: string
  referenceId: string
  outboxId: string
}

export type CanvasDocumentRelease = {
  projectReferences: CanvasProjectReferenceRelease[]
  personalTargets: string[]
}

export type CanvasReleaseOutbox = {
  outboxId: string
  platformVersionId: string
  holderId: string
}

export type CanvasPersonalSnapshot = {
  userId: string
  entries: PersonalAssetRecord[]
  snapshotKey: string
}

export type CanvasResourceRelease = {
  projectOutbox: CanvasReleaseOutbox[]
  personalOutbox: CanvasReleaseOutbox[]
  personalUsers: CanvasPersonalSnapshot[]
}

export type CanvasReleaseScope = {
  canvasId: string
  workspaceId: string
  ownerNamespace: string
  workbench: 'ic'
  now?: Date
}

const CANVAS_RELEASE_LEASE_MS = 60_000

function invalidReleaseResponse(message: string): never {
  throw new Error(message)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPersonalReference(value: unknown): boolean {
  if (!isRecord(value)) return false
  return typeof value.id === 'string' && typeof value.target === 'string' && typeof value.state === 'string'
}

function isPersonalEntry(value: unknown): value is PersonalAssetRecord {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.kind === 'string' &&
    ['text', 'image', 'video', 'audio', 'model'].includes(value.kind) &&
    typeof value.status === 'string' &&
    Array.isArray(value.tags) &&
    Array.isArray(value.references) &&
    value.references.every(isPersonalReference)
  )
}

export function parseCanvasPersonalSnapshot(value: unknown): CanvasPersonalSnapshot | undefined {
  if (!isRecord(value)) return undefined
  if (
    typeof value.userId !== 'string' ||
    value.userId.length === 0 ||
    !Array.isArray(value.entries) ||
    !value.entries.every(isPersonalEntry) ||
    typeof value.snapshotKey !== 'string' ||
    !/^[0-9a-f]{32}$/u.test(value.snapshotKey)
  ) {
    return undefined
  }
  return {
    userId: value.userId,
    entries: value.entries,
    snapshotKey: value.snapshotKey,
  }
}

export function databaseErrorHasMarker(error: unknown, marker: string): boolean {
  if (!isRecord(error) || error.code !== 'P2010') return false
  const meta = isRecord(error.meta) ? error.meta : undefined
  return [error.message, meta?.message, meta?.detail].some(
    (value) => typeof value === 'string' && value.includes(marker),
  )
}

export function canvasDocumentRelease(
  canvasId: string,
  previous: unknown,
  next: unknown,
): CanvasDocumentRelease {
  const diff = diffCanvasNodeResources(previous, next)
  return {
    projectReferences: diff.releasedAssetReferences.map((reference) => ({
      assetId: reference.assetId,
      referenceId: reference.referenceId,
      outboxId: `out_${randomUUID()}`,
    })),
    personalTargets: diff.changedNodeIds.map((nodeId) => `canvas:${canvasId}:node:${nodeId}`),
  }
}

function outboxList(value: unknown, label: string): CanvasReleaseOutbox[] {
  if (!Array.isArray(value)) invalidReleaseResponse(`${label} 不是数组`)
  const rows: CanvasReleaseOutbox[] = []
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item.outboxId !== 'string' ||
      item.outboxId.length === 0 ||
      typeof item.platformVersionId !== 'string' ||
      item.platformVersionId.length === 0 ||
      typeof item.holderId !== 'string' ||
      item.holderId.length === 0
    ) {
      invalidReleaseResponse(`${label} 包含无效条目`)
    }
    rows.push({
      outboxId: item.outboxId,
      platformVersionId: item.platformVersionId,
      holderId: item.holderId,
    })
  }
  return rows
}

function snapshotUsers(value: unknown): CanvasPersonalSnapshot[] {
  if (!Array.isArray(value)) invalidReleaseResponse('personalUsers 不是数组')
  const users: CanvasPersonalSnapshot[] = []
  for (const item of value) {
    const parsed = parseCanvasPersonalSnapshot(item)
    if (!parsed) invalidReleaseResponse('personalUsers 包含无效快照')
    users.push(parsed)
  }
  return users
}

export async function releaseCanvasResourcesInTransaction(
  transaction: Pick<BusinessTransaction, '$queryRaw'>,
  scope: CanvasReleaseScope,
  input: CanvasDocumentRelease & { releaseAllProject?: boolean; personalPrefix?: string; now?: Date },
): Promise<CanvasResourceRelease> {
  const now = input.now ?? scope.now ?? new Date()
  const payload = {
    canvasId: scope.canvasId,
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectReferences: input.projectReferences,
    personalTargets: input.personalTargets,
    releaseAllProject: input.releaseAllProject ?? false,
    ...(input.personalPrefix === undefined ? {} : { personalPrefix: input.personalPrefix }),
    now: now.toISOString(),
  }
  const [releasedRow] = await transaction.$queryRaw<{ column1: string | null }[]>`
    VALUES (business.release_ic_canvas_resources(${JSON.stringify(payload)}::jsonb)::text)
  `
  if (typeof releasedRow?.column1 !== 'string') {
    invalidReleaseResponse('画布资源释放函数未返回结果')
  }
  return releaseFromJson(releasedRow.column1)
}

function releaseFromJson(source: string): CanvasResourceRelease {
  let released: unknown
  try {
    released = JSON.parse(source)
  } catch {
    invalidReleaseResponse('画布资源释放结果不是有效 JSON')
  }
  if (!isRecord(released)) invalidReleaseResponse('画布资源释放结果不是对象')
  return {
    projectOutbox: outboxList(released.projectOutbox, 'projectOutbox'),
    personalOutbox: outboxList(released.personalOutbox, 'personalOutbox'),
    personalUsers: snapshotUsers(released.personalUsers),
  }
}

export async function writeCanvasPersonalReceiptsInTransaction(
  transaction: Pick<BusinessTransaction, '$queryRaw'>,
  scope: Omit<CanvasReleaseScope, 'now'>,
  users: readonly CanvasPersonalSnapshot[],
  now = new Date(),
): Promise<void> {
  const byUser = new Map<string, CanvasPersonalSnapshot>()
  for (const user of users) byUser.set(user.userId, user)
  if (byUser.size === 0) return
  const receipts = [...byUser.values()]
    .sort((left, right) => left.userId.localeCompare(right.userId))
    .map((user) => {
      const snapshot = snapshotDigest(user.entries)
      return {
        userId: user.userId,
        receiptId: `prc_${randomUUID()}`,
        snapshotKey: user.snapshotKey,
        digest: snapshot.digest,
        entryCount: snapshot.entryCount,
      }
    })
  const payload = {
    canvasId: scope.canvasId,
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    now: now.toISOString(),
    receipts,
  }
  try {
    await transaction.$queryRaw`
      VALUES (business.write_ic_personal_receipts(${JSON.stringify(payload)}::jsonb))
    `
  } catch (error) {
    if (databaseErrorHasMarker(error, 'IC011_PERSONAL_RECEIPT_STALE')) {
      throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
    }
    throw error
  }
}

export async function releaseDeletedCanvas(
  transaction: Pick<BusinessTransaction, '$queryRaw'>,
  scope: Omit<CanvasReleaseScope, 'now'>,
): Promise<CanvasResourceRelease> {
  const now = new Date()
  const release = await releaseCanvasResourcesInTransaction(
    transaction,
    { ...scope, now },
    {
      projectReferences: [],
      personalTargets: [],
      releaseAllProject: true,
      personalPrefix: 'canvas:' + scope.canvasId + ':node:',
    },
  )
  await writeCanvasPersonalReceiptsInTransaction(transaction, scope, release.personalUsers, now)
  return release
}

type ReleaseServices = {
  assetStore: Pick<
    AssetStore,
    'claimOutboxLease' | 'releaseOutboxLease' | 'holderIsActive' | 'markOutboxDone'
  >
  platform: Pick<PlatformAssetsClient, 'releaseHold'>
  caller: PlatformCaller
  scope: { workspaceId: string; ownerNamespace: string; workbench: 'ic' }
}

function matchesRelease(
  scope: ReleaseServices['scope'],
  expected: CanvasReleaseOutbox,
  row: HoldOutboxRecord,
) {
  return (
    row.id === expected.outboxId &&
    row.workspaceId === scope.workspaceId &&
    row.ownerNamespace === scope.ownerNamespace &&
    row.platformVersionId === expected.platformVersionId &&
    row.holderId === expected.holderId &&
    row.operation === 'release' &&
    row.status === 'pending'
  )
}

async function drainRelease(
  { assetStore, scope, caller, platform }: ReleaseServices,
  expected: CanvasReleaseOutbox,
  owner: string,
) {
  const now = new Date()
  const { holderId, platformVersionId, outboxId } = expected
  const row = await assetStore.claimOutboxLease(
    outboxId,
    owner,
    now,
    new Date(now.getTime() + CANVAS_RELEASE_LEASE_MS),
    {
      where: {
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        holderId,
        platformVersionId,
        operation: 'release',
      },
    },
  )
  if (!row || row.leaseOwner !== owner || !row.leaseToken) return
  const token = row.leaseToken
  if (!matchesRelease(scope, expected, row)) {
    await assetStore.releaseOutboxLease(row.id, owner, token)
    return
  }
  try {
    if (!(await assetStore.holderIsActive({ ...scope, holderId, platformVersionId }))) {
      await platform.releaseHold(caller, platformVersionId, holderId)
    }
    if (await assetStore.markOutboxDone(row.id, { fence: { owner, token } })) return
  } catch {
    // 保留 pending，交给 Worker 接续。
  }
  await assetStore.releaseOutboxLease(row.id, owner, token)
}

export async function drainCanvasReleasesBestEffort(
  source: ReleaseServices | (() => Promise<ReleaseServices>),
  release: Pick<CanvasResourceRelease, 'projectOutbox' | 'personalOutbox'> | undefined,
): Promise<void> {
  if (!release) return
  const rows = [...release.projectOutbox, ...release.personalOutbox]
  if (!rows.length) return
  // 业务事务已提交。资源服务初始化失败不得转成删除失败，出箱记录由 Worker 接手。
  let services: ReleaseServices
  try {
    services = typeof source === 'function' ? await source() : source
  } catch {
    return
  }
  const owner = 'canvas-drain:' + randomUUID()
  for (const row of rows) {
    await drainRelease(services, row, owner).catch(() => undefined)
  }
}
