export type DraftAuthorizationView = {
  state: 'active' | 'expired'
  expiresAt: string
  playbackPaused: boolean
  downloadPaused: boolean
}

export type DraftReferenceView = {
  referenceId: string
  assetId: string
  versionId: string
  state: string
  publishable: boolean
  position: number
  message: string
}

export type DraftVersionHistory = {
  version: number
  title: string
  text: string
  referenceCount: number
  current: boolean
  createdAt: string
}

export type DraftRenderRequestView = {
  requestId: string
  version: number
  requestKey: string
  status: string
  createdAt: string
}

export type DraftView = {
  draftId: string
  projectId: string
  title: string
  status: 'draft' | 'published'
  currentVersion: number
  publishedVersion: number | null
  publishedAt: string | null
  authorization: DraftAuthorizationView
  referencesConfirmed: boolean
  publishable: boolean
  renderable: boolean
  referenceCount: number
  pendingReferenceCount: number
  needsReselectCount: number
  references: DraftReferenceView[]
  versions: DraftVersionHistory[]
  renderRequests: DraftRenderRequestView[]
  createdAt: string
  updatedAt: string
}

export type DraftSummaryView = Omit<DraftView, 'references' | 'versions' | 'renderRequests' | 'createdAt'>

export type DraftAssetOption = {
  assetId: string
  name: string
  status: string
}

export type DraftGrantKind = 'playback' | 'download'

export type DraftGrantView = {
  kind: DraftGrantKind
  referenceId: string
  url: string
  method: string
  expiresAt: string
  purpose: string
  versionId: string
}

export type DraftSaveInput = {
  title: string
  text: string
  references: { assetId: string }[]
}

export type DraftReconcileResult = {
  outbox: { drained: number; pending: number }
  draft: DraftView
}

const REFERENCE_STATE_LABELS: Readonly<Record<string, string>> = {
  active: '已确认',
  pending_hold: '待确认',
  needs_reselect: '需重新选择',
  released: '已释放',
}

function workbenchProjectPath(workspaceId: string, workbench: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/${encodeURIComponent(workbench)}/projects/${encodeURIComponent(projectId)}`
}

export function draftBasePath(workspaceId: string, workbench: string, projectId: string): string {
  return `${workbenchProjectPath(workspaceId, workbench, projectId)}/drafts`
}

export function draftAssetsPath(workspaceId: string, workbench: string, projectId: string): string {
  return `${workbenchProjectPath(workspaceId, workbench, projectId)}/assets`
}

export function toDraftSummary(draft: DraftView): DraftSummaryView {
  return {
    draftId: draft.draftId,
    projectId: draft.projectId,
    title: draft.title,
    status: draft.status,
    currentVersion: draft.currentVersion,
    publishedVersion: draft.publishedVersion,
    publishedAt: draft.publishedAt,
    authorization: draft.authorization,
    referencesConfirmed: draft.referencesConfirmed,
    publishable: draft.publishable,
    renderable: draft.renderable,
    referenceCount: draft.referenceCount,
    pendingReferenceCount: draft.pendingReferenceCount,
    needsReselectCount: draft.needsReselectCount,
    updatedAt: draft.updatedAt,
  }
}

export function draftStatusLabel(status: DraftView['status']): string {
  return status === 'published' ? '已发布' : '草稿'
}

export function referenceStateLabel(state: string): string {
  return REFERENCE_STATE_LABELS[state] ?? '状态待核对'
}

export function draftAuthorizationLabel(authorization: DraftAuthorizationView): string {
  return authorization.state === 'active' ? '授权有效' : '授权已过期'
}

export function draftCanPlay(draft: DraftView, reference: DraftReferenceView): boolean {
  return reference.state === 'active' && !draft.authorization.playbackPaused
}

export function draftCanDownload(draft: DraftView, reference: DraftReferenceView): boolean {
  return reference.state === 'active' && !draft.authorization.downloadPaused
}

export function draftGrantExpiry(expiresAt: string): string {
  return expiresAt.replace('T', ' ').replace(/\.\d+Z$/u, 'Z')
}

export function toggleAssetSelection(selected: readonly string[], assetId: string): string[] {
  return selected.includes(assetId) ? selected.filter((item) => item !== assetId) : [...selected, assetId]
}
