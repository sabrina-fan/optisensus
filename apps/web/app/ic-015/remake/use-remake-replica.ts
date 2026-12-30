'use client'

import { useCallback, useEffect, useRef } from 'react'
import type { RemakePlanShot } from '../../../lib/remake-plan-types.ts'
import type { ReplicaCreateForm } from './remake-replica-actions.ts'
import {
  createReplicaPlan,
  loadReplicaWorkspace,
  runReplicaAnalysis,
  selectReplicaPlan,
} from './remake-replica-plan-operations.ts'
import {
  downloadReplicaGrant,
  runReplicaAction,
  saveReplicaAudio,
  setReplicaUploading,
  triggerReplicaRun,
} from './remake-replica-run-operations.ts'
import {
  saveReplicaShot,
  replaceReplicaShot,
  reviewReplicaShot,
  updateReplicaShotDraft,
} from './remake-replica-shot-operations.ts'
import type { ReplicaProps, ReplicaRuntime } from './remake-replica-runtime.ts'
import type { SoundPatch } from './RemakeAudio.tsx'
import { useRemakeReplicaRuntime } from './use-remake-replica-runtime.ts'

export type { ReplicaProps } from './remake-replica-runtime.ts'

function buildReplicaView(runtime: ReplicaRuntime, loadAll: () => Promise<void>) {
  return {
    scope: {
      workspaceId: runtime.scopeRef.current.workspaceId,
      projectId: runtime.scopeRef.current.projectId,
    },
    sound: runtime.sound,
    setUploading: (uploading: boolean) => setReplicaUploading(runtime, uploading),
    saveAudio: (input: SoundPatch) => saveReplicaAudio(runtime, input),
    engines: runtime.engines,
    selectedEngine: runtime.selectedEngine,
    setSelectedEngine: runtime.setSelectedEngine,
    plans: runtime.plans,
    detail: runtime.detail,
    draftShots: runtime.draftShots,
    shotsDirty: runtime.shotsDirty,
    selectedRunId: runtime.selectedRunId,
    setSelectedRunId: runtime.setSelectedRunId,
    grant: runtime.grant,
    busy: runtime.busy,
    status: runtime.status,
    loadAll,
    createPlan: (input: ReplicaCreateForm) => createReplicaPlan(runtime, input),
    selectPlan: (planId: string) => selectReplicaPlan(runtime, planId),
    runAnalysisAction: (action: 'reconcile' | 'cancel') => runReplicaAnalysis(runtime, action),
    updateShotDraft: (index: number, patch: Partial<RemakePlanShot>) =>
      updateReplicaShotDraft(runtime, index, patch),
    saveShotChanges: (index: number) => saveReplicaShot(runtime, index),
    replaceShotFile: (index: number, file: File) => replaceReplicaShot(runtime, index, file),
    reviewShot: (index: number, status: 'pending' | 'approved' | 'flagged', note: string) =>
      reviewReplicaShot(runtime, index, status, note),
    triggerRun: (kind: 'preview' | 'export') => triggerReplicaRun(runtime, kind),
    downloadGrant: () => downloadReplicaGrant(runtime),
    runAction: (runId: string, action: 'cancel' | 'recover' | 'grant') =>
      runReplicaAction(runtime, runId, action),
  }
}

export function useRemakeReplica(props: ReplicaProps) {
  const runtime = useRemakeReplicaRuntime(props)
  const runtimeRef = useRef(runtime)
  runtimeRef.current = runtime
  const loadAll = useCallback(() => loadReplicaWorkspace(runtimeRef.current), [])
  const { workspaceId, projectId } = props
  const referenceId = props.reference?.id ?? null
  useEffect(() => {
    void loadAll()
  }, [loadAll, projectId, referenceId, workspaceId])
  return buildReplicaView(runtime, loadAll)
}
