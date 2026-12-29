'use client'

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import {
  ClientActionFailure,
  useClientActionLifecycle,
  type ClientActionController,
} from '../../lib/client-action-lifecycle.ts'
import { cancelDepthJob, listDepthJobs, reconcileDepthJob, submitDepthJob } from '../../lib/depth-client.ts'
import type { DepthFailure, DepthJob, DepthSubmitInput } from '../../lib/depth-types.ts'
import { IDLE_DEPTH_STATUS, statusOfJob, type DepthStatusLine } from './depth-job-model.ts'

type DepthBusyKind = 'list' | 'submit' | 'reconcile' | 'cancel' | null
type DepthActionActivity = Exclude<DepthBusyKind, null>

export type UseDepthJobsOptions = {
  readonly workspaceId: string
  readonly workbench: string
  readonly projectId: string
  readonly canWrite: boolean
  readonly onSettled?: (job: DepthJob) => void | Promise<void>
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

type DepthActionRequest<Value> = {
  readonly activity: DepthActionActivity
  readonly loading?: string | undefined
  readonly failurePrefix: string
  readonly work: () => Promise<{ ok: true; value: Value } | { ok: false; error: DepthFailure }>
  readonly commit?: ((value: Value) => void | Promise<void>) | undefined
  readonly afterFailure?: (() => Promise<void>) | undefined
}

type DepthActionRuntime = Omit<ActionDeps, 'onSettled'> & {
  readonly lifecycle: ClientActionController<DepthActionActivity, DepthStatusLine>
  readonly setStatus: Dispatch<SetStateAction<DepthStatusLine>>
  readonly onSettledRef: { current: ((job: DepthJob) => void | Promise<void>) | undefined }
}

const NETWORK_FAILURE: DepthFailure = {
  status: 0,
  code: 'DEPTH_NETWORK_ERROR',
  message: '网络异常，请稍后重试',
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

function saveDepthJob(runtime: DepthActionRuntime, job: DepthJob): void {
  runtime.setJobs((current) => upsertJob(current, job))
  runtime.setSelectedJobId(job.id)
}

async function notifyDepthSettled(runtime: DepthActionRuntime, job: DepthJob): Promise<void> {
  if (job.status !== 'succeeded' || job.trigger !== 'canvas') return
  try {
    await runtime.onSettledRef.current?.(job)
  } catch {
    // 画布刷新失败由父级状态展示，深度结果已成功落库。
  }
}

function runDepthAction<Value>(
  runtime: DepthActionRuntime,
  request: DepthActionRequest<Value>,
): Promise<void> {
  const loading = request.loading
  return runtime.lifecycle
    .run({
      activity: request.activity,
      onStart:
        loading === undefined ? undefined : () => runtime.setStatus({ state: 'loading', message: loading }),
      execute: async () => {
        const result = await request.work()
        if (!result.ok) {
          throw new ClientActionFailure(failureLine(request.failurePrefix, result.error))
        }
        return result.value
      },
      onSuccess: request.commit,
      failureOf: (error) => {
        const failure =
          error instanceof ClientActionFailure
            ? (error.failure as DepthStatusLine)
            : failureLine(request.failurePrefix, NETWORK_FAILURE)
        return failure
      },
      onFailure: async (failure) => {
        runtime.setStatus(failure)
        await request.afterFailure?.()
      },
    })
    .then(() => undefined)
}

function submitDepthAction(runtime: DepthActionRuntime, input: DepthSubmitInput): Promise<void> {
  if (!runtime.canWrite || runtime.projectId.length === 0) return Promise.resolve()
  return runDepthAction(runtime, {
    activity: 'submit',
    loading: '正在提交深度任务…',
    failurePrefix: '提交深度任务失败',
    work: () => submitDepthJob(runtime.workspaceId, runtime.workbench, runtime.projectId, input),
    commit: async (result) => {
      const { job } = result
      saveDepthJob(runtime, job)
      const prefix = result.replayed ? '任务已重放；' : ''
      runtime.setStatus(statusOfJob(job, prefix))
      await notifyDepthSettled(runtime, job)
    },
    afterFailure: () => runtime.reload(true),
  })
}

function reconcileDepthAction(runtime: DepthActionRuntime, jobId: string): Promise<void> {
  if (!runtime.canWrite || runtime.projectId.length === 0) return Promise.resolve()
  return runDepthAction(runtime, {
    activity: 'reconcile',
    loading: '正在协调深度任务状态…',
    failurePrefix: '刷新深度任务状态失败',
    work: () => reconcileDepthJob(runtime.workspaceId, runtime.workbench, runtime.projectId, jobId),
    commit: async (job) => {
      saveDepthJob(runtime, job)
      runtime.setStatus(statusOfJob(job))
      await notifyDepthSettled(runtime, job)
    },
  })
}

function cancelDepthAction(runtime: DepthActionRuntime, jobId: string): Promise<void> {
  if (!runtime.canWrite || runtime.projectId.length === 0) return Promise.resolve()
  return runDepthAction(runtime, {
    activity: 'cancel',
    loading: '正在取消深度任务…',
    failurePrefix: '取消深度任务失败',
    work: () => cancelDepthJob(runtime.workspaceId, runtime.workbench, runtime.projectId, jobId),
    commit: (job) => {
      saveDepthJob(runtime, job)
      runtime.setStatus(statusOfJob(job))
    },
  })
}

function refreshDepthAction(runtime: DepthActionRuntime): Promise<void> {
  return runtime.lifecycle
    .run({
      activity: 'list',
      execute: async () => {
        await runtime.reload(false)
      },
      failureOf: () => failureLine('刷新深度任务失败', NETWORK_FAILURE),
    })
    .then(() => undefined)
}

function useDepthJobList(deps: ListDeps) {
  const { workspaceId, workbench, projectId } = deps
  const [jobs, setJobs] = useState<DepthJob[]>([])
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null)
  const scopeKey = JSON.stringify([workspaceId, workbench, projectId])
  const lifecycle = useClientActionLifecycle<string, never, string>(scopeKey)
  const { cancel, restart } = lifecycle
  const reload = useCallback(
    async (preferFirst: boolean): Promise<void> => {
      if (projectId.length === 0) {
        cancel()
        setJobs([])
        setSelectedJobId(null)
        return
      }
      await restart({
        execute: () => listDepthJobs(workspaceId, workbench, projectId),
        failureOf: (error) =>
          error instanceof ClientActionFailure ? String(error.failure) : NETWORK_FAILURE.message,
        onSuccess: (result) => {
          if (!result.ok) throw new ClientActionFailure(result.error.message)
          setJobs(result.value)
          setSelectedJobId((current) => nextSelectedId(current, preferFirst, result.value))
        },
      })
    },
    [cancel, projectId, restart, workbench, workspaceId],
  )
  useEffect(() => {
    setJobs([])
    setSelectedJobId(null)
    void reload(false)
  }, [reload])
  const selectedJob = jobs.find((job) => job.id === selectedJobId) ?? null
  return {
    jobs,
    setJobs,
    selectedJob,
    selectedJobId,
    setSelectedJobId,
    listLoading: lifecycle.busy,
    listError: lifecycle.error,
    reload,
  }
}

function useDepthJobActions(deps: ActionDeps) {
  const { workspaceId, workbench, projectId, canWrite, setJobs, setSelectedJobId, reload, onSettled } = deps
  const scopeKey = JSON.stringify([workspaceId, workbench, projectId, canWrite])
  const lifecycle = useClientActionLifecycle<string, DepthActionActivity, DepthStatusLine>(scopeKey)
  const [status, setStatus] = useState<DepthStatusLine>(IDLE_DEPTH_STATUS)
  const [statusScope, setStatusScope] = useState(scopeKey)
  if (statusScope !== scopeKey) {
    setStatusScope(scopeKey)
    setStatus(IDLE_DEPTH_STATUS)
  }
  const onSettledRef = useRef(onSettled)
  useEffect(() => {
    onSettledRef.current = onSettled
  }, [onSettled])
  const runtime: DepthActionRuntime = {
    workspaceId,
    workbench,
    projectId,
    canWrite,
    setJobs,
    setSelectedJobId,
    reload,
    onSettledRef,
    lifecycle,
    setStatus,
  }
  return {
    busy: lifecycle.busy ? lifecycle.activity : null,
    status,
    submit: (input: DepthSubmitInput) => submitDepthAction(runtime, input),
    reconcile: (jobId: string) => reconcileDepthAction(runtime, jobId),
    cancel: (jobId: string) => cancelDepthAction(runtime, jobId),
    refresh: () => refreshDepthAction(runtime),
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
