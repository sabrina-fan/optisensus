export type GalleryLibrary =
  | 'local'
  | 'opus'
  | 'hat9'
  | 'showreel'
  | 'studio'
  | 'shotcraft'
  | 'prompts'
  | 'hyperframes'
  | 'code'
  | 'juzu'
  | 'hub'
  | 'catalog'
export type GalleryKind = 'style' | 'effect' | 'reference' | 'engine'
export type CoverSource = 'illustration' | 'source' | 'catalog' | 'hub-example'
export type PreviewSource = 'adapted' | 'hub-example' | 'source' | 'native' | 'official' | 'catalog'
export type AuthorizationStatus = 'authorized' | 'unauthorized' | 'expired'
export type GalleryBindingKind = 'gallery-reference' | 'gallery-style' | 'history-footage' | 'none'

export type GalleryAuthorization = {
  status: AuthorizationStatus
  scope: string
  licenseId: string | null
  expiresAt: string | null
}

export type GalleryCover = { source: CoverSource; label: string }
export type GalleryPreview = { source: PreviewSource; label: string }
export type GalleryStyle = {
  entryId: string | null
  library: GalleryLibrary
  kind: GalleryKind
  name: string
  family: string
  note: string
}

export type GalleryEntryView = {
  entryId: string
  library: GalleryLibrary
  kind: GalleryKind
  name: string
  family: string
  note: string
  cover: GalleryCover
  preview: GalleryPreview | null
  coverSource: CoverSource
  previewSource: PreviewSource | null
  authorization: GalleryAuthorization
  authorizationActive: boolean
  referenceAllowed: boolean
  styleBindable: boolean
  createdAt: string
  updatedAt: string
}

export type GalleryTemplateCore = {
  templateId: string
  version: number
  name: string
  kind: 'editing-style'
  workbench: 'cy'
  style: GalleryStyle
  cover: GalleryCover
  preview: GalleryPreview | null
  authorization: GalleryAuthorization
  snapshotHash: string
}

export type GalleryTemplateView = GalleryTemplateCore & {
  status: 'active' | 'retired'
  latestVersion: number
}

export type GalleryClipView = {
  clipId: string
  projectId: string
  title: string
  version: number
  status: 'ready' | 'deleted'
  authorization: GalleryAuthorization
  authorizationActive: boolean
  referenceAllowed: boolean
  createdAt: string
  updatedAt: string
}

export type GalleryBindingSnapshot =
  | {
      kind: 'gallery-reference' | 'gallery-style'
      entryId: string
      name: string
      library: GalleryLibrary
      family: string
      cover: GalleryCover
      preview: GalleryPreview | null
      authorization: GalleryAuthorization
    }
  | {
      kind: 'history-footage'
      clipId: string
      title: string
      version: number
      authorization: GalleryAuthorization
    }
  | { kind: 'none' }

export type GalleryTaskItemView = {
  position: number
  itemKey: string
  label: string
  binding: GalleryBindingSnapshot
}

export type GalleryTaskView = {
  taskId: string
  projectId: string
  title: string
  template: GalleryTemplateCore
  items: GalleryTaskItemView[]
  createdAt: string
}

export type GalleryTaskSummaryView = {
  taskId: string
  projectId: string
  title: string
  templateId: string
  templateVersion: number
  templateName: string
  createdAt: string
}

export type GalleryBindingInput =
  | { kind: 'gallery-reference'; entryId: string }
  | { kind: 'gallery-style'; entryId: string }
  | { kind: 'history-footage'; clipId: string }
  | { kind: 'none' }

export type GalleryTaskPayload = {
  title: string
  templateId: string
  templateVersion: number
  items: { itemKey: string; label: string; binding: GalleryBindingInput }[]
}

export const LIBRARY_LABELS: Readonly<Record<GalleryLibrary, string>> = {
  local: '本地图鉴',
  opus: 'OPUS',
  hat9: 'HAT9',
  showreel: 'Showreel',
  studio: 'Studio',
  shotcraft: 'Shotcraft',
  prompts: '提示参考',
  hyperframes: 'HyperFrames',
  code: '代码引擎',
  juzu: 'JUZU',
  hub: 'Hub',
  catalog: '图鉴目录',
}

export const AUTHORIZATION_LABELS: Readonly<Record<AuthorizationStatus, string>> = {
  authorized: '已授权',
  unauthorized: '未授权',
  expired: '授权已过期',
}

export const BINDING_LABELS: Readonly<Record<GalleryBindingKind, string>> = {
  'gallery-reference': '图鉴参考片',
  'gallery-style': '图鉴风格',
  'history-footage': '历史成片',
  none: '不绑定',
}

export function galleryKindLabel(kind: GalleryKind): string {
  return { style: '风格', effect: '效果', reference: '参考', engine: '引擎' }[kind]
}

export function entryCardState(entry: GalleryEntryView): string {
  if (entry.referenceAllowed) return '可引用为参考片'
  if (entry.styleBindable) return '示意封面 · 不可作参考片 · 仅可绑定风格'
  return '未授权或已过期 · 不可引用'
}

export function clipCardState(clip: GalleryClipView): string {
  if (clip.status === 'deleted') return '已删除 · 新建任务不可引用 · 旧任务仍保留'
  if (clip.referenceAllowed) return '可作历史成片参考'
  return '未授权或已过期 · 不可引用'
}

export function templateStatusLabel(status: GalleryTemplateView['status']): string {
  return status === 'active' ? '生效中' : '已停用'
}

export function authorizationActive(auth: GalleryAuthorization, nowMs = Date.now()): boolean {
  if (auth.status !== 'authorized') return false
  if (auth.expiresAt === null) return true
  const expires = Date.parse(auth.expiresAt)
  return Number.isFinite(expires) && expires > nowMs
}

export function formatExpiry(expiresAt: string | null): string {
  if (expiresAt === null) return '长期有效'
  return `${expiresAt.slice(0, 10)} 到期`
}

export function shortHash(value: string): string {
  return value.length > 16 ? `${value.slice(0, 8)}…${value.slice(-8)}` : value
}

export function bindingSourceId(binding: GalleryBindingSnapshot): string {
  if (binding.kind === 'none') return ''
  return binding.kind === 'history-footage' ? binding.clipId : binding.entryId
}

export function bindingSummary(binding: GalleryBindingSnapshot): string {
  if (binding.kind === 'none') return '不绑定图鉴或历史成片'
  if (binding.kind === 'history-footage') {
    return `${BINDING_LABELS[binding.kind]} · ${binding.title} · 版本 ${binding.version}`
  }
  return `${BINDING_LABELS[binding.kind]} · ${binding.name}（${binding.entryId}）`
}

export function galleryBasePath(workspaceId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/gallery`
}

export function galleryProjectBasePath(base: string, projectId: string): string {
  return `${base}/projects/${encodeURIComponent(projectId)}`
}

export function taskSummaryOf(task: GalleryTaskView): GalleryTaskSummaryView {
  return {
    taskId: task.taskId,
    projectId: task.projectId,
    title: task.title,
    templateId: task.template.templateId,
    templateVersion: task.template.version,
    templateName: task.template.name,
    createdAt: task.createdAt,
  }
}
