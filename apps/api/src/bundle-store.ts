import { randomUUID } from 'node:crypto'
import type { BusinessTransaction, ConnectedBusinessClient } from '@optisensus/database'
import { rowText, rowNumber } from './asset-records.ts'
import type { AuthorizedWorkbenchScope } from './workbench-access.service.ts'
import { bundleMedia, conflictBundle, missingBundle, type BundleItem } from './imports/bundle-policy.ts'
import type { ReviewedBundle } from './imports/bundle-review.ts'
import { isRecord } from './imports/util.ts'

type Row = Record<string, unknown>
type Reader = Pick<BusinessTransaction, 'bundleEntry' | 'bundleCopy'>
type Scope = Pick<AuthorizedWorkbenchScope, 'userId' | 'workspaceId' | 'ownerNamespace' | 'workbench'>
type CopyEdit = { expectedRevision: number; title: string; payload: Row }
function privateScope({ workspaceId, ownerNamespace, userId, workbench }: Scope) {
  return { workspaceId, ownerNamespace, userId, workbench }
}
function entryWhere({ workbench, userId }: Scope) {
  return { workbench, OR: [{ ownerUserId: null }, { ownerUserId: userId }], batch: { status: 'active' } }
}
function entryData({ report, workbench }: ReviewedBundle, item: BundleItem) {
  return {
    id: 'bnd_' + randomUUID(),
    batchId: report.release,
    sourceKey: item.key,
    kind: item.kind,
    workbench,
    title: item.title,
    payload: item.payload,
    media: item.media,
    ownerUserId: item.visibility === 'personal' ? report.targetUserId : null,
  }
}

function replay(row: Row, review: ReviewedBundle) {
  if (row.status !== 'active' || !isRecord(row.report) || row.report.digest !== review.report.digest)
    conflictBundle()
  return true
}
async function publish(tx: BusinessTransaction, review: ReviewedBundle, actor: string) {
  const { workbench, report, entries } = review
  const { release, source, sourceSha256, version, targetUserId } = report
  const latest = await tx.bundleBatch.findFirst({ where: { source }, orderBy: { version: 'desc' } })
  if (latest?.id === release) return replay(latest, review)
  if (latest && rowNumber(latest, 'version') >= version) conflictBundle()
  if (latest?.status === 'active') {
    const changed = await tx.bundleBatch.updateMany({
      where: { id: latest.id, status: 'active' },
      data: { status: 'superseded' },
    })
    if (changed.count !== 1) conflictBundle()
  }
  await tx.bundleBatch.create({
    data: {
      id: release,
      source,
      workbench,
      sourceSha256,
      version,
      targetUserId,
      createdByUserId: actor,
      status: 'active',
      report,
    },
  })
  const created = await tx.bundleEntry.createMany({ data: entries.map((item) => entryData(review, item)) })
  if (created.count !== entries.length) conflictBundle()
  return false
}

function uniqueViolation(err: unknown) {
  return isRecord(err) && err.code === 'P2002'
}
async function publishBatch(db: ConnectedBusinessClient, review: ReviewedBundle, actor: string) {
  try {
    return await db.$transaction((tx) => publish(tx, review, actor))
  } catch (error) {
    const current = await db.bundleBatch.findUnique({ where: { id: review.report.release } })
    if (current) return replay(current, review)
    if (uniqueViolation(error)) conflictBundle()
    throw error
  }
}

function entrySummary(row: Row, copy?: Row) {
  const batch = isRecord(row.batch) ? row.batch : missingBundle()
  const record = copy ?? row
  return {
    id: rowText(record, 'id'),
    key: rowText(row, 'sourceKey'),
    kind: rowText(row, 'kind'),
    title: rowText(record, 'title'),
    visibility: copy ? 'copy' : row.ownerUserId ? 'personal' : 'shared',
    source: rowText(batch, 'source'),
    version: rowNumber(batch, 'version'),
    revision: copy ? rowNumber(copy, 'revision') : 0,
    mediaCount: bundleMedia(row.media).length,
  }
}
function view(entry: Row, copy?: Row) {
  return { ...entrySummary(entry, copy), payload: (copy ?? entry).payload, media: bundleMedia(entry.media) }
}
const withVersion = { batch: { select: { version: true, source: true } } }
function copyEntry(copy: Row) {
  if (!isRecord(copy.entry)) missingBundle()
  if (copy.entry.ownerUserId !== null && copy.entry.ownerUserId !== copy.userId) missingBundle()
  return copy.entry
}
async function getItem(db: Reader, scope: Scope, id: string) {
  if (!id.startsWith('bcp_')) {
    const entry = await db.bundleEntry.findFirst({
      where: { ...entryWhere(scope), id },
      include: withVersion,
    })
    return view(entry ?? missingBundle())
  }
  const copy = await db.bundleCopy.findFirst({
    where: { ...privateScope(scope), id },
    include: { entry: { include: withVersion } },
  })
  if (!copy) missingBundle()
  return view(copyEntry(copy), copy)
}

const summaryFields = {
  id: true,
  sourceKey: true,
  kind: true,
  title: true,
  ownerUserId: true,
  media: true,
  ...withVersion,
}
async function listItems(db: Reader, scope: Scope) {
  const [entries, copies] = await Promise.all([
    db.bundleEntry.findMany({
      where: entryWhere(scope),
      select: summaryFields,
      orderBy: { sourceKey: 'asc' },
    }),
    db.bundleCopy.findMany({
      where: privateScope(scope),
      select: { id: true, title: true, revision: true, userId: true, entry: { select: summaryFields } },
      orderBy: { updatedAt: 'desc' },
    }),
  ])
  return [
    ...entries.map((row) => entrySummary(row)),
    ...copies.map((copy) => entrySummary(copyEntry(copy), copy)),
  ]
}

async function copyEntryOnce(tx: BusinessTransaction, scope: Scope, id: string, requestId: string) {
  const entry = await tx.bundleEntry.findFirst({ where: { ...entryWhere(scope), id }, include: withVersion })
  if (!entry) missingBundle()
  // Serialize the last visibility check with withdrawal and replacement.
  const locked = await tx.bundleBatch.updateMany({
    where: { id: entry.batchId, status: 'active' },
    data: { status: 'active' },
  })
  if (locked.count !== 1) missingBundle()
  const key = { ...privateScope(scope), requestId }
  const existing = await tx.bundleCopy.findFirst({ where: key })
  if (existing) {
    if (existing.entryId !== id) conflictBundle()
    return view(entry, existing)
  }
  const created = await tx.bundleCopy.create({
    data: { ...key, entryId: id, id: 'bcp_' + randomUUID(), title: entry.title, payload: entry.payload },
  })
  return view(entry, created)
}

async function editCopy(tx: BusinessTransaction, scope: Scope, id: string, edit: CopyEdit) {
  const where = { ...privateScope(scope), id }
  const saved = await tx.bundleCopy.updateMany({
    where: { ...where, revision: edit.expectedRevision },
    data: { title: edit.title, payload: edit.payload, revision: { increment: 1 } },
  })
  if (!saved.count) {
    if (await tx.bundleCopy.findFirst({ where })) conflictBundle()
    missingBundle()
  }
  return getItem(tx, scope, id)
}

async function withdraw(tx: BusinessTransaction, id: string, actor: string) {
  await tx.bundleBatch.updateMany({
    where: { id, status: 'active' },
    data: { status: 'withdrawn', withdrawnByUserId: actor, withdrawnAt: new Date() },
  })
  const batch = await tx.bundleBatch.findUnique({ where: { id } })
  if (!batch) missingBundle()
  if (batch.status !== 'withdrawn') conflictBundle()
  return { release: id, status: 'withdrawn' }
}

function batchSummary(row: Row) {
  const report = isRecord(row.report) ? row.report : {}
  return {
    release: row.id,
    source: row.source,
    version: row.version,
    status: row.status,
    counts: report.counts,
    createdAt: row.createdAt,
    withdrawnAt: row.withdrawnAt,
  }
}

// 仅用于模板来源核验。历史批次保留审核通过的共享原件，不含个人条目和副本。
const cyHistory = { source: 'cy', workbench: 'cy', status: { in: ['active', 'withdrawn', 'superseded'] } }
const cyOriginal = { workbench: 'cy', kind: 'cy-style', ownerUserId: null }

async function cyStyleOriginals(db: Reader, batchId: string) {
  const rows = await db.bundleEntry.findMany({
    where: { ...cyOriginal, batchId, batch: cyHistory },
    select: { title: true, payload: true },
  })
  return rows.map(({ title, payload }) => {
    if (typeof title !== 'string' || !isRecord(payload)) missingBundle()
    const { library, kind, family, note } = payload
    return { name: title, library, kind, family, note }
  })
}

export function bundleOperations(db: ConnectedBusinessClient) {
  return {
    publish: (review: ReviewedBundle, actor: string) => publishBatch(db, review, actor),
    batches: async () =>
      (await db.bundleBatch.findMany({ orderBy: { createdAt: 'desc' } })).map(batchSummary),
    async report(id: string) {
      const row = await db.bundleBatch.findUnique({ where: { id } })
      if (!row || !isRecord(row.report)) missingBundle()
      return { ...row.report, ...batchSummary(row) }
    },
    withdraw: (id: string, actor: string) => db.$transaction((tx) => withdraw(tx, id, actor)),
    cyStyleBatches: () =>
      db.bundleBatch.findMany({
        where: { ...cyHistory, entries: { some: cyOriginal } },
        select: { id: true, createdAt: true },
      }),
    cyStyleOriginals: (batchId: string) => cyStyleOriginals(db, batchId),
    cyCc0Head: () => cyCc0Head(db),
    async activeCyStyle(id: string) {
      const source = await db.bundleEntry.findFirst({
        where: {
          id,
          workbench: 'cy',
          kind: 'cy-style',
          ownerUserId: null,
          batch: { source: 'cy', workbench: 'cy', status: 'active' },
        },
        select: { id: true },
      })
      return source !== null
    },
    async sharedCyStyles(scope: Scope, sourceKey?: string) {
      const rows = await db.bundleEntry.findMany({
        where: {
          workbench: scope.workbench,
          ownerUserId: null,
          kind: 'cy-style',
          ...(sourceKey === undefined ? {} : { sourceKey }),
          batch: { source: 'cy', workbench: 'cy', status: 'active' },
        },
        select: { sourceKey: true, title: true, payload: true },
        orderBy: { sourceKey: 'asc' },
      })
      return rows.map((row) => ({
        sourceKey: rowText(row, 'sourceKey'),
        title: rowText(row, 'title'),
        payload: row.payload,
      }))
    },
    list: (scope: Scope) => listItems(db, scope),
    item: (scope: Scope, id: string) => getItem(db, scope, id),
    copy: (scope: Scope, id: string, requestId: string) =>
      db.$transaction((tx) => copyEntryOnce(tx, scope, id, requestId)),
    edit: (scope: Scope, id: string, edit: CopyEdit) =>
      db.$transaction((tx) => editCopy(tx, scope, id, edit)),
  }
}

async function cyCc0Head(db: ConnectedBusinessClient) {
  const row = await db.bundleBatch.findFirst({
    where: { source: 'cy-cc0', workbench: 'cy' },
    orderBy: { version: 'desc' },
  })
  if (!row || typeof row.id !== 'string' || typeof row.status !== 'string') return null
  return {
    id: row.id,
    version: rowNumber(row, 'version'),
    status: row.status,
    report: row.report,
  }
}
