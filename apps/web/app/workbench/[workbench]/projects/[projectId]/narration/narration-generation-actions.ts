import {
  jmGenerationErrorInfo,
  refreshJmGeneration,
  replaceJmGeneration,
  stopJmGeneration,
  submitJmGeneration,
} from '../../../../../../lib/jm-generation-client.ts'
import type { JmGenerationMode, JmGenerationView } from '../../../../../../lib/jm-generation-types.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import {
  attemptNotice,
  failureNotice,
  refreshNotice,
  stopNotice,
  type NarrationGenerationNotice,
} from './narration-generation-notice.ts'

export type GenerationOptions = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  canWrite: boolean
  busy: boolean
  onChanged: () => Promise<void> | void
}

export type GenerationDataState = {
  data: JmGenerationView | null
  setData: (view: JmGenerationView) => void
  reload: () => void
}

export type GenerationActionDeps = {
  options: GenerationOptions
  dataState: GenerationDataState
  taskId: string
  keys: Map<string, string>
  action: string | null
  stopReason: string
  setNotice: (notice: NarrationGenerationNotice | null) => void
  setAction: (action: string | null) => void
  setStopReason: (reason: string) => void
}

function newKey(): string {
  const id =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`
  return `web-gen:${id}`
}

function mapKey(mode: JmGenerationMode, segmentIndex: number): string {
  return `${mode}:${segmentIndex}`
}

function takeKey(keys: Map<string, string>, mode: JmGenerationMode, segmentIndex: number): string {
  const key = mapKey(mode, segmentIndex)
  const existing = keys.get(key)
  if (existing !== undefined) return existing
  const created = newKey()
  keys.set(key, created)
  return created
}

function dropKey(keys: Map<string, string>, mode: JmGenerationMode, segmentIndex: number): void {
  keys.delete(mapKey(mode, segmentIndex))
}

function expectedTaskVersion(data: JmGenerationView | null, task: JmTask | null): number {
  return Math.max(data?.taskVersion ?? 0, task?.version ?? 0, 1)
}

function blocked(deps: GenerationActionDeps): boolean {
  return !deps.options.canWrite || deps.options.busy || deps.action !== null || deps.taskId.length === 0
}

async function syncChanged(options: GenerationOptions): Promise<void> {
  await Promise.resolve(options.onChanged()).catch(() => undefined)
}

async function failAction(deps: GenerationActionDeps, error: unknown): Promise<void> {
  const info = jmGenerationErrorInfo(error)
  deps.setNotice(failureNotice(info.status, info.message))
  deps.dataState.reload()
  await syncChanged(deps.options)
}

export function runSubmit(deps: GenerationActionDeps, mode: JmGenerationMode, segmentIndex: number): void {
  if (blocked(deps)) return
  const idempotencyKey = takeKey(deps.keys, mode, segmentIndex)
  deps.setAction(`${mode}-${segmentIndex}`)
  deps.setNotice(null)
  const request = mode === 'generate' ? submitJmGeneration : replaceJmGeneration
  const input = {
    segmentIndex,
    expectedVersion: expectedTaskVersion(deps.dataState.data, deps.options.currentTask),
    idempotencyKey,
  }
  void request(deps.options.workspaceId, deps.options.projectId, deps.taskId, input)
    .then(async (result) => {
      dropKey(deps.keys, mode, segmentIndex)
      deps.dataState.setData(result.generation)
      deps.setNotice(attemptNotice(result.attempt, result.replayed, mode))
      await syncChanged(deps.options)
    })
    .catch(async (error: unknown) => {
      if (jmGenerationErrorInfo(error).status !== 0) dropKey(deps.keys, mode, segmentIndex)
      await failAction(deps, error)
    })
    .finally(() => {
      deps.setAction(null)
    })
}

export function runRefresh(deps: GenerationActionDeps, attemptId?: string): void {
  if (blocked(deps)) return
  deps.setAction(`refresh-${attemptId ?? 'latest'}`)
  deps.setNotice(null)
  const input = attemptId === undefined ? {} : { attemptId }
  void refreshJmGeneration(deps.options.workspaceId, deps.options.projectId, deps.taskId, input)
    .then(async (result) => {
      deps.dataState.setData(result.generation)
      deps.setNotice(refreshNotice(result.attempt))
      await syncChanged(deps.options)
    })
    .catch((error: unknown) => failAction(deps, error))
    .finally(() => {
      deps.setAction(null)
    })
}

export function runStop(deps: GenerationActionDeps): void {
  if (blocked(deps) || deps.dataState.data?.stopped === true) return
  deps.setAction('stop')
  deps.setNotice(null)
  const reason = deps.stopReason.trim()
  const input = reason.length > 0 ? { reason } : {}
  void stopJmGeneration(deps.options.workspaceId, deps.options.projectId, deps.taskId, input)
    .then(async (result) => {
      deps.dataState.setData(result.generation)
      deps.setStopReason('')
      deps.setNotice(stopNotice(result.generation.stopReason))
      await syncChanged(deps.options)
    })
    .catch((error: unknown) => failAction(deps, error))
    .finally(() => {
      deps.setAction(null)
    })
}
