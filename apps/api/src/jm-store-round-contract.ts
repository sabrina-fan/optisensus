import type {
  JmCreateEditorDraftStoreInput,
  JmEditorDraftRecord,
  JmRestartTaskStoreInput,
  JmRestartTaskStoreResult,
  JmTaskRoundRecord,
} from './jm/round-types.js'
import type { JmProjectScope, JmScope } from './jm-store-scope-types.js'
import type {
  JmAuthorization,
  JmLibraryAssetRecord,
  JmLibraryRecord,
  JmMediaRole,
  JmPurpose,
  JmTaskMediaRecord,
  JmTaskRecord,
} from './jm/types.js'

export type JmSaveTaskAsTemplateLibraryInput = {
  id: string
  scope: JmScope
  name: string
  purpose: JmPurpose
  authorization: JmAuthorization
  createdByUserId: string
  now: Date
}

export type JmSaveTaskAsTemplateAssetInput = {
  id: string
  role: JmMediaRole
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  platformVersionId: string
}

export type JmSaveTaskAsTemplateStoreInput = {
  taskId: string
  scope: JmProjectScope
  expectedTaskVersion: number
  library: JmSaveTaskAsTemplateLibraryInput
  materialRevision: string
  assets: readonly JmSaveTaskAsTemplateAssetInput[]
  now: Date
}

export type JmRoundStore = {
  draftForTask(taskId: string, roundKey: string, scope: JmProjectScope): Promise<JmEditorDraftRecord | null>
  draftByCheckpoint(
    taskId: string,
    checkpoint: string,
    scope: JmProjectScope,
  ): Promise<JmEditorDraftRecord | null>
  createDraft(input: JmCreateEditorDraftStoreInput): Promise<JmEditorDraftRecord>
  roundsForTask(taskId: string, scope: JmProjectScope): Promise<JmTaskRoundRecord[]>
  roundByRequestKey(
    taskId: string,
    requestKey: string,
    scope: JmProjectScope,
  ): Promise<JmTaskRoundRecord | null>
  roundByKey(taskId: string, roundKey: string, scope: JmProjectScope): Promise<JmTaskRoundRecord | null>
  restartTask(input: JmRestartTaskStoreInput): Promise<JmRestartTaskStoreResult>
  saveTaskAsTemplate(input: JmSaveTaskAsTemplateStoreInput): Promise<{
    library: JmLibraryRecord
    assets: JmLibraryAssetRecord[]
    task: JmTaskRecord
    media: JmTaskMediaRecord[]
  }>
}

export type { JmScope }
