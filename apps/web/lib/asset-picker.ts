import { assetCatalog, preview, workspace, identity } from './business-api/shared.ts'
import type { CatalogEntry, CatalogScope } from './asset-catalog-types.ts'
import type { PreviewAssetSummary } from './preview-model.ts'
import { sessionAccountKey } from './workbench-session-identity.ts'

export type PickerTarget = CatalogScope & { projectId: string; account: string; canWrite: boolean }
export type Shelf = 'private' | 'public'
export type PickedAsset = {
  assetId: string
  currentVersion: NonNullable<PreviewAssetSummary['currentVersion']>
  version: string
  name: string
  kind: 'image' | 'video' | 'audio'
  contentType: string
}

const formats = {
  image: ['image/png', 'image/jpeg', 'image/webp'],
  video: ['video/mp4', 'video/webm'],
  audio: ['audio/mpeg', 'audio/wav'],
}

export function restriction(target: PickerTarget, item: CatalogEntry) {
  if (!target.canWrite) return '项目只读，不能选用素材'
  if (!/^(cat|pub)_.+/u.test(item.id) || !item.version || item.unavailable || item.rights?.reference !== true)
    return '此版本未授权项目引用'
  return formatRestriction(target, item)
}
function formatRestriction(target: PickerTarget, item: CatalogEntry) {
  if (item.kind === 'text' || item.kind === 'model' || !formats[item.kind].includes(item.contentType ?? ''))
    return '当前格式不支持作为项目媒体'
  if (target.workbench === 'jm' && !['image/png', 'image/jpeg', 'video/mp4'].includes(item.contentType ?? ''))
    return '即梦参考仅支持 PNG、JPEG 或 MP4'
  if (target.workbench === 'cy' && item.kind !== 'video') return '剪辑源需要 MP4 或 WebM 视频'
  return ''
}

export async function accountKey(signal: AbortSignal) {
  // 会话响应也由工作台订阅。关闭选择器只丢弃本次结果，不中断其他订阅者读取响应体。
  signal.throwIfAborted()
  const response = await workspace.readSession(AbortSignal.timeout(5000))
  const payload = await identity.readJsonRecord(response)
  signal.throwIfAborted()
  const id = identity.asRecord(payload?.user)?.id
  if (response.ok && payload?.status === 'ok' && typeof id === 'string') return sessionAccountKey(id)
  return null
}

function findProject(projects: unknown, projectId: string) {
  return Array.isArray(projects) && projects.map(identity.asRecord).find((item) => item?.id === projectId)
}
function writable(detail: Record<string, unknown>, project: Record<string, unknown>) {
  return detail.canWrite === true && detail.role !== 'viewer' && project.canWrite === true
}
export async function checkTarget(target: PickerTarget, signal: AbortSignal) {
  const { workspaceId, workbench, projectId } = target
  const response = await workspace.readWorkbenchDetail(workspaceId, workbench, signal)
  const detail = await identity.readJsonRecord(response)
  const project = findProject(detail?.projects, projectId)
  if (
    !response.ok ||
    detail?.workbench !== workbench ||
    identity.asRecord(detail.workspace)?.id !== workspaceId ||
    !project
  )
    throw new Error('目标项目不可访问')
  if (!writable(detail, project) || !target.canWrite) throw new Error('项目只读，不能选用素材')
}

export async function loadCandidate(target: PickerTarget, item: CatalogEntry, signal: AbortSignal) {
  const detail = await assetCatalog.detail(target.workspaceId, target.workbench, item.id, signal)
  if (!detail.ok) throw new Error(detail.message)
  if (
    detail.data.version !== item.version ||
    detail.data.kind !== item.kind ||
    detail.data.contentType !== item.contentType
  )
    throw new Error('素材版本已变化，请刷新后重选')
  return detail.data
}

function matchesTarget(asset: PreviewAssetSummary, target: PickerTarget, item: CatalogEntry) {
  const record = identity.asRecord(asset)
  return (
    record?.purpose === 'reference' &&
    record.status === 'active' &&
    record.projectId === target.projectId &&
    record.category === item.kind
  )
}
async function resolveAsset(
  target: PickerTarget,
  item: CatalogEntry,
  receipt: { assetId: string; version: string },
): Promise<PickedAsset> {
  const base = preview.previewBasePath(target.workspaceId, target.workbench, target.projectId)
  const assets = await preview.fetchPreviewAssets(base)
  const asset = assets.find((a) => a.id === receipt.assetId && matchesTarget(a, target, item))
  const version = asset?.currentVersion
  if (
    !asset ||
    !version ||
    version.versionId !== receipt.version ||
    version.contentType !== item.contentType ||
    item.kind === 'text' ||
    item.kind === 'model'
  )
    throw new Error('未能核对目标版本，请重试')
  return {
    ...receipt,
    currentVersion: version,
    name: asset.name,
    kind: item.kind,
    contentType: version.contentType,
  }
}

export async function pickAsset(
  target: PickerTarget,
  item: CatalogEntry,
  intent: ReturnType<typeof assetCatalog.createIntent>,
  signal: AbortSignal,
) {
  const fresh = await loadCandidate(target, item, signal)
  const reason = restriction(target, fresh)
  if (reason) throw new Error(reason)
  await checkTarget(target, signal)
  if ((await accountKey(signal)) !== target.account) throw new Error('账号已切换，请重新打开素材库')
  signal.throwIfAborted()
  const { workspaceId, workbench, projectId } = target
  const requestId = intent.for([target, item.id, item.version])
  const result = await assetCatalog.select({ workspaceId, workbench }, item.id, projectId, requestId, signal)
  if (!result.ok) throw new Error(result.message)
  signal.throwIfAborted()
  return resolveAsset(target, fresh, result.data)
}
