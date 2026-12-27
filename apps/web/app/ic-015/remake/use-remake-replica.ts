'use client'

import { useRemakeAudio, type SoundPatch } from './RemakeAudio.tsx'
import { useCallback, useEffect, useState } from 'react'
import {
  getRemakePlan,
  patchRemakePlan,
  listRemakeEngines,
  listRemakePlans,
  requestRemakeGrant,
} from '../../../lib/remake-plan-client.ts'
import type {
  RemakeDownloadGrant,
  RemakePlanRun,
  RemakePlanDetail,
  RemakePlanEngine,
  RemakePlanShot,
  RemakePlanSummary,
} from '../../../lib/remake-plan-types.ts'
import type { RemakeReference } from '../../../lib/remake-types.ts'
import { IDLE_STATUS, type StatusLine } from './remake-workspace-model.ts'
import {
  submitAnalysisAction,
  submitCreatePlan,
  submitReplaceShotFile,
  submitReviewShot,
  submitRunAction,
  submitSaveShot,
  submitTriggerRun,
  type ReplicaCreateForm,
} from './remake-replica-actions.ts'

export type ReplicaProps = {
  workspaceId: string
  projectId: string
  canWrite: boolean
  reference: RemakeReference | null
}

function useReplicaState(props: ReplicaProps) {
  const [engines, setEngines] = useState<RemakePlanEngine[]>([])
  const [selectedEngine, setSelectedEngine] = useState<'self' | 'internal-popost'>('self')
  const [plans, setPlans] = useState<RemakePlanSummary[]>([])
  const [detail, setDetail] = useState<RemakePlanDetail | null>(null)
  const [draftShots, setDraftShots] = useState<RemakePlanShot[]>([])
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const [grant, setGrant] = useState<RemakeDownloadGrant | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [status, setStatus] = useState<StatusLine>(IDLE_STATUS)

  const sound = useRemakeAudio(props.workspaceId, detail)
  const resetSound = sound.reset
  const syncDetail = useCallback(
    (next: RemakePlanDetail) => {
      resetSound()
      setDetail(next)
      setDraftShots(next.version.snapshot.shots)
      setPlans((prev) => [next.plan, ...prev.filter((item) => item.planId !== next.plan.planId)])
      if (next.runs.length > 0) setSelectedRunId((curr) => curr ?? next.runs[0]!.runId)
    },
    [resetSound],
  )

  const reset = useCallback(() => {
    setPlans([])
    setDetail(null)
    setDraftShots([])
    setSelectedRunId(null)
    setGrant(null)
  }, [])

  return {
    ...props,
    sound,
    engines,
    setEngines,
    selectedEngine,
    setSelectedEngine,
    plans,
    setPlans,
    detail,
    setDetail,
    draftShots,
    setDraftShots,
    selectedRunId,
    setSelectedRunId,
    grant,
    setGrant,
    busy,
    setBusy,
    status,
    setStatus,
    syncDetail,
    reset,
  }
}

type ReplicaCtx = ReturnType<typeof useReplicaState>

function failOf(ctx: ReplicaCtx, error: { message: string; code: string }) {
  ctx.setStatus({ state: 'error', message: error.message, code: error.code })
}

function useReplicaLoader(ctx: ReplicaCtx) {
  const {
    workspaceId,
    projectId,
    reference,
    reset,
    setEngines,
    setPlans,
    setDetail,
    setDraftShots,
    setSelectedRunId,
    setGrant,
    setStatus,
    syncDetail,
  } = ctx
  const loadAll = useCallback(async () => {
    if (!workspaceId || !projectId || !reference) return reset()
    const [engRes, listRes] = await Promise.all([
      listRemakeEngines(workspaceId, projectId),
      listRemakePlans(workspaceId, projectId, reference.id),
    ])
    if (engRes.ok) setEngines(engRes.value)
    if (!listRes.ok)
      return setStatus({ state: 'error', message: listRes.error.message, code: listRes.error.code })
    setPlans(listRes.value)
    if (listRes.value.length === 0) {
      setDetail(null)
      setDraftShots([])
      setSelectedRunId(null)
      setGrant(null)
      return
    }
    const fetched = await getRemakePlan(workspaceId, projectId, listRes.value[0]!.planId)
    if (fetched.ok) syncDetail(fetched.value)
  }, [
    workspaceId,
    projectId,
    reference,
    reset,
    setEngines,
    setPlans,
    setDetail,
    setDraftShots,
    setSelectedRunId,
    setGrant,
    setStatus,
    syncDetail,
  ])

  useEffect(() => {
    void loadAll()
  }, [loadAll])
  return loadAll
}

function usePlanHandlers(ctx: ReplicaCtx) {
  const createPlan = useCallback(
    async (input: ReplicaCreateForm) => {
      if (!ctx.reference) return
      ctx.setBusy('create')
      ctx.setStatus({ state: 'loading', message: '正在分析参考片分镜、运镜与人声区间…' })
      const res = await submitCreatePlan(ctx.workspaceId, ctx.projectId, ctx.reference, input)
      ctx.setBusy(null)
      if (!res.ok) return failOf(ctx, res.error)
      ctx.syncDetail(res.value)
      ctx.setStatus({
        state: 'success',
        message: `已生成复刻分镜（${res.value.version.snapshot.shots.length} 镜，v${res.value.version.version}）`,
      })
    },
    [ctx],
  )
  const selectPlan = useCallback(
    async (planId: string) => {
      ctx.setBusy('load')
      const res = await getRemakePlan(ctx.workspaceId, ctx.projectId, planId)
      ctx.setBusy(null)
      if (!res.ok) return failOf(ctx, res.error)
      ctx.setGrant(null)
      ctx.syncDetail(res.value)
    },
    [ctx],
  )
  const runAnalysisAction = useCallback(
    async (action: 'reconcile' | 'cancel') => {
      if (!ctx.detail) return
      ctx.setBusy(`analysis-${action}`)
      const res = await submitAnalysisAction(ctx.workspaceId, ctx.projectId, ctx.detail.plan.planId, action)
      ctx.setBusy(null)
      if (!res.ok) return failOf(ctx, res.error)
      ctx.syncDetail(res.value)
      ctx.setStatus({
        state: 'success',
        message: action === 'reconcile' ? '已刷新分析状态' : '已取消分析任务',
      })
    },
    [ctx],
  )
  return { createPlan, selectPlan, runAnalysisAction }
}

function useShotEditHandlers(ctx: ReplicaCtx) {
  const updateShotDraft = useCallback(
    (index: number, patch: Partial<RemakePlanShot>) => {
      ctx.setDraftShots((prev) => prev.map((shot) => (shot.index === index ? { ...shot, ...patch } : shot)))
    },
    [ctx],
  )
  const saveShotChanges = useCallback(
    async (index: number) => {
      const shot = ctx.draftShots.find((item) => item.index === index)
      if (!ctx.detail || !shot) return
      ctx.setBusy(`save-${index}`)
      ctx.setStatus({ state: 'loading', message: `正在保存第 ${index + 1} 镜修改并生成新版本…` })
      const res = await submitSaveShot(ctx.workspaceId, ctx.projectId, ctx.detail, shot)
      ctx.setBusy(null)
      if (!res.ok) return failOf(ctx, res.error)
      ctx.syncDetail(res.value)
      ctx.setStatus({
        state: 'success',
        message: `已保存为 v${res.value.version.version}，未替换镜头继续引用原版本`,
      })
    },
    [ctx],
  )
  return { updateShotDraft, saveShotChanges }
}

function useShotHandlers(ctx: ReplicaCtx) {
  const edits = useShotEditHandlers(ctx)
  const replaceShotFile = useCallback(
    async (index: number, file: File) => {
      if (!ctx.detail) return
      ctx.setBusy(`upload-${index}`)
      ctx.setStatus({ state: 'loading', message: `正在上传第 ${index + 1} 镜替换素材…` })
      const res = await submitReplaceShotFile(ctx.workspaceId, ctx.projectId, ctx.detail, index, file)
      ctx.setBusy(null)
      if (!res.ok) return failOf(ctx, res.error)
      ctx.syncDetail(res.value)
      ctx.setStatus({
        state: 'success',
        message: `第 ${index + 1} 镜已替换并保存为 v${res.value.version.version}，其他镜头保持原版本`,
      })
    },
    [ctx],
  )
  const reviewShot = useCallback(
    async (index: number, nextStatus: 'pending' | 'approved' | 'flagged', note: string) => {
      if (!ctx.detail) return
      ctx.setBusy(`review-${index}`)
      const res = await submitReviewShot({
        workspaceId: ctx.workspaceId,
        projectId: ctx.projectId,
        detail: ctx.detail,
        index,
        nextStatus,
        note,
      })
      ctx.setBusy(null)
      if (!res.ok) return failOf(ctx, res.error)
      ctx.syncDetail(res.value)
      ctx.setStatus({
        state: 'success',
        message: `第 ${index + 1} 镜复核已记录（v${res.value.version.version}）`,
      })
    },
    [ctx],
  )
  return { ...edits, replaceShotFile, reviewShot }
}

function runStatus(run: RemakePlanRun, kind: 'preview' | 'export'): StatusLine {
  return {
    state: run.status === 'succeeded' ? 'success' : 'error',
    message:
      run.status === 'succeeded'
        ? `${kind === 'preview' ? '预览' : '复刻导出'}完成（v${run.version}）`
        : (run.errorMessage ?? '渲染未完成'),
    ...(run.errorCode ? { code: run.errorCode } : {}),
  }
}

function confirmRecovery(detail: RemakePlanDetail, runId: string, sound: ReplicaCtx['sound']) {
  const old = detail.runs.find((run) => run.runId === runId)
  return old?.version === detail.version.version
    ? sound.confirmRun()
    : window.confirm('恢复历史版本可能产生检测、分离和旁白费用，确认继续？')
}

function useRunHandlers(ctx: ReplicaCtx) {
  const triggerRun = useCallback(
    async (kind: 'preview' | 'export') => {
      if (!ctx.detail) return
      if (!ctx.sound.confirmRun()) return
      ctx.setBusy(kind)
      ctx.setStatus({
        state: 'loading',
        message: kind === 'preview' ? '正在生成预览图…' : '正在渲染并打包复刻成片…',
      })
      const res = await submitTriggerRun(ctx.workspaceId, ctx.projectId, ctx.detail, kind, ctx.selectedEngine)
      if (!res.ok) {
        ctx.setBusy(null)
        return failOf(ctx, res.error)
      }
      ctx.setSelectedRunId(res.value.runId)
      ctx.setGrant(null)
      const refreshed = await getRemakePlan(ctx.workspaceId, ctx.projectId, ctx.detail.plan.planId)
      ctx.setBusy(null)
      if (refreshed.ok) ctx.syncDetail(refreshed.value)
      ctx.setStatus(runStatus(res.value, kind))
    },
    [ctx],
  )
  const runAction = useCallback(
    async (runId: string, action: 'cancel' | 'recover' | 'grant') => {
      if (!ctx.detail) return
      if (action === 'recover' && !confirmRecovery(ctx.detail, runId, ctx.sound)) return
      ctx.setBusy(`${action}-${runId}`)
      if (action === 'grant') {
        const res = await requestRemakeGrant(ctx.workspaceId, ctx.projectId, ctx.detail.plan.planId, runId)
        ctx.setBusy(null)
        if (!res.ok) return failOf(ctx, res.error)
        ctx.setGrant(res.value)
        ctx.setSelectedRunId(runId)
        return ctx.setStatus({ state: 'success', message: '已签发短时下载授权' })
      }
      const res = await submitRunAction(ctx.workspaceId, ctx.projectId, ctx.detail.plan.planId, runId, action)
      const refreshed = await getRemakePlan(ctx.workspaceId, ctx.projectId, ctx.detail.plan.planId)
      ctx.setBusy(null)
      if (!res.ok) return failOf(ctx, res.error)
      if (refreshed.ok) ctx.syncDetail(refreshed.value)
      ctx.setStatus({
        state: res.value.status === 'failed' ? 'error' : 'success',
        message: action === 'cancel' ? '已取消复刻运行' : `已完成中断恢复（attempt ${res.value.attempt}）`,
      })
    },
    [ctx],
  )
  return { triggerRun, runAction }
}

export function useRemakeReplica(props: ReplicaProps) {
  const ctx = useReplicaState(props)
  const loadAll = useReplicaLoader(ctx)
  return {
    scope: { workspaceId: props.workspaceId, projectId: props.projectId },
    sound: ctx.sound,
    setUploading: (busy: boolean) => ctx.setBusy(busy ? 'upload-audio' : null),
    async saveAudio(input: SoundPatch) {
      if (!ctx.detail || !props.canWrite || ctx.busy) return
      ctx.setBusy('audio')
      const res = await patchRemakePlan(props.workspaceId, props.projectId, ctx.detail.plan.planId, {
        ...input,
        expectedVersion: ctx.detail.version.version,
      })
      ctx.setBusy(null)
      if (!res.ok) return failOf(ctx, res.error)
      ctx.syncDetail(res.value)
      ctx.setGrant(null)
      ctx.setStatus({
        state: 'success',
        message: '声音设置已保存为 v' + res.value.version.version + '，可预览或导出。',
      })
    },
    engines: ctx.engines,
    selectedEngine: ctx.selectedEngine,
    setSelectedEngine: ctx.setSelectedEngine,
    plans: ctx.plans,
    detail: ctx.detail,
    draftShots: ctx.draftShots,
    selectedRunId: ctx.selectedRunId,
    setSelectedRunId: ctx.setSelectedRunId,
    grant: ctx.grant,
    busy: ctx.busy,
    status: ctx.status,
    loadAll,
    ...usePlanHandlers(ctx),
    ...useShotHandlers(ctx),
    ...useRunHandlers(ctx),
  }
}
