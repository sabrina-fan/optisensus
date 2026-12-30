import { randomUUID } from 'node:crypto'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import {
  conflict,
  forbidden,
  pagePosition,
  pageToken,
  type HistoryScope,
  type HistoryPage,
  type HistoryKind,
  type HistoryChange,
} from './generation-history-input.js'
import {
  historyRow,
  historyItem,
  outputVersion,
  personal,
  protection,
  planChange,
  type HistoryRow,
  type Resources,
} from './generation-history-state.js'

const pageSize = 50

function project(scope: HistoryScope, kind: HistoryKind) {
  const { workspaceId, ownerNamespace, projectId } = scope
  return { workspaceId, ownerNamespace, projectId, kind }
}

// 回收优先，个人隐藏只对本人有效。待核原单始终回到普通列表。
function hidden(userId: string) {
  return { userId, hiddenAt: { not: null }, pendingReview: false, state: { not: 'pending' } }
}

function viewFilter(scope: HistoryScope, view: HistoryPage['view']) {
  if (view === 'trash') {
    if (!scope.canManage) return forbidden()
    return { trashedAt: { not: null } }
  }
  const mine = hidden(scope.userId)
  return { trashedAt: null, ...(view === 'hidden' ? mine : { NOT: [mine] }) }
}

async function resources(
  db: BusinessModels,
  scope: HistoryScope,
  kind: HistoryKind,
  rows: HistoryRow[],
): Promise<Resources> {
  const versions: Resources['versions'] = new Map()
  const referenced = new Map<string, string>()
  const outputs = rows.flatMap((row) => row.outputs)
  if (!outputs.length) return { versions, referenced }
  const { workspaceId, ownerNamespace, projectId } = scope
  const namespace = { workspaceId, ownerNamespace }
  const assetIds = outputs.map((o) => o.assetId)
  const assets = await db.asset.findMany({
    where: { ...namespace, projectId, id: { in: assetIds }, status: 'active' },
    select: { id: true },
  })
  const where = {
    ...namespace,
    assetId: { in: assets.map((a) => a.id) },
    platformVersionId: { in: outputs.map((o) => o.versionId) },
  }
  const links = await db.assetVersionLink.findMany({
    where,
    select: { assetId: true, platformVersionId: true, contentType: true, fileName: true, byteSize: true },
  })
  for (const link of links) {
    const version = outputVersion(link, kind)
    if (version) versions.set(version.versionId, version)
  }
  const refs = await db.assetReference.findMany({
    where: { ...where, state: 'active' },
    select: { platformVersionId: true, assetId: true },
  })
  for (const ref of refs) {
    const id = String(ref.platformVersionId)
    if (typeof ref.assetId === 'string') referenced.set(id, ref.assetId)
  }
  return { versions, referenced }
}

async function list(db: BusinessModels, scope: HistoryScope, page: HistoryPage) {
  const where = {
    ...project(scope, page.kind),
    ...viewFilter(scope, page.view),
    ...pagePosition(scope, page),
  }
  const rows = await db.generationHistory.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: pageSize + 1,
  })
  const visible = rows.slice(0, pageSize).map(historyRow)
  const bindings = await resources(db, scope, page.kind, visible)
  const last = visible.at(-1)
  const nextCursor = last && rows.length > pageSize ? pageToken(scope, page, last.createdAt, last.id) : null
  return {
    status: 'ok',
    canManage: scope.canManage,
    items: visible.map((row) => historyItem(row, scope, bindings)),
    nextCursor,
  }
}

async function visibility(db: BusinessModels, scope: HistoryScope, kind: HistoryKind, ids: string[]) {
  const rows = await db.generationHistory.findMany({
    where: {
      ...project(scope, kind),
      id: { in: ids },
      OR: [hidden(scope.userId), { trashedAt: { not: null } }],
    },
    select: { id: true },
  })
  const excluded = new Set(rows.map((r) => r.id))
  return { status: 'ok', excludedIds: ids.filter((id) => excluded.has(id)) }
}

type Mutation = { scope: HistoryScope; change: HistoryChange; now: Date }
async function changedBefore(db: BusinessModels, input: Mutation, id: string, version: number) {
  const { scope, change } = input
  const row = await db.generationHistory.findFirst({
    where: { ...project(scope, change.kind), id, version: version + 1 },
    select: { id: true },
  })
  if (!row) return conflict()
  const event = await db.generationHistoryEvent.findFirst({
    where: { historyId: id, version: version + 1, actorId: scope.userId, action: change.action },
    select: { id: true },
  })
  if (!event) return conflict()
}

async function apply(db: BusinessModels, input: Mutation, row: HistoryRow, version: number) {
  const { scope, change, now } = input
  const { id } = row
  const plan = planChange(scope, row, change.action)
  if (version !== row.version) {
    if (row.version !== version + 1 || Boolean(plan.current) !== plan.set) return conflict()
    return changedBefore(db, input, id, version)
  }
  if (Boolean(plan.current) === plan.set) return
  const where = {
    ...project(scope, change.kind),
    id,
    userId: row.userId,
    version,
    state: row.state,
    pendingReview: row.pendingReview,
    trashedAt: row.trashedAt,
    hiddenAt: row.hiddenAt,
  }
  const update = await db.generationHistory.updateMany({
    where,
    data: { [plan.field]: plan.set ? now : null, version: { increment: 1 } },
  })
  if (!update.count) return changedBefore(db, input, id, version)
  await db.generationHistoryEvent.create({
    data: {
      id: randomUUID(),
      historyId: id,
      actorId: scope.userId,
      action: change.action,
      version: version + 1,
    },
  })
}

async function write(
  client: ConnectedBusinessClient,
  scope: HistoryScope,
  change: HistoryChange,
  recheck: () => Promise<void>,
) {
  if (!scope.canWrite || (!personal(change.action) && !scope.canManage)) return forbidden()
  const where = { ...project(scope, change.kind), id: { in: change.items.map((item) => item.id) } }
  const requested = new Map(change.items.map((item) => [item.id, item.version]))
  return client.$transaction(async (db) => {
    // 固定顺序竞争同批行。任何一项失败均回滚版本、时间和事件。
    const rows = (await db.generationHistory.findMany({ where, orderBy: { id: 'asc' } })).map(historyRow)
    if (rows.length !== requested.size) return forbidden()
    const mutation = { scope, change, now: new Date() }
    for (const row of rows) await apply(db, mutation, row, requested.get(row.id)!)
    await recheck()
    // 等待历史行锁和复权期间可能新增素材引用。提交前核对最新绑定，失败连同事件回滚。
    if (change.action === 'trash') {
      const latest = (await db.generationHistory.findMany({ where })).map(historyRow)
      const { referenced } = await resources(db, scope, change.kind, latest)
      if (latest.length !== rows.length || latest.some((row) => protection(row, referenced)))
        return conflict()
    }
    return { status: 'ok' }
  })
}

export function generationHistoryOperations(client: ConnectedBusinessClient) {
  return {
    list: (scope: HistoryScope, page: HistoryPage) => list(client, scope, page),
    visibility: (scope: HistoryScope, input: { kind: HistoryKind; ids: string[] }) =>
      visibility(client, scope, input.kind, input.ids),
    change: (scope: HistoryScope, change: HistoryChange, recheck: () => Promise<void>) =>
      write(client, scope, change, recheck),
  }
}
