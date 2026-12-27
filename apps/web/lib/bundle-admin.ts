import { asRecord } from './identity-client.ts'

export const releasePattern = /^[a-f0-9]{64}$/u
export const labels = {
  discovered: '发现',
  shared: '工作台共享',
  personal: '个人专用',
  held: '待核实',
  excluded: '排除',
  failed: '失败',
}
type Counts = Record<keyof typeof labels, number>
export const sources = { ic: '无限画布', cy: 'CY·Studio', jm: '即梦', tutorial: '教程跟练包' }
export type Batch = {
  release: string
  source: keyof typeof sources
  version: number
  counts: Counts
  status: string
}
export type Report = Batch & {
  targetUserId: string | null | undefined
  rows: { key: string; status: string; reason: string }[]
}
export type Preview = Report & { targetUserId: string | null; digest: string }

function invalid(): never {
  throw new Error('INVALID_REPORT')
}
function parseCounts(raw: unknown): Counts {
  const obj = asRecord(raw)
  function amount(key: keyof Counts) {
    const n = obj?.[key]
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return invalid()
    return n
  }
  return {
    discovered: amount('discovered'),
    shared: amount('shared'),
    personal: amount('personal'),
    held: amount('held'),
    excluded: amount('excluded'),
    failed: amount('failed'),
  }
}
function knownSource(source: unknown): source is keyof typeof sources {
  return typeof source === 'string' && Object.hasOwn(sources, source)
}
function parseBatch(raw: unknown): Batch {
  const { release, source, version, counts, status } = asRecord(raw) ?? {}
  if (
    typeof release !== 'string' ||
    !releasePattern.test(release) ||
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    !knownSource(source)
  )
    return invalid()
  return {
    release,
    source,
    version,
    counts: parseCounts(counts),
    status: typeof status === 'string' ? status : '',
  }
}
function parseReport(raw: unknown, release: string): Report {
  const batch = parseBatch(raw)
  const { rows, targetUserId } = asRecord(raw) ?? {}
  if (batch.release !== release || !Array.isArray(rows) || rows.length !== batch.counts.discovered)
    return invalid()
  if (targetUserId != null && (typeof targetUserId !== 'string' || !targetUserId.trim())) return invalid()
  return {
    ...batch,
    targetUserId,
    rows: rows.map((rawRow) => {
      const { key, status, reason } = asRecord(rawRow) ?? {}
      if (typeof key !== 'string' || !/^[-.\w]+$/u.test(key) || typeof status !== 'string' || !status)
        return invalid()
      return {
        key,
        status,
        reason:
          typeof reason === 'string' && /^[-.\w]{1,100}$/u.test(reason)
            ? reason
            : reason
              ? '请核对审核记录'
              : '',
      }
    }),
  }
}
export class BundleFailure extends Error {
  constructor(readonly status: number) {
    super('BUNDLE_ERROR')
  }
}
async function send(path: string, body?: object) {
  const response = await fetch('/admin/bundles/api' + path, {
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(65000),
    ...(body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  })
  if (!response.ok) throw new BundleFailure(response.status)
  if (response.status === 204) return
  const payload: unknown = await response.json()
  return asRecord(payload)
}
export async function listBatches() {
  const batches = (await send(''))?.batches
  if (!Array.isArray(batches)) return invalid()
  return batches.map(parseBatch)
}
export async function detail(batch: Batch) {
  const report = parseReport(await send('/' + batch.release), batch.release)
  if (report.version !== batch.version || report.source !== batch.source || report.status !== batch.status)
    return invalid()
  return report
}
export async function preview(release: string): Promise<Preview> {
  const raw = await send('/preflight', { release })
  const report = parseReport(raw, release)
  const digest = raw?.digest
  if (typeof digest !== 'string' || !digest.trim() || report.targetUserId === undefined) return invalid()
  return { ...report, targetUserId: report.targetUserId, digest }
}
export function canPublish(report: Report) {
  return (
    report.counts.shared + report.counts.personal > 0 &&
    report.counts.failed === 0 &&
    !report.rows.some((r) => r.status === 'failed')
  )
}
export async function publish(report: Preview) {
  const { release, digest, targetUserId } = report
  const raw = await send('/publish', { release, digest, targetUserId })
  const result = parseReport(raw, release)
  if (
    result.status !== 'active' ||
    result.source !== report.source ||
    result.version !== report.version ||
    result.targetUserId !== targetUserId ||
    raw?.digest !== digest ||
    typeof raw.replayed !== 'boolean'
  )
    return invalid()
  return raw.replayed ? '已发布，未重复写入' : '已发布'
}
export async function withdraw(release: string) {
  await send('/' + release + '/withdraw', {})
  return '已撤回'
}
