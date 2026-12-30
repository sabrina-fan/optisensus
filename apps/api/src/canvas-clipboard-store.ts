import { activeRow, lockActiveRow } from './canvas-store-transactions.js'
import type { ConnectedBusinessClient } from '@optisensus/database'
import { CanvasError } from './canvas/index.ts'
import { databaseErrorHasMarker } from './canvas-resource-release.ts'

type Row = Record<string, unknown>

type CanvasClipboardScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'ic'
}

type ClipboardSnapshotCreateInput = CanvasClipboardScope & {
  id: string
  userId: string
  sourceCanvasId: string
  sourceVersion: number
  tokenHash: string
  payload: unknown
  createdAt: Date
  expiresAt: Date
}

type ClipboardPasteLookup = CanvasClipboardScope & {
  userId: string
  targetCanvasId: string
  idempotencyKey: string
}

type ClipboardPasteCommitInput = {
  pasteId: string
  snapshotId: string
  workspaceId: string
  ownerNamespace: string
  userId: string
  sourceCanvasId: string
  targetCanvasId: string
  idempotencyKey: string
  requestDigest: string
  expectedVersion: number
  now: Date
  result: unknown
  reservations: Record<string, unknown>
  assetReferences: readonly Record<string, unknown>[]
}

function date(value: unknown): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value
  throw new Error('画布剪贴板时间字段损坏')
}

function optionalDate(value: unknown): Date | null {
  if (value === null || value === undefined) return null
  return date(value)
}

function text(row: Row, key: string): string {
  const value = row[key]
  if (typeof value !== 'string' || value.length === 0) throw new Error(`画布剪贴板字段 ${key} 损坏`)
  return value
}

function snapshotRecord(row: Row) {
  return {
    id: text(row, 'id'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: text(row, 'workbench'),
    userId: text(row, 'userId'),
    sourceCanvasId: text(row, 'sourceCanvasId'),
    payload: row.payload,
    expiresAt: date(row.expiresAt),
    revokedAt: optionalDate(row.revokedAt),
  }
}

function commitFailure(error: unknown): never {
  if (databaseErrorHasMarker(error, 'IC_CANVAS_CLIPBOARD_IDEMPOTENCY_CONFLICT')) {
    throw new CanvasError('CANVAS_CLIPBOARD_IDEMPOTENCY_CONFLICT', '同一幂等键不能用于不同粘贴请求')
  }
  if (databaseErrorHasMarker(error, 'IC_CANVAS_CLIPBOARD_VERSION_CONFLICT')) {
    throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
  }
  if (databaseErrorHasMarker(error, 'IC_CANVAS_CLIPBOARD_REVOKED')) {
    throw new CanvasError('CANVAS_CLIPBOARD_REVOKED', '复制来源已撤销，请重新复制')
  }
  if (databaseErrorHasMarker(error, 'IC_CANVAS_CLIPBOARD_EXPIRED')) {
    throw new CanvasError('CANVAS_CLIPBOARD_EXPIRED', '剪贴板内容已过期，请重新复制')
  }
  if (databaseErrorHasMarker(error, 'IC_CANVAS_CLIPBOARD_SOURCE_UNAVAILABLE')) {
    throw new CanvasError('CANVAS_CLIPBOARD_SOURCE_UNAVAILABLE', '源画布已不可访问，请重新复制')
  }
  if (databaseErrorHasMarker(error, 'IC_CANVAS_CLIPBOARD_TARGET_UNAVAILABLE')) {
    throw new CanvasError('CANVAS_PROJECT_NOT_FOUND', '目标画布不存在或无权访问')
  }
  if (
    databaseErrorHasMarker(error, 'IC_CANVAS_CLIPBOARD_ASSET_CONFLICT') ||
    databaseErrorHasMarker(error, 'IC011_PERSONAL_ASSET_CONFLICT')
  ) {
    throw new CanvasError('CANVAS_CLIPBOARD_ASSET_CONFLICT', '目标画布素材引用已变化，请刷新后重试')
  }
  if (databaseErrorHasMarker(error, 'IC_CANVAS_CLIPBOARD_UNAVAILABLE')) {
    throw new CanvasError('CANVAS_CLIPBOARD_UNAVAILABLE', '剪贴板内容不存在或不属于当前账号')
  }
  throw error
}

function jsonObject(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('画布剪贴板提交结果无效')
  }
  return value as Record<string, unknown>
}

export function canvasClipboardStoreOperations(canvasClient: ConnectedBusinessClient) {
  return {
    async clipboardSnapshotCreate(input: ClipboardSnapshotCreateInput) {
      await canvasClient.$transaction(async (tx) => {
        const scope = {
          workspaceId: input.workspaceId,
          ownerNamespace: input.ownerNamespace,
          workbench: input.workbench,
        }
        await lockActiveRow(tx, scope, input.sourceCanvasId)
        const current = await activeRow(tx, scope, input.sourceCanvasId)
        if (current.version !== input.sourceVersion)
          throw new CanvasError('CANVAS_VERSION_CONFLICT', '源画布版本已变化')
        await tx.canvasClipboardSnapshot.create({ data: input })
      })
    },

    async clipboardSnapshotFind(tokenHash: string) {
      const row = await canvasClient.canvasClipboardSnapshot.findUnique({ where: { tokenHash } })
      return row ? snapshotRecord(row) : null
    },

    async clipboardSnapshotDelete(id: string): Promise<void> {
      await canvasClient.canvasClipboardSnapshot.deleteMany({ where: { id } })
    },

    async clipboardSnapshotPurgeExpired(now: Date): Promise<number> {
      const deleted = await canvasClient.canvasClipboardSnapshot.deleteMany({
        where: { expiresAt: { lte: now } },
      })
      return deleted.count
    },

    async clipboardPasteFind(input: ClipboardPasteLookup) {
      const row = await canvasClient.canvasClipboardPaste.findFirst({
        where: { ...input, workbench: 'ic' },
      })
      return row ? { requestDigest: text(row, 'requestDigest'), result: row.result } : null
    },

    async clipboardPasteCommit(input: ClipboardPasteCommitInput): Promise<Record<string, unknown>> {
      try {
        const [row] = await canvasClient.$transaction(
          async (transaction) =>
            transaction.$queryRaw<{ column1: string | null }[]>`
            VALUES (business.commit_ic_canvas_clipboard_paste(${JSON.stringify(input)}::jsonb)::text)
          `,
        )
        if (typeof row?.column1 !== 'string') throw new Error('画布剪贴板提交函数未返回结果')
        return jsonObject(JSON.parse(row.column1) as unknown)
      } catch (error) {
        commitFailure(error)
      }
    },
  }
}
