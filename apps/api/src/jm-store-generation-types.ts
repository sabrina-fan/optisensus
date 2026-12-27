import type { JmGenerationState } from './jm/generation-types.js'
import type { JmSegmentVersionRecord } from './jm/segment-types.js'
import type { JmTailFrameState, JmTaskRecord } from './jm/types.js'
import type { JmProjectScope } from './jm-store-scope.js'

type JmTaskGenerationActivationInput = {
  attemptId: string
  prompt: string
  taskId: string
  scope: JmProjectScope
  segmentIndex: number
  baseVersionId: string | null
  versionId: string
  platformVersionId: string
  holderId: string
  sha256: string
  byteSize: number
  fileName: string
  contentType: string
  createdByUserId: string
  generationState: JmGenerationState
  generationStateForVersion?: (versionNumber: number) => JmGenerationState
  tailFrameState?: JmTailFrameState | null
  releaseOutbox?: readonly { id: string; platformVersionId: string; holderId: string }[]
  now: Date
}

export type JmTaskGenerationTx = {
  enqueuePortraitRelease(
    release: { id: string; platformVersionId: string; holderId: string },
    now: Date,
  ): Promise<void>
  readTask(): Promise<JmTaskRecord | null>
  saveGenerationState(state: JmGenerationState, now: Date): Promise<JmTaskRecord>
  activateGeneratedSegment(
    input: JmTaskGenerationActivationInput,
  ): Promise<{ task: JmTaskRecord; version: JmSegmentVersionRecord }>
}
