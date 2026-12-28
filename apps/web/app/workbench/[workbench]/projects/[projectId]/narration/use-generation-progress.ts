import { useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  fetchJmGeneration,
  refreshJmGeneration,
  jmGenerationErrorInfo,
} from '../../../../../../lib/jm-generation-client.ts'
import type { JmGenerationView } from '../../../../../../lib/jm-generation-types.ts'
import type { GenerationActionDeps } from './narration-generation-actions.ts'
import { refreshNotice } from './narration-generation-notice.ts'

const interval = 3000
function watch(wake: () => void) {
  document.addEventListener('visibilitychange', wake)
  window.addEventListener('pageshow', wake)
  window.addEventListener('online', wake)
  window.addEventListener('offline', wake)
  return () => {
    document.removeEventListener('visibilitychange', wake)
    window.removeEventListener('pageshow', wake)
    window.removeEventListener('online', wake)
    window.removeEventListener('offline', wake)
  }
}

async function lookup(deps: GenerationActionDeps, attemptId: string, version: number) {
  const { workspaceId, projectId, canWrite } = deps.options
  if (canWrite) {
    try {
      const reply = await refreshJmGeneration(workspaceId, projectId, deps.taskId, {
        attemptId,
        expectedVersion: version,
      })
      if (reply.attempt.attemptId !== attemptId) throw new Error('原单不匹配')
      return reply.generation
    } catch (error) {
      if (jmGenerationErrorInfo(error).code !== 'JM_TASK_CONFLICT') throw error
    }
  }
  return fetchJmGeneration(workspaceId, projectId, deps.taskId)
}

function matchingAttempts(deps: GenerationActionDeps, data: JmGenerationView, id: string) {
  const previous = deps.dataState.data
  if (!previous || previous.taskId !== deps.taskId || data.taskId !== deps.taskId)
    throw new Error('任务不匹配')
  const attempt = data.attempts.find((a) => a.attemptId === id)
  const before = previous.attempts.find((a) => a.attemptId === id)
  if (
    !attempt ||
    !before ||
    attempt.segmentIndex !== before.segmentIndex ||
    data.taskVersion < previous.taskVersion
  )
    throw new Error('生成记录不匹配')
  return { attempt, before }
}
function accept(deps: GenerationActionDeps, data: JmGenerationView, id: string, manual: boolean) {
  const { attempt, before } = matchingAttempts(deps, data, id)
  deps.dataState.setData(data)
  if (manual || before.status !== attempt.status) deps.setNotice(refreshNotice(attempt))
  if (manual || data.activeAttemptId !== id) void deps.options.onChanged(true)
}

type ProgressLoop = {
  id: string | undefined
  version: number
  live: () => GenerationActionDeps
  setChecking: (active: boolean) => void
  manual: { current: (id?: string) => void }
  running: { current: boolean }
  denied: { current: boolean }
  canWrite: boolean
}
function startLoop({ id, version, live, setChecking, manual, running, denied, canWrite }: ProgressLoop) {
  let timer: number | undefined
  let failures = 0
  let disposed = false

  function available() {
    return !disposed && !denied.current && !document.hidden && navigator.onLine
  }
  function schedule() {
    window.clearTimeout(timer)
    if (id && available())
      timer = window.setTimeout(() => void check(id, false), interval * 2 ** Math.min(failures, 4))
  }
  async function check(attempt: string, clicked: boolean) {
    if (!available()) return
    if (running.current) {
      schedule()
      return
    }
    running.current = true
    window.clearTimeout(timer)
    setChecking(true)
    try {
      const data = await lookup(live(), attempt, version)
      if (!disposed) accept(live(), data, attempt, clicked)
      failures = 0
    } catch (cause) {
      if (disposed) return
      failures++
      const { status, message } = jmGenerationErrorInfo(cause)
      denied.current = [401, 403, 404].includes(status)
      live().setNotice({
        tone: 'error',
        text: denied.current ? message : '暂时无法更新生成进度，保留原单，请稍后查单。',
      })
    } finally {
      running.current = false
      if (!disposed) {
        setChecking(false)
        schedule()
      }
    }
  }
  manual.current = (attempt) => {
    if (canWrite && attempt) void check(attempt, true)
  }
  const unsubscribe = watch(() => {
    window.clearTimeout(timer)
    if (id) void check(id, false)
  })
  schedule()
  return () => {
    disposed = true
    unsubscribe()
    window.clearTimeout(timer)
    manual.current = () => {}
    setChecking(false)
  }
}
export function useGenerationProgress(deps: GenerationActionDeps, loading: boolean) {
  const { taskId, options, dataState } = deps
  const { workspaceId, projectId, canWrite, busy } = options
  const view = dataState.data
  const active = view?.attempts.find((a) => a.attemptId === view.activeAttemptId)
  const version = view?.taskVersion
  const id = active?.status === 'uncertain' ? undefined : active?.attemptId
  const [checking, setChecking] = useState(false)
  const manual = useRef<(id?: string) => void>(() => {})
  const running = useRef(false)
  const denied = useRef(false)
  useEffect(() => {
    denied.current = false
  }, [workspaceId, projectId, taskId, canWrite])
  const live = useEffectEvent(() => deps)
  const taskVersion = options.currentTask?.version
  useEffect(() => {
    if (
      loading ||
      busy ||
      deps.action ||
      !taskId ||
      !version ||
      !taskVersion ||
      version < taskVersion ||
      view?.taskId !== taskId
    )
      return
    return startLoop({ id, version, live, setChecking, manual, running, denied, canWrite })
  }, [
    workspaceId,
    projectId,
    taskId,
    taskVersion,
    version,
    view?.taskId,
    canWrite,
    id,
    loading,
    busy,
    deps.action,
  ])
  return { checking, refresh: (attempt?: string) => manual.current(attempt) }
}
