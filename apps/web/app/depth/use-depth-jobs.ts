'use client'

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { cancelDepthJob, listDepthJobs, reconcileDepthJob, submitDepthJob } from '../../lib/depth-client.ts'
import type { DepthFailure, DepthJob, DepthSubmitInput } from '../../lib/depth-types.ts'
import { IDLE_DEPTH_STATUS, statusOfJob, type DepthStatusLine } from './depth-job-model.ts'

type DepthBusyKind = 'list' | 'submit' | 'reconcile' | 'cancel' | null

export type UseDepthJobsOptions = {
  readonly workspaceId: string
  readonly workbench: string
  readonly projectId: string
  readonly canWrite: boolean
  readonly onSettled?: (job: DepthJob) => void | Promise<void>
}

type ActionContext = {
  readonly workspaceId: string
  readonly workbench: string
  readonly projectId: string
  readonly canWrite: boolean
  readonly busy: DepthBusyKind
  readonly reload: (preferFirst: boolean) => Promise<void>
  readonly setBusy: (value: DepthBusyKind) => void
  readonly setStatus: (line: DepthStatusLine) => void
  readonly saveJob: (job: DepthJob) => void
  readonly notifySettled: (job: DepthJob) => Promise<void>
}

type ListDeps = {
  readonly workspaceId: string
  readonly workbench: string
  readonly projectId: string
}

type ActionDeps = ListDeps & {
  readonly canWrite: boolean
  readonly setJobs: Dispatch<SetStateAction<DepthJob[]>>
  readonly setSelectedJobId: Dispatch<SetStateAction<string | null>>
  readonly reload: (preferFirst: boolean) => Promise<void>
  readonly onSettled?: (job: DepthJob) => void | Promise<void>
}

function failureLine(prefix: string, error: DepthFailure): DepthStatusLine {
  return {
    state: 'error',
    code: error.code,
    message: `${prefix}：${error.message}（${error.code}）`,
  }
}

function upsertJob(jobs: readonly DepthJob[], job: DepthJob): DepthJob[] {
  if (jobs.some((item) => item.id === job.id)) {
    return jobs.map((item) => (item.id === job.id ? job : item))
  }
  return [job, ...jobs]
}

function nextSelectedId(
  current: string | null,
  preferFirst: boolean,
  jobs: readonly DepthJob[],
): string | null {
  if (!preferFirst && current !== null && jobs.some((job) => job.id === current)) return current
  return jobs[0]?.id ?? null
}

function useDepthJobList(deps: ListDeps) {
  const { workspaceId, workbench, projectId } = deps
  const [jobs, setJobs] = useState<DepthJob[]>([])
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null)
  const [listLoading, setListLoading] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const reload = useCallback(
    async (preferFirst: boolean): Promise<void> => {
      setListError(null)
      if (projectId.length === 0) {
        setJobs([])
        setSelectedJobId(null)
        setListLoading(false)
        return
      }
      setListLoading(true)
      try {
        const result = await listDepthJobs(workspaceId, workbench, projectId)
        if (!result.ok) {
          setListError(result.error.message)
          return
        }
        setJobs(result.value)
        setSelectedJobId((current) => nextSelectedId(current, preferFirst, result.value))
      } finally {
        setListLoading(false)
      }
    },
    [workspaceId, workbench, projectId],
  )
  useEffect(() => {
    setSelectedJobId(null)
    void reload(false)
  }, [reload])
  const selectedJob = jobs.find((job) => job.id === selectedJobId) ?? null
  return { jobs, setJobs, selectedJob, selectedJobId, setSelectedJobId, listLoading, listError, reload }
}

function readyToWrite(ctx: ActionContext): boolean {
  return ctx.canWrite && ctx.busy === null && ctx.projectId.length > 0
}

async function runSubmit(ctx: ActionContext, input: DepthSubmitInput): Promise<void> {
  if (!readyToWrite(ctx)) return
  ctx.setBusy('submit')
  ctx.setStatus({ state: 'loading', message: '正在提交深度任务…' })
  try {
    const result = await submitDepthJob(ctx.workspaceId, ctx.workbench, ctx.projectId, input)
    if (!result.ok) {
      ctx.setStatus(failureLine('提交深度任务失败', result.error))
      await ctx.reload(true)
      return
    }
    const job = result.value.job
    ctx.saveJob(job)
    const prefix = result.value.replayed ? '任务已重放；' : ''
    ctx.setStatus(statusOfJob(job, prefix))
    await ctx.notifySettled(job)
  } finally {
    ctx.setBusy(null)
  }
}

async function runReconcile(ctx: ActionContext, jobId: string): Promise<void> {
  if (!readyToWrite(ctx)) return
  ctx.setBusy('reconcile')
  ctx.setStatus({ state: 'loading', message: '正在协调深度任务状态…' })
  try {
    const result = await reconcileDepthJob(ctx.workspaceId, ctx.workbench, ctx.projectId, jobId)
    if (!result.ok) {
      ctx.setStatus(failureLine('刷新深度任务状态失败', result.error))
      return
    }
    ctx.saveJob(result.value)
    ctx.setStatus(statusOfJob(result.value))
    await ctx.notifySettled(result.value)
  } finally {
    ctx.setBusy(null)
  }
}

async function runCancel(ctx: ActionContext, jobId: string): Promise<void> {
  if (!readyToWrite(ctx)) return
  ctx.setBusy('cancel')
  ctx.setStatus({ state: 'loading', message: '正在取消深度任务…' })
  try {
    const result = await cancelDepthJob(ctx.workspaceId, ctx.workbench, ctx.projectId, jobId)
    if (!result.ok) {
      ctx.setStatus(failureLine('取消深度任务失败', result.error))
      return
    }
    ctx.saveJob(result.value)
    ctx.setStatus(statusOfJob(result.value))
  } finally {
    ctx.setBusy(null)
  }
}

async function runRefresh(ctx: ActionContext): Promise<void> {
  if (ctx.busy !== null) return
  ctx.setBusy('list')
  try {
    await ctx.reload(false)
  } finally {
    ctx.setBusy(null)
  }
}

function useDepthJobActions(deps: ActionDeps) {
  const { setJobs, setSelectedJobId, onSettled } = deps
  const [busy, setBusy] = useState<DepthBusyKind>(null)
  const [status, setStatus] = useState<DepthStatusLine>(IDLE_DEPTH_STATUS)
  const onSettledRef = useRef(onSettled)
  useEffect(() => {
    onSettledRef.current = onSettled
  }, [onSettled])
  const notifySettled = async (job: DepthJob): Promise<void> => {
    if (job.status !== 'succeeded' || job.trigger !== 'canvas') return
    try {
      await onSettledRef.current?.(job)
    } catch {
      // 画布刷新失败由父级状态展示，深度结果已成功落库。
    }
  }
  const ctx: ActionContext = {
    ...deps,
    busy,
    setBusy,
    setStatus,
    saveJob: (job) => {
      setJobs((current) => upsertJob(current, job))
      setSelectedJobId(job.id)
    },
    notifySettled,
  }
  return {
    busy,
    status,
    submit: (input: DepthSubmitInput) => runSubmit(ctx, input),
    reconcile: (jobId: string) => runReconcile(ctx, jobId),
    cancel: (jobId: string) => runCancel(ctx, jobId),
    refresh: () => runRefresh(ctx),
  }
}

export function useDepthJobs(options: UseDepthJobsOptions) {
  const { workspaceId, workbench, projectId, canWrite, onSettled } = options
  const list = useDepthJobList({ workspaceId, workbench, projectId })
  const actions = useDepthJobActions({
    workspaceId,
    workbench,
    projectId,
    canWrite,
    setJobs: list.setJobs,
    setSelectedJobId: list.setSelectedJobId,
    reload: list.reload,
    ...(onSettled === undefined ? {} : { onSettled }),
  })
  return {
    jobs: list.jobs,
    selectedJob: list.selectedJob,
    selectedJobId: list.selectedJobId,
    setSelectedJobId: list.setSelectedJobId,
    listLoading: list.listLoading,
    listError: list.listError,
    busy: actions.busy,
    status: actions.status,
    refresh: actions.refresh,
    submit: actions.submit,
    reconcile: actions.reconcile,
    cancel: actions.cancel,
  }
}

export type DepthJobsController = ReturnType<typeof useDepthJobs>
