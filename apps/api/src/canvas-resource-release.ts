import { randomUUID } from 'node:crypto'
import type { BusinessTransaction } from '@optisensus/database'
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

type ReleaseFunctionResult = {
  projectOutbox?: unknown
  personalOutbox?: unknown
  personalUsers?: unknown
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
    ['text', 'image', 'video', 'audio'].includes(value.kind) &&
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
  const message = typeof error.message === 'string' ? error.message : ''
  const meta = isRecord(error.meta) ? error.meta : undefined
  const metaMessage = typeof meta?.message === 'string' ? meta.message : ''
  const metaDetail = typeof meta?.detail === 'string' ? meta.detail : ''
  return message.includes(marker) || metaMessage.includes(marker) || metaDetail.includes(marker)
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
  let released: ReleaseFunctionResult
  try {
    const parsed: unknown = JSON.parse(releasedRow.column1)
    if (!isRecord(parsed)) invalidReleaseResponse('画布资源释放结果不是对象')
    released = parsed
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('画布资源释放结果')) throw error
    invalidReleaseResponse('画布资源释放结果不是有效 JSON')
  }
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

export function canvasDeleteRelease(canvasId: string): CanvasDocumentRelease & {
  releaseAllProject: boolean
  personalPrefix: string
} {
  return {
    projectReferences: [],
    personalTargets: [],
    releaseAllProject: true,
    personalPrefix: `canvas:${canvasId}:node:`,
  }
}

export async function drainCanvasReleasesBestEffort(
  input: {
    assetStore: Pick<
      AssetStore,
      'claimOutboxLease' | 'releaseOutboxLease' | 'holderIsActive' | 'markOutboxDone'
    >
    platform: Pick<PlatformAssetsClient, 'releaseHold'>
    caller: PlatformCaller
    scope: { workspaceId: string; ownerNamespace: string; workbench: 'ic' }
  },
  release: Pick<CanvasResourceRelease, 'projectOutbox' | 'personalOutbox'> | undefined,
): Promise<void> {
  if (!release) return
  const owner = `canvas-drain:${randomUUID()}`

  const drainRows = async (rows: readonly CanvasReleaseOutbox[]): Promise<void> => {
    for (const expected of rows) {
      try {
        const now = new Date()
        const claimed = await input.assetStore.claimOutboxLease(
          expected.outboxId,
          owner,
          now,
          new Date(now.getTime() + CANVAS_RELEASE_LEASE_MS),
          {
            where: {
              workspaceId: input.scope.workspaceId,
              ownerNamespace: input.scope.ownerNamespace,
              platformVersionId: expected.platformVersionId,
              holderId: expected.holderId,
              operation: 'release',
            },
          },
        )
        if (!claimed) continue
        try {
          if (
            claimed.id !== expected.outboxId ||
            claimed.workspaceId !== input.scope.workspaceId ||
            claimed.ownerNamespace !== input.scope.ownerNamespace ||
            claimed.platformVersionId !== expected.platformVersionId ||
            claimed.holderId !== expected.holderId ||
            claimed.operation !== 'release' ||
            claimed.status !== 'pending' ||
            typeof claimed.leaseToken !== 'string' ||
            claimed.leaseToken.length === 0
          ) {
            await input.assetStore
              .releaseOutboxLease(claimed.id, owner, claimed.leaseToken)
              .catch(() => undefined)
            continue
          }
          const active = await input.assetStore.holderIsActive({
            workspaceId: input.scope.workspaceId,
            ownerNamespace: input.scope.ownerNamespace,
            workbench: input.scope.workbench,
            holderId: claimed.holderId,
            platformVersionId: claimed.platformVersionId,
          })
          if (!active) {
            await input.platform.releaseHold(input.caller, claimed.platformVersionId, claimed.holderId)
          }
          await input.assetStore.markOutboxDone(claimed.id, {
            now: new Date(),
            fence: { owner, token: claimed.leaseToken },
          })
        } catch {
          await input.assetStore
            .releaseOutboxLease(claimed.id, owner, claimed.leaseToken)
            .catch(() => undefined)
        }
      } catch {
        // 租约领取失败时保留 pending，交给共享 Worker 继续核对与重试。
      }
    }
  }

  try {
    await drainRows(release.projectOutbox)
  } catch {
    // 业务事务已经提交；对账不可用不能把成功写入报成失败。
  }
  try {
    await drainRows(release.personalOutbox)
  } catch {
    // 业务事务已经提交；对账不可用不能把成功写入报成失败。
  }
}
