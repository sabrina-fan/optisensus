import type { AdapterContext, AdapterResult } from './adapter-types.ts'
import { target } from './adapter-util.ts'
import type { ArtifactStore } from './artifact-store.ts'
import type { MigrationReport, MigrationScope } from './types.ts'
import { ownerNamespaceFor } from './types.ts'
import { digestJson, isRecord, sha256, type JsonRecord } from './util.ts'

const kind = 'jm_history_cost'
type Source = { sourceKey: string; digest: string; bytes: number }
type Counts = Record<string, number>

function count(counts: Counts, key: string) {
  const name = 'history_cost_' + key
  counts[name] = (counts[name] ?? 0) + 1
}

// Keep the JSON number token, including decimal scale. Never treat a string as a charge.
class OriginalAmount {
  readonly token: string
  constructor(token: string) {
    this.token = token
  }
}

function parseSource(bytes: Buffer): JsonRecord | null {
  try {
    const value: unknown = JSON.parse(
      bytes.toString('utf8'),
      (key: string, v: unknown, context?: { source?: string }) => {
        if (typeof v === 'number' && ['budget', 'spent', 'cost'].includes(key) && context?.source) {
          return new OriginalAmount(context.source)
        }
        return v
      },
    )
    return isRecord(value) ? value : null
  } catch {
    return null
  }
}

function amountState(value: unknown) {
  if (value === undefined || value === null) return 'missing'
  if (!(value instanceof OriginalAmount)) return 'invalid'
  if (/^-?0(?:\.0+)?(?:[eE][+-]?\d+)?$/u.test(value.token)) return 'zero'
  return value.token.startsWith('-') ? 'negative' : 'recorded'
}

function label(value: unknown, allowed: readonly string[]) {
  return typeof value === 'string' && allowed.includes(value) ? value : 'unknown'
}

function amount(data: JsonRecord, key: string, metric: string, counts: Counts) {
  const value = data[key]
  const state = amountState(value)
  const unit = label(data[key + '_unit'] ?? data.unit, ['point', 'points', '积分', '元', '分', 'CNY', 'USD'])
  const currency = label(data[key + '_currency'] ?? data.currency, ['CNY', 'USD', 'EUR', 'JPY', 'HKD'])
  count(counts, metric + '_' + state)
  if (currency === 'unknown') count(counts, 'unknown_currency')
  if (unit === 'unknown') count(counts, 'unknown_unit')
  return { state, original: value instanceof OriginalAmount ? value.token : null, unit, currency }
}

function segmentAmounts(segment: unknown, index: number, counts: Counts) {
  const data = isRecord(segment) ? segment : {}
  if (!isRecord(segment)) count(counts, 'invalid_segments')
  return {
    index,
    cost: amount(data, 'cost', 'segment_cost', counts),
    ...('budget' in data ? { budget: amount(data, 'budget', 'segment_budget', counts) } : {}),
    ...('spent' in data ? { spent: amount(data, 'spent', 'segment_spent', counts) } : {}),
  }
}

function binding(scope: MigrationScope, batchId: string) {
  return digestJson({
    batchId,
    userId: scope.userId,
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    jm: ownerNamespaceFor(scope, 'jm'),
  })
}

function version(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null
}

function project(
  data: JsonRecord | null,
  source: Source,
  origin: 'task' | 'archive',
  scopeDigest: string,
  counts: Counts,
) {
  count(counts, origin)
  if (!data) count(counts, 'unparseable')
  const row = data ?? {}
  if (row.segments !== undefined && !Array.isArray(row.segments)) count(counts, 'invalid_segments')
  const segments: unknown[] = Array.isArray(row.segments) ? row.segments : []
  return {
    schema: 'original-migration.jm-history-cost@1',
    scopeDigest,
    sourceKey: source.sourceKey,
    sourceDigest: source.digest,
    origin,
    readable: data !== null,
    taskDigest: typeof row.id === 'string' ? sha256(row.id) : null,
    version: version(row.version),
    roundNumber: version(row.round_number),
    roundDigest: typeof row.round_key === 'string' ? sha256(row.round_key) : null,
    budget: amount(row, 'budget', 'budget', counts),
    spent: amount(row, 'spent', 'spent', counts),
    cost: amount(row, 'cost', 'cost', counts),
    segments: segments.map((segment, index) => segmentAmounts(segment, index, counts)),
  }
}

async function rawSource(store: ArtifactStore, source: Source) {
  if (!/^[a-f0-9]{64}$/u.test(source.digest)) throw new Error('JM_HISTORY_SOURCE_INVALID')
  const bytes = await store.read({
    storageKind: 'raw',
    credentialBearing: false,
    digest: source.digest,
    bytes: source.bytes,
  })
  if (!bytes || bytes.length !== source.bytes || sha256(bytes) !== source.digest)
    throw new Error('JM_HISTORY_SOURCE_INVALID')
  return parseSource(bytes)
}

async function readRetainedTarget(
  store: ArtifactStore,
  report: MigrationReport,
  id: string,
): Promise<unknown> {
  const found = report.units.some((unit) =>
    unit.targets.some((t) => t.kind === kind && t.status === 'retained' && t.id === id),
  )
  if (!found || !/^[a-f0-9]{64}$/u.test(id)) throw new Error('JM_HISTORY_TARGET_INVALID')
  const bytes = await store.read({ storageKind: 'sanitized', digest: id, bytes: 0, credentialBearing: false })
  if (!bytes || sha256(bytes) !== id) throw new Error('JM_HISTORY_DIGEST_INVALID')
  return JSON.parse(bytes.toString('utf8'))
}

// Only accept a retained target from the scope-checked migration report. Rebuild the
// projection from the verified raw source before returning any historical values.
export async function readJmHistoryCost(
  store: ArtifactStore,
  scope: MigrationScope,
  report: MigrationReport,
  id: string,
) {
  const record = await readRetainedTarget(store, report, id)
  if (!isRecord(record) || record.scopeDigest !== binding(scope, report.batchId))
    throw new Error('JM_HISTORY_SCOPE_INVALID')
  const source = report.files.find(
    (f) => f.sourceKey === record.sourceKey && f.digest === record.sourceDigest && f.artifactKind === 'raw',
  )
  if (!source || (record.origin !== 'task' && record.origin !== 'archive'))
    throw new Error('JM_HISTORY_SOURCE_INVALID')
  const detail = project(await rawSource(store, source), source, record.origin, record.scopeDigest, {})
  if (sha256(JSON.stringify(detail)) !== id) throw new Error('JM_HISTORY_SOURCE_INVALID')
  return detail
}

export async function verifyJmHistoryCosts(
  store: ArtifactStore,
  scope: MigrationScope,
  report: MigrationReport,
): Promise<MigrationReport> {
  const targets = report.units.flatMap((unit) => unit.targets.filter((item) => item.kind === kind))
  const expected = report.units.reduce(
    (sum, { metrics }) => sum + (metrics.history_cost_task ?? 0) + (metrics.history_cost_archive ?? 0),
    0,
  )
  if (expected === 0 && targets.length === 0) return report
  const sources = new Set<string>()
  for (const item of targets) {
    try {
      const row = await readJmHistoryCost(store, scope, report, item.id)
      sources.add(row.sourceKey)
    } catch {
      // A failed read counts against completeness. Never copy private fields or paths into the report.
    }
  }
  const passed = sources.size === expected && targets.length === expected
  return {
    ...report,
    checks: [
      ...report.checks,
      {
        id: kind,
        status: passed ? 'passed' : 'failed',
        expected,
        actual: sources.size,
        detail: 'JM historical costs verified against the original source and authorized batch',
      },
    ],
  }
}

export async function withJmHistoryCost(
  context: AdapterContext,
  apply: (context: AdapterContext) => Promise<AdapterResult>,
): Promise<AdapterResult> {
  const { artifacts, unit } = context
  const counts: Counts = {}
  const targets = []
  const scopeDigest = binding(context.scope, context.batchId)
  for (const file of unit.files) {
    if (file.credentialBearing || file.rejectedCode !== null) continue
    if (file.name !== 'task.json' && file.name !== 'archive.json') continue
    const data = await rawSource(artifacts, file)
    const detail = project(data, file, file.name === 'task.json' ? 'task' : 'archive', scopeDigest, counts)
    const saved = await artifacts.put('sanitized', Buffer.from(JSON.stringify(detail)), false)
    if (!(await artifacts.verify(saved))) throw new Error('JM_HISTORY_DIGEST_INVALID')
    targets.push(target(kind, saved.digest, 'retained', 'retained'))
  }
  const result = await apply(context)
  if (!targets.length) return result
  return {
    ...result,
    metrics: { ...result.metrics, ...counts },
    targets: [...result.targets, ...targets],
    reasonCodes: [...result.reasonCodes, 'JM_HISTORY_COST_RETAINED', 'NO_HISTORICAL_SETTLEMENT'],
  }
}
