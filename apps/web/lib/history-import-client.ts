import { asRecord, readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import type { Scope, Archive, Preview, Receipt } from './history-import-types.ts'
export { mountHistoryImport } from './history-import-view.ts'

function required(field: unknown) {
  if (typeof field !== 'string' || !field.trim()) throw new Error('无效字段')
  return field
}
function count(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('无效数量')
  return value
}
function rows(value: unknown): JsonRecord[] {
  if (!Array.isArray(value)) throw new Error('无效清单')
  return value.map((item: unknown) => {
    const row = asRecord(item)
    if (!row) throw new Error('无效条目')
    return row
  })
}
function identifier(value: unknown) {
  const id = required(value)
  if (!/^[a-zA-Z0-9_-]{1,128}$/u.test(id)) throw new Error('无效编号')
  return id
}
function issues(report: JsonRecord) {
  return [
    ...rows(report.missingMedia).map(
      (m) => '缺失媒体 · ' + required(m.expectedPath) + ' · ' + required(m.field),
    ),
    ...rows(report.findings).map((f) => required(f.message) + ' · ' + required(f.location)),
    ...rows(report.unparseableFields).map(
      (f) => '无法解析 · ' + required(f.location) + ' · ' + required(f.reason),
    ),
    ...rows(report.localPaths).map((p) => '本地路径 · ' + required(p.location) + ' · ' + required(p.value)),
  ]
}
function preview(value: unknown, scope: Scope, ok: boolean): Preview {
  const report = asRecord(value)
  if (!report) throw new Error('缺少报告')
  const format = asRecord(report.format)
  const writes = asRecord(report.expectedWrites)
  const sha = required(asRecord(report.archive)?.sha256)
  if (!format || !writes) throw new Error('报告不完整')
  const ready = ok && report.ready === true && format.workbench === scope.workbench
  if (!/^[a-f0-9]{64}$/u.test(sha)) throw new Error('无效摘要')
  return {
    id: ready ? identifier(report.id) : '',
    ready,
    sha,
    format: required(format.kind) + (typeof format.version === 'number' ? ' · v' + format.version : ''),
    projects: rows(report.projects).map((p) => required(p.name)),
    files: count(writes.mediaFiles),
    references: count(writes.assetReferences),
    issues: issues(report),
  }
}
function receipt(item: JsonRecord): Receipt {
  const project = asRecord(item.project)
  const source = asRecord(item.source)
  return {
    id: identifier(item.id),
    projectId: identifier(project?.id),
    name: required(project?.name),
    createdAt: required(item.createdAt),
    source: required(source?.projectId),
    version: required(source?.version),
    media: rows(asRecord(item.report)?.media).map(
      (m) =>
        required(m.archiveMember) +
        ' · ' +
        identifier(m.referenceId) +
        ' · ' +
        identifier(m.platformVersionId),
    ),
  }
}
async function request(scope: Scope, path: string, signal: AbortSignal, input?: unknown) {
  const url =
    '/api/workbench/workspaces/' +
    encodeURIComponent(scope.workspaceId) +
    '/workbenches/' +
    scope.workbench +
    '/imports/' +
    path
  const response = await fetch(url, {
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(125000)]),
    ...(input
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }
      : { method: 'GET' }),
  })
  const body = await readJsonRecord(response)
  if (!body) throw new Error('回执不完整')
  return { body, ok: response.ok && body.status === 'ok', status: response.status }
}
export async function preflight(scope: Scope, archive: Archive, signal: AbortSignal) {
  const { body, ok, status } = await request(scope, 'preflight', signal, {
    ...archive,
    includeAccountData: false,
  })
  if (!ok && status !== 422) return { error: safeErrorMessage(body, '预检失败，请重试') } as const
  return { preview: preview(ok ? body.preflight : body.report, scope, ok) } as const
}
export async function confirm(scope: Scope, archive: Archive, check: Preview, signal: AbortSignal) {
  if (!check.ready || !check.id) throw new Error('需要先通过预检')
  const { body, ok } = await request(scope, 'confirm', signal, {
    preflightId: check.id,
    archiveBase64: archive.archiveBase64,
    archiveSha256: check.sha,
  })
  if (!ok) return { error: safeErrorMessage(body, '未取得导入结果') } as const
  const imports = rows(body.imports).map(receipt)
  if (body.preflightId !== check.id || !imports.length || imports.length !== check.projects.length)
    throw new Error('回执不匹配')
  return { imports, reused: body.idempotent === true } as const
}
export async function getImport(scope: Scope, id: string, signal: AbortSignal) {
  const { body, ok } = await request(scope, identifier(id), signal)
  if (!ok) return { error: safeErrorMessage(body, '导入记录不可用') } as const
  const item = asRecord(body.import)
  if (item?.id !== id) throw new Error('回执不匹配')
  return { record: receipt(item) } as const
}
