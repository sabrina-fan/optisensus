type ScriptRatio = '9:16' | '16:9'
export type ScriptVideoQuality = '480p' | '720p' | '1080p'
export type ScriptTaskKind = 'storyboard' | 'video'
export type ScriptTaskStatus = 'stopped' | 'stop_requested' | 'cancelled' | 'pending' | 'succeeded' | 'failed'
export type ScriptRenderStatus = 'pending' | 'succeeded' | 'failed'

export type ScriptRowSetting = {
  ratio?: ScriptRatio
  seconds?: number
  title?: string
}

type ScriptWorkflow = { key: string; version: string }
export type ScriptSettings = {
  shootingRequirements: string
  aiStoryboard: boolean
  autoGenerate: boolean
  storyboardProfileKey: string | null
  videoProfileKey: string | null
  videoQuality: ScriptVideoQuality
  videoGenerateAudio: boolean
  videoWorkflowRef: ScriptWorkflow | string | null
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

export type ScriptGraphNode = {
  id: string
  kind: 'text' | 'video'
  role: string
  title: string
  content: string
  rowIndex: number
  metadata: Record<string, unknown>
}

export type ScriptGraphEdge = {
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

export type ScriptGraph = {
  rows: ScriptRow[]
  settings: ScriptSettings
  nodes: ScriptGraphNode[]
  edges: ScriptGraphEdge[]
  nodeCount: number
  edgeCount: number
  warnings: ScriptWarning[]
  canCreate: boolean
}

export type ScriptPreview = {
  preview: ScriptGraph
  rows: ScriptRow[]
  scriptsText: string
}

export type ScriptExampleSummary = {
  exampleId: string
  title: string
  description: string
  digest: string
  scriptCount: number
  nodeCount: number
  edgeCount: number
}

export type ScriptExampleDetail = {
  exampleId: string
  title: string
  description: string
  digest: string
  rows: ScriptRow[]
  scriptsText: string
  preview: ScriptGraph
}

export type ScriptCopySummary = {
  copyId: string
  name: string
  sourceExampleId: string | null
  latestVersion: number
  createdAt: string
  updatedAt: string
}

export type ScriptVersionSummary = {
  version: number
  name: string
  snapshotDigest: string
  createdAt: string
}

export type ScriptVersionDetail = ScriptVersionSummary & {
  sourceExampleId: string | null
  rows: ScriptRow[]
  settings: ScriptSettings
}

export type ScriptTaskResult = {
  videoPurpose?: string
  batchKey?: string
  modelId?: string
  promptText?: string
  provider?: string
  invocationId?: string
  configVersion?: number
  assetVersionId?: string
  assetId?: string
  assetName?: string
  fileName?: string
  digest?: string
  mediaType?: string
  byteSize?: number
  width?: number
  height?: number
  durationMs?: number
}

export type ScriptTaskView = {
  taskId: string
  version: number
  kind: ScriptTaskKind
  itemKey: string
  status: ScriptTaskStatus
  attempt: number
  profileKey: string
  invocationId: string | null
  result: ScriptTaskResult
  errorCode: string | null
  errorMessage: string | null
  updatedAt: string
}

export type ScriptRenderPlayback = {
  url: string
  method: string
  purpose: string
  versionId: string
  expiresAt: string
}

export type ScriptRenderView = {
  renderId: string
  status: ScriptRenderStatus
  copyId: string
  requestKey: string
  version: number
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
  updatedAt: string
  playback?: ScriptRenderPlayback
}

export type ScriptArchiveItem = {
  id: string
  itemKey: string
  kind: string
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  status: string
  versionId: string | null
  attempts: number
  lastErrorCode: string | null
}

export type ScriptArchive = {
  id: string
  projectId: string
  workbench: string
  archiveKey: string | null
  status: 'archiving' | 'partial_failure' | 'complete'
  manifestSha256: string | null
  generatedAt: string | null
  itemCount: number
  uploadedCount: number
  manifest: Record<string, unknown> | null
  items: ScriptArchiveItem[]
}

export type ScriptDownloadGrant = {
  grantId: string
  archiveId: string
  itemId: string
  versionId: string
  url: string
  method: string
  purpose: string
  expiresAt: string
}

export type ScriptCopyDetail = {
  copy: ScriptCopySummary
  version: ScriptVersionDetail
  versions: ScriptVersionSummary[]
  scriptsText: string
  preview: ScriptGraph
  tasks: ScriptTaskView[]
  renders: ScriptRenderView[]
}

export type ScriptModelProfile = {
  configVersion: number
  resolutions: string[]
  workflowOptions?: ScriptWorkflow[]
  workflowOnly?: boolean
  profileKey: string
  purpose: string
  displayName: string
  provider: string
  modelId: string
  available: boolean
  unavailableReason: string | null
}
