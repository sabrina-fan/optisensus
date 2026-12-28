import type {
  JmDurationSource,
  JmJsonObject,
  JmPromptHistoryEntry,
  JmSegment,
  JmShootingMode,
  JmTaskRecord,
  JmWorkbench,
} from './types.js'
import type { JmProjectScope } from '../jm-store-scope-types.js'
import type { TourSettings } from './tour/types.js'

export type JmEditorDraftRecord = {
  id: string
  taskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  roundKey: string
  version: number
  baseline: string
  snapshot: JmJsonObject
  pending: boolean
  editedAt: number
  checkpoint: string
  savedAt: string
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type JmCreateEditorDraftStoreInput = {
  id: string
  taskId: string
  scope: JmProjectScope
  roundKey: string
  version: number
  baseline: string
  snapshot: JmJsonObject
  pending: boolean
  editedAt: number
  checkpoint: string
  savedAt: Date
  createdByUserId: string
  now: Date
}

export type JmEditorDraftView = {
  id: string
  task: string
  round_key: string
  version: number
  baseline: string
  snapshot: JmJsonObject
  pending: boolean
  edited_at: number
  checkpoint: string
  saved_at: string
}

export type JmRoundOutputRecord = {
  composition_id: string
  version_number: number
  file_name: string
  content_type: string
  byte_size: number
  sha256: string
  platform_version_id: string
  holder_id: string
  created_at: string
}

export type JmTaskRoundRecord = {
  id: string
  taskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  roundNumber: number
  roundKey: string
  name: string
  status: string
  archivedAt: string
  feeCurrency?: 'CNY' | null
  budget: number
  spent: number
  authorized: boolean
  output: JmRoundOutputRecord | null
  snapshot: JmJsonObject
  requestKey: string | null
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type JmCreateTaskRoundStoreInput = {
  id: string
  taskId: string
  scope: JmProjectScope
  roundNumber: number
  roundKey: string
  name: string
  status: string
  archivedAt: Date
  feeCurrency?: 'CNY' | null
  budget: number
  spent: number
  authorized: boolean
  output: JmRoundOutputRecord | null
  snapshot: JmJsonObject
  requestKey: string
  createdByUserId: string
  now: Date
}

export type JmRestartTaskUpdate = {
  name: string
  script: string
  scene: string
  speed: number
  feeCurrency?: 'CNY' | null
  budget: number
  segments: readonly JmSegment[]
  durationSource: JmDurationSource
  expectedSeconds: number | null
  timing: JmTaskRecord['timing']
  shootingMode: JmShootingMode
  wardrobe: string
  tourSettings: TourSettings | null
  promptHistory: readonly JmPromptHistoryEntry[]
}

export type JmRestartTaskStoreInput = {
  taskId: string
  scope: JmProjectScope
  requestKey: string
  expectedVersion: number | null
  round: JmCreateTaskRoundStoreInput
  update: JmRestartTaskUpdate
  now: Date
}

export type JmRestartTaskStoreResult = {
  unchanged: boolean
  task: JmTaskRecord
  rounds: JmTaskRoundRecord[]
}

export type JmRoundSegmentView = {
  index: number
  text: string
  duration: number
  status: string
  cost: number
  file: string | null
}

export type JmRoundOutputView = {
  composition_id: string | null
  version_number: number | null
  file_name: string
  content_type: string | null
  byte_size: number | null
  sha256: string | null
  created_at: string | null
}

export type JmRoundDownloadView = {
  kind: 'full_video' | 'record' | 'segment'
  label: string
  file_name?: string
  segment_index?: number
}

export type JmRoundHistoryView = {
  round_number: number
  round_key: string
  name: string
  status: string
  archived_at: string
  budget_cny?: import('../cny.ts').Cny
  spent_cny?: import('../cny.ts').Cny
  budget: number
  spent: number
  authorized: boolean
  output: JmRoundOutputView | null
  segments: JmRoundSegmentView[]
  downloads: JmRoundDownloadView[]
}
