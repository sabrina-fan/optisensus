import { asRecord, readJsonRecord, type JsonRecord } from '../../../lib/identity-client.ts'
import { mediaId, positive } from '../../../lib/hypit-media.ts'
export const labels = {
  prepared: '待确认',
  queued: '排队中',
  running: '构建中',
  built: '已构建，等待发布',
  publishing: '发布中',
  cancel_requested: '取消请求处理中',
  cancelled: '已取消',
  failed: '构建失败',
  reconcile_required: '原单待核对，请勿重复提交',
  succeeded: '发布成功',
}
const reasons: Record<string, string> = {
  HYPIT_PRICE_UNKNOWN: '核价未就绪',
  HYPIT_LICENSE_BLOCKED: '构建许可未就绪',
  HYPIT_RUNTIME_UNAVAILABLE: '隔离运行环境未就绪',
  HYPIT_FORBIDDEN: '授权已失效',
  HYPIT_CAPACITY: '运行容量不足',
  HYPIT_KEY_CONFLICT: '请求键冲突，请核对原单',
  HYPIT_STALE: '画布或任务已变化，请核对原单',
}
export function reason(code: unknown) {
  if (typeof code === 'string' && Object.hasOwn(reasons, code)) return reasons[code]
  return '构建条件未满足，请核对工程与授权'
}
export class BuildFailure extends Error {}
function error(status: number, code: unknown) {
  if (status === 401 || status === 403 || status === 404) return '任务不存在或权限已失效，请重新核对授权。'
  if (status === 409) return '状态已变化，请重新查询原单。'
  if (status === 503) return '许可、核价或运行服务未就绪，请核对原单。'
  return reason(code)
}
export async function request(path: string, abort: AbortSignal, body?: JsonRecord) {
  const post =
    body === undefined
      ? { method: 'GET' }
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
  const res = await fetch(path, {
    ...post,
    signal: AbortSignal.any([abort, AbortSignal.timeout(125000)]),
    cache: 'no-store',
    redirect: 'error',
    credentials: 'same-origin',
  })
  const data = await readJsonRecord(res)
  if (!res.ok) throw new BuildFailure(error(res.status, data?.code))
  if (data?.status !== 'ok' || (res.status !== 200 && res.status !== 202)) throw Error()
  return data
}
function hash(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value)
}
function timestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}
function number(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}
function spec(d: JsonRecord) {
  const { target, width, height, frameRate, frameCount, durationSeconds } = d
  if (typeof target !== 'string' || !target || !positive(width) || !positive(height)) throw Error()
  if (!positive(frameCount) || !number(frameRate) || !number(durationSeconds)) throw Error()
  return { target, width, height, frameRate, frameCount, durationSeconds }
}
export function draft(value: unknown, canvas: string) {
  const d = asRecord(value)
  if (!d || d.canvasId !== canvas) throw Error()
  const { draftId, canvasVersion, snapshotSha256, canSubmit, blockedCode, expiresAt } = d
  if (!mediaId(draftId) || !positive(canvasVersion) || !hash(snapshotSha256)) throw Error()
  if (typeof canSubmit !== 'boolean' || !timestamp(expiresAt)) throw Error()
  if (blockedCode !== null && !mediaId(blockedCode)) throw Error()
  return { draftId, canvasVersion, snapshotSha256, canSubmit, blockedCode, expiresAt, ...spec(d) }
}
function output(value: unknown) {
  const file = asRecord(value)
  if (!file || !mediaId(file.assetId) || !mediaId(file.versionId)) throw Error()
  if (!hash(file.sha256) || !positive(file.bytes) || !mp4(file.fileName)) throw Error()
  return { versionId: file.versionId, bytes: file.bytes, sha256: file.sha256, fileName: file.fileName }
}
export function mp4(value: unknown): value is string {
  return typeof value === 'string' && /^[\p{L}\d _().-]{1,200}\.mp4$/iu.test(value)
}
function status(state: unknown): state is keyof typeof labels {
  return typeof state === 'string' && Object.hasOwn(labels, state)
}
function metadata(row: JsonRecord) {
  const { revision, createdAt, attempt, updatedAt } = row
  if (!positive(revision) || !timestamp(createdAt) || !timestamp(updatedAt)) throw Error()
  if (attempt !== 0 && !positive(attempt)) throw Error()
  return { revision, createdAt, attempt }
}
export function receipt(value: unknown, canvas: string, id?: string) {
  const d = draft(value, canvas)
  const row = asRecord(value)!
  const { runId, state } = row
  if (runId !== d.draftId || (id && runId !== id) || !status(state)) throw Error()

  if (state !== 'succeeded' && row.output !== null) throw Error()
  return {
    ...d,
    state,
    ...metadata(row),
    code: row.code,
    output: state === 'succeeded' ? output(row.output) : null,
  }
}
export type Draft = ReturnType<typeof draft>
export type Run = ReturnType<typeof receipt>
