'use client'

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { transitionLibraryJob } from '../../../../../../lib/library-client.ts'
import type { LibraryJob } from '../../../../../../lib/library-types.ts'
import {
  friendlyMessage,
  prepareTask,
  validateSelectionInput,
  newSceneDraft,
  type SceneDraft,
  type SelectionFormState,
} from './selection-model.ts'

type JobsInputs = { form: SelectionFormState; scenes: SceneDraft[] }

type ValueSetter<T> = Dispatch<SetStateAction<T>>

type SelectionJobStore = {
  jobs: LibraryJob[]
  preparing: boolean
  busyJobIds: ReadonlySet<string>
  error: string
  notice: string
  setJobs: ValueSetter<LibraryJob[]>
  setPreparing: ValueSetter<boolean>
  setBusyJobIds: ValueSetter<ReadonlySet<string>>
  setError: ValueSetter<string>
  setNotice: ValueSetter<string>
  reset: () => void
}

type SelectionJobRefs = {
  mounted: { current: boolean }
  baseRef: { current: string }
  active: { current: Map<string, number> }
  sequence: { current: number }
  feedback: { current: number }
}

type SelectionJobContext = SelectionJobRefs & {
  base: string
  inputs: JobsInputs
  state: SelectionJobStore
}

type JobRequest = { token: number; feedbackToken: number }

function useSelectionJobStore(): SelectionJobStore {
  const [jobs, setJobs] = useState<LibraryJob[]>([])
  const [preparing, setPreparing] = useState(false)
  const [busyJobIds, setBusyJobIds] = useState<ReadonlySet<string>>(() => new Set())
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const reset = useCallback(() => {
    setJobs([])
    setPreparing(false)
    setBusyJobIds(new Set())
    setError('')
    setNotice('')
  }, [])
  return {
    jobs,
    preparing,
    busyJobIds,
    error,
    notice,
    setJobs,
    setPreparing,
    setBusyJobIds,
    setError,
    setNotice,
    reset,
  }
}

function useSelectionJobRefs(base: string, reset: () => void): SelectionJobRefs {
  const mounted = useRef(true)
  const baseRef = useRef(base)
  baseRef.current = base
  const lastBase = useRef(base)
  const active = useRef(new Map<string, number>())
  const sequence = useRef(0)
  const feedback = useRef(0)

  useEffect(() => {
    mounted.current = true
    const activeRequests = active.current
    return () => {
      mounted.current = false
      activeRequests.clear()
      sequence.current += 1
    }
  }, [])

  useEffect(() => {
    if (lastBase.current === base) return
    lastBase.current = base
    active.current.clear()
    sequence.current += 1
    feedback.current += 1
    reset()
  }, [base, reset])
  return { mounted, baseRef, active, sequence, feedback }
}

function isSelectionJobAlive(context: SelectionJobContext): boolean {
  return context.mounted.current && context.baseRef.current === context.base
}

function isJobRequestCurrent(context: SelectionJobContext, key: string, token: number): boolean {
  return isSelectionJobAlive(context) && context.active.current.get(key) === token
}

function isFeedbackCurrent(context: SelectionJobContext, token: number): boolean {
  return context.feedback.current === token
}

function canPrepareSelection(context: SelectionJobContext): boolean {
  return isSelectionJobAlive(context) && context.active.current.size === 0
}

function canTransitionSelection(context: SelectionJobContext, key: string): boolean {
  return (
    isSelectionJobAlive(context) && !context.active.current.has('prepare') && !context.active.current.has(key)
  )
}

function beginJobRequest(context: SelectionJobContext, key: string): JobRequest {
  const token = (context.sequence.current += 1)
  const feedbackToken = (context.feedback.current += 1)
  context.active.current.set(key, token)
  return { token, feedbackToken }
}

function completePreparedJob(
  context: SelectionJobContext,
  job: LibraryJob | null,
  feedbackToken: number,
): void {
  if (!job) {
    if (isFeedbackCurrent(context, feedbackToken)) context.state.setNotice('没有可用素材，未创建选镜预留。')
    return
  }
  context.state.setJobs((previous) => [job, ...previous].slice(0, 12))
  if (isFeedbackCurrent(context, feedbackToken)) {
    context.state.setNotice(`已创建选镜预留 ${job.id}，提交或取消前会保持占用。`)
  }
}

function finishPreparedJob(context: SelectionJobContext, token: number): void {
  if (context.active.current.get('prepare') === token) context.active.current.delete('prepare')
  if (isSelectionJobAlive(context) && context.active.current.get('prepare') === undefined) {
    context.state.setPreparing(false)
  }
}

async function prepareSelectionJob(context: SelectionJobContext): Promise<void> {
  if (!canPrepareSelection(context)) return
  const checked = validateSelectionInput(context.inputs.form, context.inputs.scenes)
  if (!checked.ok) {
    context.state.setError(checked.error)
    return
  }
  const request = beginJobRequest(context, 'prepare')
  context.state.setPreparing(true)
  context.state.setError('')
  context.state.setNotice('')
  try {
    const job = await prepareTask(context.base, context.inputs.form, checked.value)
    if (!isJobRequestCurrent(context, 'prepare', request.token)) return
    completePreparedJob(context, job, request.feedbackToken)
  } catch (problem) {
    if (!isJobRequestCurrent(context, 'prepare', request.token)) return
    if (isFeedbackCurrent(context, request.feedbackToken)) {
      context.state.setError(friendlyMessage(problem, '自动选镜失败，请稍后重试'))
    }
  } finally {
    finishPreparedJob(context, request.token)
  }
}

function finishTransitionJob(context: SelectionJobContext, key: string, jobId: string, token: number): void {
  if (context.active.current.get(key) === token) context.active.current.delete(key)
  if (isSelectionJobAlive(context)) {
    context.state.setBusyJobIds((previous) => {
      if (!previous.has(jobId)) return previous
      const next = new Set(previous)
      next.delete(jobId)
      return next
    })
  }
}

function completeTransitionJob(
  context: SelectionJobContext,
  jobId: string,
  action: 'commit' | 'cancel',
  updated: LibraryJob,
  feedbackToken: number,
): void {
  context.state.setJobs((previous) => previous.map((job) => (job.id === jobId ? updated : job)))
  if (isFeedbackCurrent(context, feedbackToken)) {
    context.state.setNotice(action === 'commit' ? '已提交选镜方案并记录历史。' : '已取消选镜预留并释放占用。')
  }
}

async function transitionSelectionJob(
  context: SelectionJobContext,
  jobId: string,
  action: 'commit' | 'cancel',
): Promise<void> {
  const key = `job:${jobId}`
  if (!canTransitionSelection(context, key)) return
  const request = beginJobRequest(context, key)
  context.state.setBusyJobIds((previous) => new Set(previous).add(jobId))
  context.state.setError('')
  context.state.setNotice('')
  try {
    const updated = await transitionLibraryJob(context.base, jobId, action)
    if (!isJobRequestCurrent(context, key, request.token)) return
    completeTransitionJob(context, jobId, action, updated, request.feedbackToken)
  } catch (problem) {
    if (!isJobRequestCurrent(context, key, request.token)) return
    if (isFeedbackCurrent(context, request.feedbackToken)) {
      context.state.setError(friendlyMessage(problem, '选镜任务操作失败'))
    }
  } finally {
    finishTransitionJob(context, key, jobId, request.token)
  }
}

function useSelectionJobs(base: string, inputs: JobsInputs) {
  const state = useSelectionJobStore()
  const refs = useSelectionJobRefs(base, state.reset)
  const context: SelectionJobContext = { base, inputs, state, ...refs }
  return {
    jobs: state.jobs,
    preparing: state.preparing,
    busyJobIds: state.busyJobIds,
    error: state.error,
    notice: state.notice,
    runPrepare: () => prepareSelectionJob(context),
    runTransition: (jobId: string, action: 'commit' | 'cancel') =>
      transitionSelectionJob(context, jobId, action),
    clearFinished: () => {
      state.setJobs((previous) => previous.filter((job) => job.status === 'pending'))
    },
  }
}

export function useSelectionController(base: string, initialBookId: string) {
  const [form, setForm] = useState<SelectionFormState>({
    bookId: initialBookId,
    fps: '30',
    purpose: 'footage',
    batchId: '',
  })
  const [scenes, setScenes] = useState<SceneDraft[]>(() => [newSceneDraft()])
  const jobs = useSelectionJobs(base, { form, scenes })
  return { form, setForm, scenes, setScenes, ...jobs }
}
