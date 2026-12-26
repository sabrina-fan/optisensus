import { ScriptVideoError } from './errors.ts'
import type { ScriptVideoStore, TaskPatch } from './store.ts'
import type { ScriptVideoOwnerScope, ScriptVideoTaskRecord } from './types.ts'

type Task = ScriptVideoTaskRecord

// status 描述产物执行，停止请求和未产出原因独立持久化在 result_json。
export function taskState(task: Task) {
  if (task.status !== 'pending') return task.status
  return task.result.disposition ?? task.status
}

function read(store: ScriptVideoStore, task: Task) {
  return store.findTask(task.scope, task.copyId, task.version, task.kind, task.itemKey)
}

async function markStop(store: ScriptVideoStore, task: Task) {
  if (task.result.stopRequested) return true
  if (taskState(task) !== 'pending') return false
  const patch: TaskPatch = {
    status: 'pending',
    result: { ...task.result, stopRequested: true, disposition: 'stop_requested' },
  }
  return Boolean(await store.updateTask(task.scope, task.id, patch, task))
}

export async function requestStop(
  store: ScriptVideoStore,
  owner: ScriptVideoOwnerScope,
  copyId: string,
  version: number,
  batchKey: string,
) {
  const tasks = await store.listTasks(owner, copyId, version)
  const boards = tasks.filter((task) => task.kind === 'storyboard' && task.result.batchKey === batchKey)
  boards.sort(
    (a, b) =>
      Number(Boolean(b.result.dispatching)) - Number(Boolean(a.result.dispatching)) ||
      Number(a.itemKey) - Number(b.itemKey),
  )
  for (const task of boards) {
    if (await markStop(store, task)) return
    if (taskState(task) !== 'pending') continue
    const latest = await read(store, task)
    if (latest?.result.batchKey === batchKey && (await markStop(store, latest))) return
  }
  throw new ScriptVideoError('SCRIPT_VIDEO_STOP_UNAVAILABLE', '当前没有可停止的分镜')
}

export function withheld(task: Task): TaskPatch {
  if (task.errorCode === 'SCRIPT_VIDEO_RECEIPT_UNKNOWN') return { status: 'failed' }
  return {
    status: 'pending',
    result: { ...task.result, disposition: 'stopped' },
    errorCode: null,
    errorMessage: null,
  }
}

export async function startBoard(store: ScriptVideoStore, task: Task) {
  const started = await store.updateTask(
    task.scope,
    task.id,
    { status: 'pending', result: { ...task.result, dispatching: true } },
    task,
  )
  if (started) return started
  const current = await read(store, task)
  if (current?.attempt === task.attempt && taskState(current) === 'stop_requested') {
    await store.updateTask(task.scope, task.id, withheld(current), current)
  }
  return null
}

export async function finishBoard(store: ScriptVideoStore, task: Task, patch: TaskPatch) {
  const saved = await store.updateTask(task.scope, task.id, patch, task)
  if (saved) return saved
  // 等待回执期间可能收到停止请求。始终保留最终回执及原调用编号。
  const current = await read(store, task)
  if (!current || current.attempt !== task.attempt || taskState(current) !== 'stop_requested') return null
  const result = {
    ...patch.result,
    ...(current.result.batchKey ? { batchKey: current.result.batchKey } : {}),
    stopRequested: true,
  }
  return store.updateTask(task.scope, task.id, { ...patch, result }, current)
}

export async function stopRequested(store: ScriptVideoStore, task: Task) {
  const current = await read(store, task)
  return current?.attempt === task.attempt && taskState(current) === 'stop_requested'
}

export function endsBatch(task: Task | null) {
  return (
    !task ||
    task.result.stopRequested ||
    taskState(task) === 'cancelled' ||
    task.errorCode === 'SCRIPT_VIDEO_RECEIPT_UNKNOWN'
  )
}

export function confirmedCancellation(id: string | undefined): TaskPatch {
  return {
    status: 'pending',
    result: { disposition: 'cancelled' },
    invocationId: id ?? null,
    errorCode: null,
    errorMessage: null,
  }
}
