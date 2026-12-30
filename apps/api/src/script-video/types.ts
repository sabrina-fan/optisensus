import type { WorkbenchRole } from '../access-policy.js'

export type ScriptRatio = '9:16' | '16:9'
export type ScriptVideoQuality = '480p' | '720p' | '1080p'
export type ScriptTaskKind = 'storyboard' | 'video'
export type ScriptTaskStatus = 'pending' | 'succeeded' | 'failed'
export type ScriptRenderStatus = 'pending' | 'succeeded' | 'failed'

type ScriptVideoScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'ic'
  projectId: string
}

export type ScriptVideoOwnerScope = ScriptVideoScope & { ownerUserId: string }

export type ScriptVideoHttpScope = ScriptVideoScope & {
  userId: string
  role: WorkbenchRole
  canWrite: boolean
}

export type ScriptVideoRoute = {
  workspaceId: string
  workbench: string
  projectId: string
  cookieHeader: string | undefined
}

export type ScriptRowSetting = {
  ratio?: ScriptRatio
  seconds?: number
  title?: string
}

export type ScriptRow = {
  index: number
  itemKey: string
  text: string
  title: string
  ratio: ScriptRatio
  seconds: number
  spoken: number
  secondsValid: boolean
  warning: string | null
}

export type ScriptSettings = {
  shootingRequirements: string
  aiStoryboard: boolean
  autoGenerate: boolean
  storyboardProfileKey: string | null
  videoProfileKey: string | null
  videoQuality: ScriptVideoQuality
  videoGenerateAudio: boolean
  videoWorkflowRef: string | import('../mp-005-contract.js').ModelGenerationWorkflowInput | null
}

export type GraphNode = {
  id: string
  kind: 'text' | 'video'
  role: 'source' | 'prompt' | 'video'
  title: string
  content: string
  rowIndex: number
  metadata: Record<string, unknown>
}

export type GraphEdge = {
  id: string
  from: string
  to: string
  referenceOrder: number
}

export type ScriptWarning = {
  itemKey: string
  rowIndex: number
  message: string
}

export type TaskNodeState = {
  status: ScriptTaskStatus | NonNullable<TaskResult['disposition']>
  assetId?: string
  assetVersionId?: string
  errorCode?: string
}

export type ScriptGraph = {
  rows: ScriptRow[]
  settings: ScriptSettings
  nodes: GraphNode[]
  edges: GraphEdge[]
  nodeCount: number
  edgeCount: number
  warnings: ScriptWarning[]
  canCreate: boolean
}

export type ScriptSnapshot = {
  format: 'optisensus.script-video@1'
  name: string
  sourceExampleId: string | null
  rows: ScriptRow[]
  settings: ScriptSettings
}

export type ScriptVideoCopyRecord = {
  id: string
  scope: ScriptVideoOwnerScope
  requestKey: string
  requestHash: string
  sourceExampleId: string | null
  name: string
  latestVersion: number
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type ScriptVideoVersionRecord = {
  id: string
  scope: ScriptVideoOwnerScope
  copyId: string
  version: number
  name: string
  sourceExampleId: string | null
  snapshot: ScriptSnapshot
  snapshotDigest: string
  createdByUserId: string
  createdAt: string
}

export type VideoPurpose = 'media.generate' | 'video.generate'

export type TaskResult = {
  videoPurpose?: VideoPurpose
  batchKey?: string
  dispatching?: boolean
  stopRequested?: boolean
  disposition?: 'stop_requested' | 'stopped' | 'cancelled'
  promptText?: string
  invocationId?: string
  modelId?: string
  provider?: string
  configVersion?: number
  assetId?: string
  assetVersionId?: string
  assetName?: string
  fileName?: string
  digest?: string
  mediaType?: string
  byteSize?: number
  width?: number
  height?: number
  durationMs?: number
}

export type ScriptVideoTaskRecord = {
  id: string
  scope: ScriptVideoOwnerScope
  copyId: string
  version: number
  kind: ScriptTaskKind
  itemKey: string
  status: ScriptTaskStatus
  attempt: number
  profileKey: string
  requestKey: string
  invocationId: string | null
  result: TaskResult
  errorCode: string | null
  errorMessage: string | null
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type ScriptVideoRenderRecord = {
  id: string
  scope: ScriptVideoOwnerScope
  copyId: string
  version: number
  requestKey: string
  requestHash: string
  status: ScriptRenderStatus
  attempt: number
  title: string
  recipeDigest: string
  outputVersionId: string | null
  outputSha256: string | null
  outputBytes: number | null
  fileName: string | null
  manifest: Record<string, unknown>
  archiveId: string | null
  errorCode: string | null
  errorMessage: string | null
  createdByUserId: string
  createdAt: string
  updatedAt: string
}
