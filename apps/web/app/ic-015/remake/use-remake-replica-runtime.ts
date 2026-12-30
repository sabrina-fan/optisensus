'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  RemakeDownloadGrant,
  RemakePlanDetail,
  RemakePlanEngine,
  RemakePlanShot,
  RemakePlanSummary,
} from '../../../lib/remake-plan-types.ts'
import type { RemakeFailure } from '../../../lib/remake-types.ts'
import { createRequestKeyVault, isWriteDenied } from './remake-request-control.ts'
import {
  mergeDraftShots,
  sameScope,
  sameShot,
  type ReplicaProps,
  type ReplicaRuntime,
  type ReplicaScope,
  type SelectedEngine,
} from './remake-replica-runtime.ts'
import { IDLE_STATUS, type StatusLine } from './remake-workspace-model.ts'
import { useRemakeAudio } from './RemakeAudio.tsx'

function useReplicaIdentity(props: ReplicaProps) {
  const referenceId = props.reference?.id ?? null
  const propsRef = useRef(props)
  propsRef.current = props
  const scopeRef = useRef<ReplicaScope>({
    workspaceId: props.workspaceId,
    projectId: props.projectId,
    referenceId,
  })
  scopeRef.current = { workspaceId: props.workspaceId, projectId: props.projectId, referenceId }
  const mountedRef = useRef(true)
  const [vault] = useState(createRequestKeyVault)
  const readSeqRef = useRef(0)
  const mutationEpochRef = useRef(0)
  const deniedRef = useRef(false)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      readSeqRef.current += 1
      mutationEpochRef.current += 1
      vault.clear()
    }
  }, [vault])
  useEffect(() => {
    return () => {
      propsRef.current.onDraftChange?.(false)
    }
  }, [])
  const isScopeCurrent = useCallback(
    (scope: ReplicaScope) => mountedRef.current && sameScope(scopeRef.current, scope),
    [],
  )
  const isCurrent = useCallback(
    (scope: ReplicaScope) => mountedRef.current && isScopeCurrent(scope),
    [isScopeCurrent],
  )
  const canWriteNow = useCallback(
    (scope: ReplicaScope) => isCurrent(scope) && propsRef.current.canWrite && !deniedRef.current,
    [isCurrent],
  )
  const denyWrite = useCallback(() => {
    deniedRef.current = true
    propsRef.current.onWriteDenied?.()
  }, [])
  return {
    propsRef,
    scopeRef,
    mountedRef,
    readSeqRef,
    mutationEpochRef,
    vault,
    isCurrent,
    canWriteNow,
    denyWrite,
  }
}

function useReplicaBusy() {
  const busyRef = useRef<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const beginBusy = useCallback((kind: string) => {
    if (busyRef.current !== null) return false
    busyRef.current = kind
    setBusy(kind)
    return true
  }, [])
  const endBusy = useCallback((kind: string) => {
    if (busyRef.current !== kind) return
    busyRef.current = null
    setBusy(null)
  }, [])
  return { busyRef, busy, beginBusy, endBusy }
}

function useReplicaData(props: ReplicaProps) {
  const [engines, setEngines] = useState<RemakePlanEngine[]>([])
  const [selectedEngine, setSelectedEngine] = useState<SelectedEngine>('self')
  const [plans, setPlans] = useState<RemakePlanSummary[]>([])
  const [detail, setDetail] = useState<RemakePlanDetail | null>(null)
  const [draftShots, setDraftShots] = useState<RemakePlanShot[]>([])
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const [grant, setGrant] = useState<RemakeDownloadGrant | null>(null)
  const selectedRunIdRef = useRef(selectedRunId)
  selectedRunIdRef.current = selectedRunId
  const grantRef = useRef(grant)
  grantRef.current = grant
  const [status, setStatus] = useState<StatusLine>(IDLE_STATUS)
  const sound = useRemakeAudio(props.workspaceId, detail)
  const detailRef = useRef(detail)
  detailRef.current = detail
  const draftShotsRef = useRef(draftShots)
  draftShotsRef.current = draftShots
  const shotsDirtyRef = useRef(false)
  const soundRef = useRef(sound)
  soundRef.current = sound
  const serverShotsById = new Map((detail?.version.snapshot.shots ?? []).map((shot) => [shot.index, shot]))
  const shotsDirty = draftShots.some((shot) => {
    const serverShot = serverShotsById.get(shot.index)
    return !serverShot || !sameShot(shot, serverShot)
  })
  shotsDirtyRef.current = shotsDirty
  const hasDraft = sound.dirty || shotsDirty
  return {
    engines,
    selectedEngine,
    plans,
    detail,
    draftShots,
    selectedRunId,
    selectedRunIdRef,
    grant,
    grantRef,
    status,
    sound,
    shotsDirty,
    hasDraft,
    setEngines,
    setSelectedEngine,
    setPlans,
    setDetail,
    setDraftShots,
    setSelectedRunId,
    setGrant,
    setStatus,
    detailRef,
    draftShotsRef,
    shotsDirtyRef,
    soundRef,
  }
}

function useReplicaMethods(
  identity: ReturnType<typeof useReplicaIdentity>,
  data: ReturnType<typeof useReplicaData>,
) {
  const { isCurrent, denyWrite } = identity
  const { setStatus, setPlans, setDetail, setDraftShots, setSelectedRunId, setGrant, detailRef } = data
  const resetSound = data.sound.reset
  const reportFailure = useCallback(
    (error: RemakeFailure, scope: ReplicaScope) => {
      if (!isCurrent(scope)) return
      if (isWriteDenied(error)) denyWrite()
      setStatus({ state: 'error', message: error.message, code: error.code })
    },
    [denyWrite, isCurrent, setStatus],
  )
  const reset = useCallback(() => {
    setPlans([])
    setDetail(null)
    detailRef.current = null
    setDraftShots([])
    setSelectedRunId(null)
    setGrant(null)
    resetSound()
  }, [detailRef, resetSound, setDetail, setDraftShots, setGrant, setPlans, setSelectedRunId])
  const syncDetail = useCallback(
    (next: RemakePlanDetail, options?: { preserveShotIndex?: number }) => {
      const previous = detailRef.current
      setDetail(next)
      detailRef.current = next
      setPlans((current) => [next.plan, ...current.filter((item) => item.planId !== next.plan.planId)])
      setSelectedRunId((current) =>
        current && next.runs.some((run) => run.runId === current) ? current : (next.runs[0]?.runId ?? null),
      )
      setGrant(null)
      setDraftShots((current) => mergeDraftShots(previous, current, next, options?.preserveShotIndex))
      resetSound()
    },
    [detailRef, resetSound, setDetail, setDraftShots, setGrant, setPlans, setSelectedRunId],
  )
  return { reportFailure, reset, syncDetail, resetSound }
}

function useReplicaEffects(props: ReplicaProps, runtime: ReplicaRuntime) {
  const { onDraftChange, canWrite } = props
  const { hasDraft, resetSound, propsRef, detailRef, setDraftShots, setGrant } = runtime
  useEffect(() => {
    onDraftChange?.(hasDraft)
  }, [hasDraft, onDraftChange])
  useEffect(() => {
    if (!hasDraft) return
    const prevent = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', prevent)
    return () => window.removeEventListener('beforeunload', prevent)
  }, [hasDraft])
  useEffect(() => {
    if (canWrite || !detailRef.current) return
    setDraftShots(detailRef.current.version.snapshot.shots)
    setGrant(null)
    resetSound()
    propsRef.current.onDraftChange?.(false)
  }, [canWrite, detailRef, propsRef, resetSound, setDraftShots, setGrant])
}

export function useRemakeReplicaRuntime(props: ReplicaProps): ReplicaRuntime {
  const identity = useReplicaIdentity(props)
  const busy = useReplicaBusy()
  const data = useReplicaData(props)
  const methods = useReplicaMethods(identity, data)
  const runtime: ReplicaRuntime = { ...identity, ...busy, ...data, ...methods }
  useReplicaEffects(props, runtime)
  return runtime
}
