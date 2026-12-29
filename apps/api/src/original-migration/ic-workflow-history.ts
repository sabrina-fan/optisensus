import type { AdapterContext } from './adapter-types.ts'
import { fileOf } from './adapter-types.ts'
import { target } from './adapter-util.ts'
import type { ArtifactStore } from './artifact-store.ts'
import type { IcSelection } from './ic-source-identity.ts'
import {
  ownerNamespaceFor,
  type MigrationReport,
  type MigrationScope,
  type MigrationTarget,
} from './types.ts'
import { digestJson, isRecord, sanitizeValue, sha256 } from './util.ts'

const kind = 'ic_workflow_history'
const schema = 'original-migration.ic-workflow-history@1'
const hash = /^[a-f0-9]{64}$/u

function binding(scope: MigrationScope, batchId: string) {
  return digestJson([
    batchId,
    scope.workspaceId,
    scope.userId,
    scope.ownerNamespace,
    ownerNamespaceFor(scope, 'ic'),
  ])
}

function parseDefinition(data: unknown) {
  const raw = data instanceof Uint8Array ? Buffer.from(data).toString('utf8') : data
  if (typeof raw !== 'string') return null
  try {
    return sanitizeValue(JSON.parse(raw) as unknown)
  } catch {
    return null
  }
}

// 历史内容仅在来源归属筛选之后投影，不构造业务步骤或版本。
export async function retainIcWorkflowHistory(context: AdapterContext, source: IcSelection) {
  const file = fileOf(context.unit)
  const rows = source.read('creative_workflows')
  const targets: MigrationTarget[] = []
  const unmapped: string[] = []
  const scopeDigest = binding(context.scope, context.batchId)
  for (const [index, row] of rows.entries()) {
    const parsed = parseDefinition(row.data)
    if (!parsed || parsed.value === null) {
      unmapped.push(`workflows[${index}].unparseable`)
      continue
    }
    if (parsed.credentialBearing) unmapped.push(`workflows[${index}].redacted`)
    const record = {
      schema,
      scopeDigest,
      unitId: context.unit.id,
      sourceKey: file.sourceKey,
      sourceDigest: file.digest,
      sourceBinding: source.bindingKey,
      index,
      rowDigest: digestJson([index, row.id, row.name, parsed.value]),
      name: typeof row.name === 'string' ? row.name : null,
      definition: parsed.value,
    }
    const saved = await context.artifacts.put('sanitized', Buffer.from(JSON.stringify(record)), false)
    if (!(await context.artifacts.verify(saved))) throw new Error('IC_WORKFLOW_HISTORY_DIGEST_INVALID')
    targets.push(target(kind, saved.digest, 'retained', 'retained'))
  }
  return { count: rows.length, targets, unmapped }
}

async function readProjection(store: ArtifactStore, id: string) {
  if (!hash.test(id)) throw new Error('IC_WORKFLOW_HISTORY_TARGET_INVALID')
  const bytes = await store.read({ storageKind: 'sanitized', credentialBearing: false, digest: id, bytes: 0 })
  if (!bytes || sha256(bytes) !== id) throw new Error('IC_WORKFLOW_HISTORY_DIGEST_INVALID')
  return parseProjection(JSON.parse(bytes.toString('utf8')) as unknown)
}

function parseProjection(record: unknown) {
  if (
    !isRecord(record) ||
    record.schema !== schema ||
    typeof record.sourceBinding !== 'string' ||
    typeof record.index !== 'number' ||
    !Number.isSafeInteger(record.index) ||
    record.index < 0 ||
    record.definition == null
  )
    throw new Error('IC_WORKFLOW_HISTORY_TARGET_INVALID')
  return { record, index: record.index, sourceBinding: record.sourceBinding }
}

async function verifiedSource(
  store: ArtifactStore,
  report: MigrationReport,
  mapping: MigrationReport['mappings'][number],
  record: Record<string, unknown>,
) {
  const file = report.files.find(
    (f) => f.sourceKey === mapping.sourceKey && f.digest === mapping.sourceDigest && f.artifactKind === 'raw',
  )
  if (
    !file ||
    !hash.test(file.digest) ||
    record.sourceDigest !== file.digest ||
    record.sourceKey !== file.sourceKey
  )
    throw new Error('IC_WORKFLOW_HISTORY_SOURCE_INVALID')
  if (
    !(await store.verify({
      storageKind: 'raw',
      digest: file.digest,
      bytes: file.bytes,
      credentialBearing: false,
    }))
  )
    throw new Error('IC_WORKFLOW_HISTORY_SOURCE_INVALID')
  return file
}

// 调用方先授权迁移范围。只读该批次账本中可回溯到原始 SQLite 的私有投影。
export async function readIcWorkflowHistory(
  store: ArtifactStore,
  scope: MigrationScope,
  report: MigrationReport,
  id: string,
) {
  const unit = report.units.find(
    (u) =>
      u.kind === 'ic-sqlite' &&
      u.targets.some((t) => t.kind === kind && t.status === 'retained' && t.id === id),
  )
  const mapping = report.mappings.find(
    (m) =>
      m.targetKind === kind && m.targetId === id && m.status === 'retained' && m.sourceKind === 'ic-sqlite',
  )
  if (!unit || !mapping) throw new Error('IC_WORKFLOW_HISTORY_TARGET_INVALID')
  const { record, index, sourceBinding } = await readProjection(store, id)
  if (sourceBinding && !unit.reasonCodes.includes('IC_OWNER_LINK_' + sourceBinding.slice(0, 24)))
    throw new Error('IC_WORKFLOW_HISTORY_SCOPE_INVALID')
  if (record.scopeDigest !== binding(scope, report.batchId) || record.unitId !== unit.id)
    throw new Error('IC_WORKFLOW_HISTORY_SCOPE_INVALID')
  const file = await verifiedSource(store, report, mapping, record)
  return {
    sourceKey: file.sourceKey,
    sourceDigest: file.digest,
    index,
    name: record.name,
    definition: record.definition,
  }
}

export async function verifyIcWorkflowHistory(
  store: ArtifactStore,
  scope: MigrationScope,
  report: MigrationReport,
): Promise<MigrationReport> {
  const targets = report.units.flatMap((u) => u.targets.filter((t) => t.kind === kind))
  const expected = report.units.reduce((n, u) => n + (u.metrics.workflows_source ?? 0), 0)
  const retained = report.units.reduce((n, u) => n + (u.metrics.workflows_retained ?? 0), 0)
  const mapped = report.mappings.filter((m) => m.targetKind === kind)
  if (!expected && !targets.length && !retained && !mapped.length) return report
  const rows = new Set<string>()
  for (const t of targets) {
    try {
      const row = await readIcWorkflowHistory(store, scope, report, t.id)
      rows.add(JSON.stringify([row.sourceKey, row.index]))
    } catch {
      // 校验结果只公开计数。
    }
  }
  const passed = [rows.size, targets.length, retained, mapped.length].every((count) => count === expected)
  return {
    ...report,
    checks: [
      ...report.checks,
      {
        id: kind,
        status: passed ? 'passed' : 'failed',
        expected,
        actual: rows.size,
        detail: 'IC historical definitions retained privately, without executable workflows',
      },
    ],
  }
}
