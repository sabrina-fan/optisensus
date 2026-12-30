import { bindSource, resolveSnapshotMedia, resolvedMedia, usedReferences } from './canvas-clipboard-assets.ts'
import { pasteClipboardSnapshot } from './canvas-clipboard-paste.ts'
import { compensateReservations, type CanvasReservation } from './canvas-hold-reservations.js'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { accessFail } from './access-policy.ts'
import type { AssetStore } from './asset-store.ts'
import type { CanvasStore } from './canvas-store.ts'
import { CanvasError, type CanvasProject } from './canvas/index.ts'
import {
  createClipboardSnapshot,
  parseClipboardSnapshotPayload,
  type ClipboardPasteViewport,
} from './canvas-clipboard-snapshot.ts'
import type { PlatformAssetsClient, PlatformCaller } from './platform-assets.client.ts'
import type { AuthorizedWorkbenchScope } from './workbench-access.service.ts'

type ClipboardStore = Pick<
  CanvasStore,
  | 'open'
  | 'clipboardSnapshotCreate'
  | 'clipboardSnapshotFind'
  | 'clipboardSnapshotDelete'
  | 'clipboardSnapshotPurgeExpired'
  | 'clipboardPasteFind'
  | 'clipboardPasteCommit'
>

type ClipboardAssets = AssetStore

type ClipboardPlatform = Pick<PlatformAssetsClient, 'getVersion' | 'acquireHold' | 'releaseHold'>

type ClipboardScope = AuthorizedWorkbenchScope & { workbench: 'ic' }

const DEFAULT_TTL_SECONDS = 24 * 60 * 60
const MAX_TTL_SECONDS = 30 * 24 * 60 * 60

function clipboardTtlSeconds(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.OPTISENSUS_CANVAS_CLIPBOARD_TTL_SECONDS
  if (raw === undefined || raw === '') return DEFAULT_TTL_SECONDS
  if (!/^[1-9]\d{0,9}$/u.test(raw)) return DEFAULT_TTL_SECONDS
  const parsed = Number(raw)
  return Number.isSafeInteger(parsed) && parsed <= MAX_TTL_SECONDS ? parsed : DEFAULT_TTL_SECONDS
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function clipboardToken(): string {
  return `cbc_${randomBytes(32).toString('base64url')}`
}

function scopeOf(scope: ClipboardScope) {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
}

function requestDigest(
  tokenHash: string,
  targetCanvasId: string,
  targetVersion: number,
  viewport: ClipboardPasteViewport,
): string {
  return sha256(
    JSON.stringify([
      tokenHash,
      targetCanvasId,
      targetVersion,
      viewport.x,
      viewport.y,
      viewport.k,
      viewport.width,
      viewport.height,
    ]),
  )
}

function validateSnapshotScope(
  snapshot: {
    workspaceId: string
    ownerNamespace: string
    workbench: string
    userId: string
  },
  scope: ClipboardScope,
): boolean {
  return (
    snapshot.workspaceId === scope.workspaceId &&
    snapshot.ownerNamespace === scope.ownerNamespace &&
    snapshot.workbench === 'ic' &&
    snapshot.userId === scope.userId
  )
}

export async function copyCanvasClipboard(input: {
  scope: ClipboardScope
  store: ClipboardStore
  assets: ClipboardAssets
  sourceCanvasId: string
  selectedIds: readonly string[]
  sourceVersion: number
}): Promise<{ token: string; expiresAt: Date }> {
  const { scope, store, sourceCanvasId, selectedIds, sourceVersion } = input
  const now = new Date()
  const source = await store.open({ scope: scopeOf(scope), projectId: sourceCanvasId })
  if (source.version !== sourceVersion) {
    throw new CanvasError('CANVAS_VERSION_CONFLICT', '源画布版本已变化，请刷新后重新复制')
  }
  const snapshot = createClipboardSnapshot(source.document, selectedIds)
  for (const entry of snapshot.media) {
    await bindSource(entry, input.assets, scope, sourceCanvasId)
  }
  await store.clipboardSnapshotPurgeExpired(now)
  const token = clipboardToken()
  const expiresAt = new Date(now.getTime() + clipboardTtlSeconds() * 1000)
  await store.clipboardSnapshotCreate({
    id: `cbs_${randomUUID()}`,
    ...scopeOf(scope),
    userId: scope.userId,
    sourceCanvasId,
    sourceVersion,
    tokenHash: sha256(token),
    payload: snapshot,
    createdAt: now,
    expiresAt,
  })
  return { token, expiresAt }
}

function sameAuthorizedScope(left: ClipboardScope, right: AuthorizedWorkbenchScope): boolean {
  return (
    left.userId === right.userId &&
    left.workspaceId === right.workspaceId &&
    left.ownerNamespace === right.ownerNamespace &&
    right.workbench === 'ic' &&
    right.canWrite
  )
}

type PasteInput = {
  scope: ClipboardScope
  store: ClipboardStore
  assets: ClipboardAssets
  platform: ClipboardPlatform
  caller: PlatformCaller
  reauthorize: () => Promise<AuthorizedWorkbenchScope>
  token: string
  targetCanvasId: string
  targetVersion: number
  idempotencyKey: string
  viewport: ClipboardPasteViewport
}
async function readSnapshot(store: ClipboardStore, scope: ClipboardScope, tokenHash: string, now: Date) {
  const snapshotRecord = await store.clipboardSnapshotFind(tokenHash)
  if (!snapshotRecord) {
    await store.clipboardSnapshotPurgeExpired(now)
    throw new CanvasError('CANVAS_CLIPBOARD_UNAVAILABLE', '剪贴板内容不存在或不属于当前账号')
  }
  if (!validateSnapshotScope(snapshotRecord, scope)) {
    throw new CanvasError('CANVAS_CLIPBOARD_UNAVAILABLE', '剪贴板内容不存在或不属于当前账号')
  }
  if (snapshotRecord.revokedAt) {
    await store.clipboardSnapshotDelete(snapshotRecord.id)
    throw new CanvasError('CANVAS_CLIPBOARD_REVOKED', '复制来源已撤销，请重新复制')
  }
  if (snapshotRecord.expiresAt.getTime() <= now.getTime()) {
    await store.clipboardSnapshotDelete(snapshotRecord.id)
    throw new CanvasError('CANVAS_CLIPBOARD_EXPIRED', '剪贴板内容已过期，请重新复制')
  }

  const snapshot = parseClipboardSnapshotPayload(snapshotRecord.payload)
  let source: CanvasProject
  try {
    source = await store.open({ scope: scopeOf(scope), projectId: snapshotRecord.sourceCanvasId })
  } catch (error) {
    if (error instanceof CanvasError && error.code === 'CANVAS_PROJECT_NOT_FOUND') {
      throw new CanvasError('CANVAS_CLIPBOARD_SOURCE_UNAVAILABLE', '源画布已不可访问，请重新复制')
    }
    throw error
  }
  if (source.status !== 'active' || source.version < 1) {
    throw new CanvasError('CANVAS_CLIPBOARD_SOURCE_UNAVAILABLE', '源画布已不可访问，请重新复制')
  }

  return { snapshotRecord, snapshot }
}
async function preparePaste(input: PasteInput) {
  const { scope, store, token, targetCanvasId, targetVersion, idempotencyKey, viewport } = input
  const now = new Date()
  const tokenHash = sha256(token)
  const digest = requestDigest(tokenHash, targetCanvasId, targetVersion, viewport)
  const target = await store.open({ scope: scopeOf(scope), projectId: targetCanvasId })

  const { snapshotRecord, snapshot } = await readSnapshot(store, scope, tokenHash, now)
  const existing = await store.clipboardPasteFind({
    ...scopeOf(scope),
    userId: scope.userId,
    targetCanvasId,
    idempotencyKey,
  })
  if (existing) {
    if (existing.requestDigest !== digest) {
      throw new CanvasError('CANVAS_CLIPBOARD_IDEMPOTENCY_CONFLICT', '同一幂等键不能用于不同粘贴请求')
    }
    const saved = existing.result
    if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) {
      throw new Error('画布剪贴板幂等结果损坏')
    }
    return {
      replay: {
        ...saved,
        canvas: await store.open({ scope: scopeOf(scope), projectId: targetCanvasId }),
        replayed: true,
      },
    }
  }
  if (target.version !== targetVersion) {
    throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
  }

  return { target, snapshot, snapshotRecord, digest, now }
}
function pasteResult(target: CanvasProject, pasted: ReturnType<typeof pasteClipboardSnapshot>, now: Date) {
  const updatedAt = now.toISOString()
  const updatedCanvas = {
    ...target,
    version: target.version + 1,
    updatedAt,
    document: pasted.document,
  }
  return {
    canvas: updatedCanvas,
    pasted: {
      nodeIds: pasted.nodeIds,
      edgeIds: pasted.edgeIds,
      pendingAssetNodeIds: pasted.pendingAssetNodeIds,
    },
    replayed: false,
  }
}
export async function pasteCanvasClipboard(input: PasteInput): Promise<Record<string, unknown>> {
  const prepared = await preparePaste(input)
  if (prepared.replay) return prepared.replay
  const { target, snapshot, snapshotRecord, digest, now } = prepared
  const { scope, store, assets, platform, caller, targetCanvasId } = input
  const acquiredHolds: CanvasReservation[] = []
  const bound = new Set<string>()
  let committed = false
  try {
    const decisions = await resolveSnapshotMedia({
      ...input,
      snapshot,
      sourceCanvasId: snapshotRecord.sourceCanvasId,
      acquireHolds: acquiredHolds,
    })
    const pasteId = 'cbt_' + randomUUID()
    const resolved = resolvedMedia(snapshot, decisions, pasteId)
    const pasted = pasteClipboardSnapshot({
      snapshot,
      target: target.document,
      viewport: input.viewport,
      resolved,
    })
    const result = pasteResult(target, pasted, now)
    const currentScope = await input.reauthorize()
    if (!sameAuthorizedScope(scope, currentScope)) {
      accessFail('CANVAS_CLIPBOARD_ACCESS_CHANGED', '账号或权限已变化，无法粘贴', 403, 'scope_changed')
    }
    const assetReferences = usedReferences(snapshot, decisions)
    for (const ref of assetReferences) if (ref.holderId) bound.add(ref.holderId)
    const committedResult = await store.clipboardPasteCommit({
      pasteId,
      snapshotId: snapshotRecord.id,
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      userId: scope.userId,
      sourceCanvasId: snapshotRecord.sourceCanvasId,
      targetCanvasId,
      idempotencyKey: input.idempotencyKey,
      requestDigest: digest,
      expectedVersion: input.targetVersion,
      now,
      result,
      assetReferences,
      reservations: Object.fromEntries(acquiredHolds.map((row) => [row.holderId, row])),
    })
    committed = committedResult.replayed !== true
    await store.clipboardSnapshotPurgeExpired(now).catch(() => undefined)
    if (!committed)
      committedResult.canvas = await store.open({ scope: scopeOf(scope), projectId: targetCanvasId })
    return committedResult
  } finally {
    const unused = acquiredHolds.filter((row) => !committed || !bound.has(row.holderId))
    if (unused.length) await compensateReservations({ scope, assetStore: assets, platform, caller }, unused)
  }
}
