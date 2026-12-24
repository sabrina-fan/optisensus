import type { FrameClientError } from '../../../../../../lib/frame-jobs-client.ts'
import type { FrameVersionKey } from '../../../../../../lib/frame-jobs-model.ts'
import type { FrameJobEvent, FrameJobView } from '../../../../../../lib/frame-jobs-types.ts'

export type FrameStreamStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'ended' | 'error'

type FrameBusy = 'load' | 'submit' | 'reconcile' | 'history' | null

export type FrameAttemptView = {
  readonly intentKey: string
  readonly operationId: string
  readonly state: 'unknown' | 'done'
  readonly jobId?: string
  readonly message?: string
}

export type FrameControllerOptions = {
  readonly base: string
  readonly projectId: string
  readonly projectRevision: number
  readonly canWrite: boolean
  readonly initialJobId: string
  readonly initialVersion: FrameVersionKey
}

export type FrameViewState = {
  readonly job: FrameJobView | null
  readonly history: FrameJobView[]
  readonly events: FrameJobEvent[]
  readonly replayed: boolean
  readonly notice: string
  readonly actionError: FrameClientError | null
  readonly busy: FrameBusy
  readonly attempt: FrameAttemptView | null
  readonly streamStatus: FrameStreamStatus
  readonly streamError: string
}

export const INITIAL_FRAME_VIEW: FrameViewState = {
  job: null,
  history: [],
  events: [],
  replayed: false,
  notice: '',
  actionError: null,
  busy: null,
  attempt: null,
  streamStatus: 'idle',
  streamError: '',
}
