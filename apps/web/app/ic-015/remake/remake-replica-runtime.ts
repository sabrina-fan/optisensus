import type { Dispatch, RefObject, SetStateAction } from 'react'
import type {
  RemakeDownloadGrant,
  RemakePlanDetail,
  RemakePlanEngine,
  RemakePlanRun,
  RemakePlanShot,
  RemakePlanSummary,
} from '../../../lib/remake-plan-types.ts'
import type { RemakeFailure, RemakeReference } from '../../../lib/remake-types.ts'
import type { RequestKeyVault } from './remake-request-control.ts'
import type { useRemakeAudio } from './RemakeAudio.tsx'
import type { StatusLine } from './remake-workspace-model.ts'

export type ReplicaProps = {
  workspaceId: string
  projectId: string
  canWrite: boolean
  reference: RemakeReference | null
  onDraftChange?: ((dirty: boolean) => void) | undefined
  onWriteDenied?: (() => void) | undefined
}

export type ReplicaScope = {
  workspaceId: string
  projectId: string
  referenceId: string | null
}

export type SelectedEngine = 'self' | 'internal-popost'
type ReplicaSound = ReturnType<typeof useRemakeAudio>

export type ReplicaRuntime = {
  readonly propsRef: RefObject<ReplicaProps>
  readonly scopeRef: RefObject<ReplicaScope>
  readonly mountedRef: RefObject<boolean>
  readonly busyRef: RefObject<string | null>
  readonly readSeqRef: RefObject<number>
  readonly mutationEpochRef: RefObject<number>
  readonly vault: RequestKeyVault
  readonly detailRef: RefObject<RemakePlanDetail | null>
  readonly selectedRunIdRef?: RefObject<string | null>
  readonly grantRef?: RefObject<RemakeDownloadGrant | null>
  readonly draftShotsRef: RefObject<RemakePlanShot[]>
  readonly shotsDirtyRef: RefObject<boolean>
  readonly soundRef: RefObject<ReplicaSound>
  readonly engines: RemakePlanEngine[]
  readonly selectedEngine: SelectedEngine
  readonly plans: RemakePlanSummary[]
  readonly detail: RemakePlanDetail | null
  readonly draftShots: RemakePlanShot[]
  readonly selectedRunId: string | null
  readonly grant: RemakeDownloadGrant | null
  readonly busy: string | null
  readonly status: StatusLine
  readonly sound: ReplicaSound
  readonly shotsDirty: boolean
  readonly hasDraft: boolean
  readonly setEngines: Dispatch<SetStateAction<RemakePlanEngine[]>>
  readonly setSelectedEngine: Dispatch<SetStateAction<SelectedEngine>>
  readonly setPlans: Dispatch<SetStateAction<RemakePlanSummary[]>>
  readonly setDetail: Dispatch<SetStateAction<RemakePlanDetail | null>>
  readonly setDraftShots: Dispatch<SetStateAction<RemakePlanShot[]>>
  readonly setSelectedRunId: Dispatch<SetStateAction<string | null>>
  readonly setGrant: Dispatch<SetStateAction<RemakeDownloadGrant | null>>
  readonly setStatus: Dispatch<SetStateAction<StatusLine>>
  readonly beginBusy: (kind: string) => boolean
  readonly endBusy: (kind: string) => void
  readonly denyWrite: () => void
  readonly reportFailure: (error: RemakeFailure, scope: ReplicaScope) => void
  readonly isCurrent: (scope: ReplicaScope) => boolean
  readonly canWriteNow: (scope: ReplicaScope) => boolean
  readonly syncDetail: (next: RemakePlanDetail, options?: { preserveShotIndex?: number }) => void
  readonly reset: () => void
  readonly resetSound: () => void
}

export function sameScope(a: ReplicaScope, b: ReplicaScope): boolean {
  return a.workspaceId === b.workspaceId && a.projectId === b.projectId && a.referenceId === b.referenceId
}

export function sameShot(a: RemakePlanShot, b: RemakePlanShot): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

export function isWritableIdle(runtime: ReplicaRuntime, scope: ReplicaScope): boolean {
  return runtime.canWriteNow(scope) && runtime.busyRef.current === null
}

export function isReadReplyCurrent(
  runtime: ReplicaRuntime,
  scope: ReplicaScope,
  seq: number,
  epoch: number,
): boolean {
  return (
    runtime.isCurrent(scope) &&
    seq === runtime.readSeqRef.current &&
    epoch === runtime.mutationEpochRef.current
  )
}

export function runStatus(run: RemakePlanRun, kind: 'preview' | 'export'): StatusLine {
  return {
    state: run.status === 'succeeded' ? 'success' : 'error',
    message:
      run.status === 'succeeded'
        ? `${kind === 'preview' ? '预览' : '复刻导出'}完成（v${run.version}）`
        : (run.errorMessage ?? '渲染未完成'),
    ...(run.errorCode ? { code: run.errorCode } : {}),
  }
}

export function confirmRecovery(detail: RemakePlanDetail, runId: string, sound: ReplicaSound): boolean {
  const old = detail.runs.find((run) => run.runId === runId)
  return old?.version === detail.version.version
    ? sound.confirmRun()
    : window.confirm('恢复历史版本可能产生检测、分离和旁白费用，确认继续？')
}

export function mergeDraftShots(
  previous: RemakePlanDetail | null,
  current: RemakePlanShot[],
  next: RemakePlanDetail,
  preserveShotIndex?: number,
): RemakePlanShot[] {
  const nextShots = next.version.snapshot.shots
  if (preserveShotIndex === undefined) return nextShots
  const oldByIndex = new Map((previous?.version.snapshot.shots ?? []).map((shot) => [shot.index, shot]))
  const draftByIndex = new Map(current.map((shot) => [shot.index, shot]))
  return nextShots.map((serverShot) => {
    if (serverShot.index === preserveShotIndex) return serverShot
    const draft = draftByIndex.get(serverShot.index)
    const old = oldByIndex.get(serverShot.index)
    return draft && old && !sameShot(draft, old) ? draft : serverShot
  })
}
