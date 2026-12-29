import type { Dispatch, SetStateAction } from 'react'
import type { FrameDraft, FrameDraftAction } from '../../../../../../lib/frame-jobs-draft.ts'
import type { FrameJobEvent, FrameJobView } from '../../../../../../lib/frame-jobs-types.ts'
import type {
  FrameAttemptView,
  FrameControllerOptions,
  FrameViewState,
} from './frame-jobs-controller-types.ts'
import { INITIAL_FRAME_VIEW } from './frame-jobs-controller-types.ts'
import { upsertHistory } from './frame-jobs-controller-utils.ts'

export type FrameRuntimeCallbacks = {
  readonly getDraft: () => FrameDraft
  readonly dispatchDraftRaw: Dispatch<FrameDraftAction>
  readonly setState: Dispatch<SetStateAction<FrameViewState>>
}

export class FrameRuntimeCore {
  options: FrameControllerOptions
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
  streamRetryAbortRef: AbortController | null = null
  hydratedTerminalRef = ''
  activationRef = ''
  scopeEpoch = 0
  jobRequestRef = 0
  historyRequestRef = 0
  reconcileRequestRef = 0
  private busyTokenRef = 0
  private busyOwnerRef: { kind: NonNullable<FrameViewState['busy']>; token: number } | null = null

  constructor(options: FrameControllerOptions, callbacks: FrameRuntimeCallbacks) {
    this.options = options
    this.getDraft = callbacks.getDraft
    this.dispatchDraftRaw = callbacks.dispatchDraftRaw
    this.setState = callbacks.setState
  }

  patch(patch: Partial<FrameViewState>): void {
    this.setState((previous) => ({ ...previous, ...patch }))
  }

  updateOptions(options: FrameControllerOptions): void {
    const scopeChanged = options.base !== this.options.base || options.projectId !== this.options.projectId
    this.options = options
    if (scopeChanged) {
      this.scopeEpoch += 1
      this.jobRequestRef += 1
      this.historyRequestRef += 1
      this.reconcileRequestRef += 1
      this.busyOwnerRef = null
      this.stopStream()
    }
  }

  isCurrent(scopeEpoch: number): boolean {
    return this.mountedRef && scopeEpoch === this.scopeEpoch
  }

  beginBusy(kind: NonNullable<FrameViewState['busy']>): number {
    const token = ++this.busyTokenRef
    this.busyOwnerRef = { kind, token }
    this.patch({ busy: kind })
    return token
  }

  beginBusyIfIdle(kind: NonNullable<FrameViewState['busy']>): number | null {
    if (this.busyOwnerRef !== null) return null
    return this.beginBusy(kind)
  }

  endBusy(kind: NonNullable<FrameViewState['busy']>, token: number): void {
    if (this.busyOwnerRef?.kind !== kind || this.busyOwnerRef.token !== token) return
    this.busyOwnerRef = null
    if (this.mountedRef) this.patch({ busy: null })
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
    this.streamRetryAbortRef?.abort()
    this.streamRetryAbortRef = null
  }

  nextJobRequest(): number {
    return ++this.jobRequestRef
  }

  nextHistoryRequest(): number {
    return ++this.historyRequestRef
  }

  nextReconcileRequest(): number {
    return ++this.reconcileRequestRef
  }

  resetForScope(): void {
    this.jobRef = null
    this.eventsRef = []
    this.lastSeqRef = 0
    this.attemptRef = null
    this.attemptBodyRef = null
    this.inFlightSubmitRef = false
    this.hydratedTerminalRef = ''
    this.activationRef = ''
    this.busyOwnerRef = null
    this.setState(INITIAL_FRAME_VIEW)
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
