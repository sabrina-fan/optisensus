import { asRecord } from './identity-client.ts'
import {
  fetchJmGeneration,
  generationConflict,
  generationRejected,
  jmGenerationErrorInfo,
} from './jm-generation-client.ts'
import type { JmGenerationMode, JmGenerationSubmitResult } from './jm-generation-types.ts'
import { narrationPresetAccess } from './narration-access.ts'
import { narrationProjectPath } from './narration-client.ts'
import type { JmTask } from './narration-types.ts'

export type GenerationTarget = {
  workspaceId: string
  projectId: string
  taskId: string
  task: Pick<JmTask, 'version' | 'round_key'> | null
  generationVersion: number
  keys: GenerationKeys
}

export type GenerationKeys = {
  storage?: Storage
  get(key: string): string | null | undefined
  set(key: string, value: string): void
  delete(key: string): void
}

type Mode = JmGenerationMode | 'remake'
type Pending = { key: string; version: number; signature: string; conflict?: boolean }
type RetryScope = ReturnType<typeof retryScope>
type Request = { mode: Mode; segmentIndex: number; version: number; signature: string }
type PendingState = { stored: string | null | undefined; prior: Pending | null; legacy: string[] }
type ConflictState = {
  keys: GenerationKeys
  access: RetryScope['access']
  slot: string
  stored: string
  key: string
  version: number
}

export function generationKeys(storage: Storage): GenerationKeys {
  return {
    storage,
    get: (key) => storage.getItem(key),
    set: (key, value) => storage.setItem(key, value),
    delete: (key) => storage.removeItem(key),
  }
}

function retryScope(target: GenerationTarget, mode: Mode, segmentIndex: number, price = '') {
  const { workspaceId, projectId, taskId, task } = target
  let access
  try {
    access = narrationPresetAccess(narrationProjectPath(workspaceId, projectId))
  } catch (error) {
    // 非浏览器调用方可显式提供独立的内存存储。
    if (typeof window !== 'undefined') throw error
  }
  const slot = JSON.stringify([
    'jm-generation',
    access?.actorFingerprint,
    workspaceId,
    projectId,
    taskId,
    task?.round_key,
    mode,
    segmentIndex,
    price,
  ])
  return { slot, access }
}

function newKey(): string {
  const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`
  return `web-gen:${id}`
}

// 旧版 studio 键缺少账号、项目、轮次和报价，只能查单，不能用于发单。
function legacySlots(storage: Storage | undefined, taskId: string, index: number) {
  const slots: string[] = []
  const prefix = `studio-${taskId}-`
  for (let i = 0; storage && i < storage.length; i++) {
    const slot = storage.key(i)
    if (
      slot?.startsWith(prefix) &&
      /^\d+-\d+$/u.test(slot.slice(prefix.length)) &&
      slot.endsWith(`-${index}`)
    )
      slots.push(slot)
  }
  return slots
}

function readPending(stored: string | null | undefined): Pending | null {
  if (stored == null) return null
  const record = asRecord(JSON.parse(stored))
  if (
    typeof record?.key !== 'string' ||
    !/^web-gen:[a-zA-Z0-9-]+$/u.test(record.key) ||
    typeof record.version !== 'number' ||
    !Number.isSafeInteger(record.version) ||
    typeof record.signature !== 'string'
  )
    throw new Error('本地提交记录异常，请先核对生成记录')
  return {
    key: record.key,
    version: record.version,
    signature: record.signature,
    conflict: record.conflict === true,
  }
}

function hasActiveOrder(generation: Awaited<ReturnType<typeof fetchJmGeneration>>, status: string) {
  return (
    generation.activeAttemptId !== null || ['submitting', 'pending', 'running', 'uncertain'].includes(status)
  )
}

async function reconcileConflict(
  target: GenerationTarget,
  state: ConflictState,
  initialError?: unknown,
): Promise<never> {
  const { workspaceId, projectId, taskId } = target
  const { keys, access, slot, stored, key, version } = state
  const generation = await fetchJmGeneration(workspaceId, projectId, taskId)
  await access?.check()
  if (generation.taskId !== taskId || generation.taskVersion < version || keys.get(slot) !== stored)
    throw generationConflict('生成状态已变化，请刷新后核对')
  const order = generation.attempts.find((attempt) => attempt.idempotencyKey === key)
  if (!order) {
    keys.delete(slot)
    throw initialError ?? generationConflict('未查到原单，请核对片段后重新确认提交')
  }
  if (initialError || generation.taskVersion !== version || hasActiveOrder(generation, order.status))
    throw generationConflict(`已查到第${order.segmentIndex}段原单，未再次提交，请刷新核对`)
  keys.delete(slot)
  throw generationConflict(`第${order.segmentIndex}段原单已结束，本次未提交。再次确认将新建订单`)
}

function matchedAttempt(
  generation: Awaited<ReturnType<typeof fetchJmGeneration>>,
  prior: Pending | null,
  legacy: string[],
  keys: GenerationKeys,
) {
  return generation.attempts.find(
    (item) =>
      item.idempotencyKey === prior?.key || legacy.some((old) => keys.get(old) === item.idempotencyKey),
  )
}

function serverMode(mode: Mode): JmGenerationMode {
  return mode === 'remake' ? 'replace' : mode
}

function replayResult(
  generation: Awaited<ReturnType<typeof fetchJmGeneration>>,
  attempt: JmGenerationSubmitResult['attempt'],
  request: Request,
  prior: Pending | null,
) {
  if (attempt.mode !== serverMode(request.mode) || attempt.segmentIndex !== request.segmentIndex)
    throw new Error('生成记录与提交不一致，请核对生成记录')
  const latest = generation.attempts.findLast((item) => item.segmentIndex === request.segmentIndex)
  if (prior?.signature !== request.signature || latest !== attempt)
    throw new Error('已查到此前提交，请核对生成记录后重新确认')
  return { generation, attempt, replayed: true }
}

async function resolveKnownOrder(
  target: GenerationTarget,
  lookup: { scope: RetryScope; state: PendingState; request: Request },
) {
  const { scope, state, request } = lookup
  const { stored, prior, legacy } = state
  const generation = await fetchJmGeneration(target.workspaceId, target.projectId, target.taskId)
  await scope.access?.check()
  if (generation.taskId !== target.taskId || target.keys.get(scope.slot) !== stored)
    throw new Error('生成状态已变化，请刷新后核对')
  const attempt = matchedAttempt(generation, prior, legacy, target.keys)
  if (!attempt) {
    if (generation.taskVersion !== request.version) throw new Error('任务已变更，请刷新后再提交')
    return null
  }
  if (prior) target.keys.delete(scope.slot)
  for (const old of legacy) if (target.keys.get(old) === attempt.idempotencyKey) target.keys.delete(old)
  return replayResult(generation, attempt, request, prior)
}

function conflictAfterSend(
  target: GenerationTarget,
  scope: RetryScope,
  stored: string,
  pending: Pending,
  error: unknown,
): Promise<never> | null {
  const slot = scope.slot
  if (target.keys.get(slot) !== stored) return null
  const { status, code } = jmGenerationErrorInfo(error)
  if (status !== 409 || code !== 'JM_GENERATION_CONFLICT') return null
  const conflict = JSON.stringify({ ...pending, conflict: true })
  target.keys.set(slot, conflict)
  return reconcileConflict(
    target,
    {
      keys: target.keys,
      access: scope.access,
      slot,
      stored: conflict,
      key: pending.key,
      version: pending.version,
    },
    error,
  )
}

async function submitTracked(
  target: GenerationTarget,
  scope: RetryScope,
  state: { slot: string; pending: Pending; record: string },
  request: Request,
  send: (idempotencyKey: string) => Promise<JmGenerationSubmitResult>,
): Promise<JmGenerationSubmitResult> {
  const { slot, pending, record } = state
  let release = false
  try {
    const result = await send(pending.key)
    if (
      result.generation.taskId !== target.taskId ||
      result.attempt.idempotencyKey !== pending.key ||
      result.attempt.segmentIndex !== request.segmentIndex ||
      result.attempt.mode !== serverMode(request.mode)
    )
      throw new Error('生成回执与提交不一致，请核对生成记录')
    release = true
    return result
  } catch (error) {
    const conflict = conflictAfterSend(target, scope, record, pending, error)
    if (conflict) return conflict
    release = generationRejected(error)
    throw error
  } finally {
    if (release && target.keys.get(slot) === record) target.keys.delete(slot)
  }
}

function pendingState(target: GenerationTarget, scope: RetryScope, request: Request): PendingState {
  const stored = target.keys.get(scope.slot)
  const prior = readPending(stored)
  const legacy =
    !prior && request.mode === 'generate'
      ? legacySlots(target.keys.storage, target.taskId, request.segmentIndex)
      : []
  return { stored, prior, legacy }
}

function shouldResolve(request: Request, state: PendingState): boolean {
  return (state.prior !== null && state.prior.version !== request.version) || state.legacy.length > 0
}

function conflictPending(state: PendingState): Pending | null {
  if (state.stored && state.prior?.conflict) return state.prior
  return null
}

function assertSegment(segmentIndex: number): void {
  if (!Number.isSafeInteger(segmentIndex) || segmentIndex < 1) throw new RangeError('段号须从 1 开始')
}

function requestScope(target: GenerationTarget, request: Request): RetryScope {
  const price = request.mode === 'remake' ? '' : request.signature
  return retryScope(target, request.mode, request.segmentIndex, price)
}

function requestKey(prior: Pending | null, request: Request): string {
  return prior?.version === request.version && prior.signature === request.signature ? prior.key : newKey()
}

export async function trackedRequest(
  target: GenerationTarget,
  request: Request,
  send: (idempotencyKey: string) => Promise<JmGenerationSubmitResult>,
): Promise<JmGenerationSubmitResult> {
  assertSegment(request.segmentIndex)
  const { keys } = target
  const scope = requestScope(target, request)
  const { slot } = scope
  const state = pendingState(target, scope, request)
  const { stored, prior } = state
  const pendingConflict = conflictPending(state)
  if (pendingConflict)
    return reconcileConflict(target, {
      keys,
      access: scope.access,
      slot,
      stored: stored!,
      key: pendingConflict.key,
      version: request.version,
    })
  if (shouldResolve(request, state)) {
    const replay = await resolveKnownOrder(target, { scope, state, request })
    if (replay) return replay
  }
  const key = requestKey(prior, request)
  const pending = { key, version: request.version, signature: request.signature }
  const record = JSON.stringify(pending)
  keys.set(slot, record)
  return submitTracked(target, scope, { slot, pending, record }, request, send)
}

export function cancelRemakeKey(target: GenerationTarget, segmentIndex: number) {
  target.keys.delete(retryScope(target, 'remake', segmentIndex).slot)
}
