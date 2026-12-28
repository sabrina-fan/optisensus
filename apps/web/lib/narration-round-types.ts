import type { TaskMoney } from './jm-cny.ts'
import type { JmTask } from './narration-types.ts'

export type JmRoundDownloadKind = 'full_video' | 'record' | 'segment'

export type JmRoundDownload = {
  kind: JmRoundDownloadKind
  label: string
  fileName?: string
  segmentIndex?: number
}

export type JmRoundSegment = {
  index: number
  text: string
  duration: number
  status: string
  cost: number
  file: string | null
}

export type JmRoundOutput = {
  compositionId: string | null
  versionNumber: number | null
  fileName: string
  contentType: string | null
  byteSize: number | null
  sha256: string | null
  createdAt: string | null
}

export type JmRoundHistory = TaskMoney & {
  roundNumber: number
  roundKey: string
  name: string
  status: string
  archivedAt: string
  budget: number
  spent: number
  authorized: boolean
  output: JmRoundOutput | null
  segments: JmRoundSegment[]
  downloads: JmRoundDownload[]
}

export type JmRoundsView = {
  taskId: string
  roundNumber: number
  roundKey: string
  rounds: JmRoundHistory[]
}

export type JmRestartResult = {
  unchanged: boolean
  task: JmTask
  rounds: JmRoundHistory[]
}

export type JmRoundRecord = {
  schemaVersion: string
  fileName: string
  record: Record<string, unknown>
}

export type JmEditScript = {
  schemaVersion: string
  fileName: string
  export: Record<string, unknown> & {
    task_id: string
    task_version: number
    round: { number: number; key: string }
    planned_segments: Record<string, unknown>[]
    history: Record<string, unknown>[]
  }
}

export type JmSaveTemplateResult = {
  library: { id: string; name: string }
  task: JmTask
}
