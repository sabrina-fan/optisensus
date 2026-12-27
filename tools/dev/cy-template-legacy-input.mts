// One trusted, consistent offline export. Counts come from independent totals for the
// same projections, not from the length of the serialized arrays.
import { createHash } from 'node:crypto'
import { storedSnapshot, bundleSource } from '../../apps/api/src/templates/version-storage.ts'

type Row = Record<string, unknown>
export function requireValid(value: unknown): asserts value {
  if (!value) throw new Error('invalid_inventory')
}
function record(value: unknown): Row {
  requireValid(value !== null && typeof value === 'object' && !Array.isArray(value))
  return value as Row
}
function text(value: unknown): string {
  requireValid(typeof value === 'string' && value.trim().length > 0)
  return value
}
function positive(value: unknown): number {
  requireValid(typeof value === 'number' && Number.isSafeInteger(value) && value > 0)
  return value
}
function time(value: unknown) {
  const stamp = text(value)
  const ms = Date.parse(stamp)
  requireValid(new Date(ms).toISOString() === stamp)
  return ms
}
export function fingerprint(...parts: string[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32)
}
function table(input: Row, name: string) {
  const data = input[name]
  requireValid(Array.isArray(data) && data.length === record(input.counts)[name])
  const ids = new Set<string>()
  return data.map((value: unknown) => {
    const row = record(value)
    const id = text(row.id)
    requireValid(!ids.has(id))
    ids.add(id)
    return { ...row, id } as Row & { id: string }
  })
}

function scoped(input: Row) {
  const scope = record(input.scope)
  requireValid(scope.workbench === 'cy')
  const workspace = text(scope.workspaceId)
  const namespace = text(scope.ownerNamespace)
  return (row: Row) => {
    requireValid(row.workbench === 'cy' && row.workspaceId === workspace && row.ownerNamespace === namespace)
    return fingerprint(workspace, namespace, text(row.id))
  }
}

function readVersion(row: Row & { id: string }) {
  const stored = storedSnapshot(row)
  return {
    id: row.id,
    version: positive(row.version),
    at: time(row.createdAt),
    snapshot: stored.snapshot,
    hash: text(row.snapshotHash),
    bound: stored[bundleSource],
  }
}
function readTemplates(input: Row) {
  const scope = scoped(input)
  const rows = new Map<string, ReturnType<typeof readVersion>[]>()
  for (const row of table(input, 'versions')) {
    const id = text(row.templateId)
    const versions = rows.get(id) ?? []
    versions.push(readVersion(row))
    rows.set(id, versions)
  }
  const templates = table(input, 'templates').map((row) => {
    const ref = scope(row)
    requireValid(row.kind === 'editing-style')
    const versions = rows.get(row.id)
    requireValid(versions && versions.length === positive(row.latestVersion))
    versions.sort((a, b) => a.version - b.version)
    requireValid(versions.every((v, i) => v.version === i + 1))
    rows.delete(row.id)
    return { ref, versions }
  })
  requireValid(!rows.size)
  return templates.sort((a, b) => a.ref.localeCompare(b.ref))
}

function readBatch(row: Row & { id: string }) {
  const { status } = row
  requireValid(row.workbench === 'cy' && row.source === 'cy')
  requireValid(status === 'active' || status === 'withdrawn' || status === 'superseded')
  requireValid(/^[a-f0-9]{64}$/u.test(row.id))
  const start = time(row.createdAt)
  const end = status === 'withdrawn' ? time(row.withdrawnAt) : Infinity
  requireValid(end >= start && (status === 'withdrawn' || row.withdrawnAt === null))
  return { id: row.id, version: positive(row.version), status, start, end }
}
function readBatches(input: Row) {
  const ordered = table(input, 'batches')
    .map(readBatch)
    .sort((a, b) => a.version - b.version)
  const result = new Map<string, ReturnType<typeof readBatch>>()
  for (const [i, batch] of ordered.entries()) {
    const next = ordered[i + 1]
    if (next) {
      requireValid(batch.version !== next.version && batch.start <= next.start && batch.status !== 'active')
      if (batch.status === 'superseded') batch.end = next.start
      requireValid(batch.end <= next.start)
    }
    requireValid(Number.isFinite(batch.end) || batch.status === 'active')
    result.set(batch.id, batch)
  }
  return result
}

export const bundleId = /^bnd_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u
// cy-template-legacy-v1 uses Prisma field names. Select all CY editing-style
// templates (including retired) and all their versions in ONE workspace/namespace.
// Include global CY batches of every status, shared cy-style entries only, and
// BundleCopy identities for those entries in this scope. No user IDs or copy payloads.
export function readInventory(value: unknown) {
  const input = record(value)
  requireValid(input.format === 'cy-template-legacy-v1' && input.complete === true)
  const templates = readTemplates(input)
  const batches = readBatches(input)
  const entries = table(input, 'entries').map((row) => {
    const batch = batches.get(text(row.batchId))
    requireValid(batch && row.workbench === 'cy' && row.kind === 'cy-style' && row.ownerUserId === null)
    requireValid(bundleId.test(row.id))
    const key = text(row.sourceKey)
    requireValid(/^[\w-][\w.-]{0,127}$/u.test(key))
    return { id: row.id, batch, key, title: text(row.title), payload: record(row.payload) }
  })
  const ids = new Set(entries.map((e) => e.id))
  const scope = scoped(input)
  const copies = table(input, 'copies')
  for (const copy of copies) {
    scope(copy)
    requireValid(copy.id.startsWith('bcp_') && ids.has(text(copy.entryId)))
  }
  return { templates, batches, entries, protectedCopies: copies.length }
}
