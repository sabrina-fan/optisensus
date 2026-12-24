import type { Dispatch, SetStateAction } from 'react'
import type { FrameDraft, FrameDraftAction } from '../../../../../../lib/frame-jobs-draft.ts'
import type { FrameJobEvent, FrameJobView } from '../../../../../../lib/frame-jobs-types.ts'
import type {
  FrameAttemptView,
  FrameControllerOptions,
  FrameViewState,
} from './frame-jobs-controller-types.ts'
import { upsertHistory } from './frame-jobs-controller-utils.ts'

export type FrameRuntimeCallbacks = {
  readonly getDraft: () => FrameDraft
  readonly dispatchDraftRaw: Dispatch<FrameDraftAction>
  readonly setState: Dispatch<SetStateAction<FrameViewState>>
}

export class FrameRuntimeCore {
  readonly options: FrameControllerOptions
  readonly getDraft: () => FrameDraft
  readonly dispatchDraftRaw: Dispatch<FrameDraftAction>
  private readonly setState: Dispatch<SetStateAction<FrameViewState>>
  jobRef: FrameJobView | null = null
  eventsRef: FrameJobEvent[] = []
  lastSeqRef = 0
  attemptRef: FrameAttemptView | null = null
  attemptBodyRef: Record<string, unknown> | null = null
  inFlightSubmitRef = false
  mountedRef = true
  streamTokenRef = 0
  streamRunningRef = false
  streamJobRef = ''
  streamAbortRef: AbortController | null = null
  hydratedTerminalRef = ''
  activationRef = ''

  constructor(options: FrameControllerOptions, callbacks: FrameRuntimeCallbacks) {
    this.options = options
    this.getDraft = callbacks.getDraft
    this.dispatchDraftRaw = callbacks.dispatchDraftRaw
    this.setState = callbacks.setState
  }

  patch(patch: Partial<FrameViewState>): void {
    this.setState((previous) => ({ ...previous, ...patch }))
  }

  update(updater: (previous: FrameViewState) => FrameViewState): void {
    this.setState(updater)
  }

  applyJob(next: FrameJobView, replayedValue?: boolean): void {
    this.jobRef = next
    this.setState((previous) => ({
      ...previous,
      job: next,
      history: upsertHistory(previous.history, next),
      ...(replayedValue === undefined ? {} : { replayed: replayedValue }),
    }))
  }

  setAttempt(next: FrameAttemptView | null): void {
    this.attemptRef = next
    this.patch({ attempt: next })
  }

  clearAttempt(): void {
    this.attemptRef = null
    this.attemptBodyRef = null
    this.patch({ attempt: null })
  }

  dispatchDraft = (action: FrameDraftAction): void => {
    this.dispatchDraftRaw(action)
    this.patch({ actionError: null })
  }

  stopStream(): void {
    this.streamTokenRef += 1
    this.streamRunningRef = false
    this.streamJobRef = ''
    this.streamAbortRef?.abort()
    this.streamAbortRef = null
  }

  resetEvents(nextEvents: FrameJobEvent[], nextAfter: number): void {
    this.eventsRef = nextEvents
    this.lastSeqRef = nextAfter
    this.patch({ events: nextEvents })
  }

  mount(): void {
    this.mountedRef = true
  }

  unmount(): void {
    this.mountedRef = false
    this.stopStream()
  }
}
