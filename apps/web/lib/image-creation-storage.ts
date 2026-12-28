import { emptyImageCreationDraft } from './image-creation-model.ts'
import { parseImageCreationStoredState } from './image-creation-stored-parse.ts'
import type {
  ImageCreationDraft,
  ImageCreationStoredState,
  ImageCreationTask,
} from './image-creation-types.ts'

// 旧版草稿没有账号归属，不能将其自动分配给下一个登录者。
function storageKey(storageScope: string, projectId: string): string {
  return `optisensus:image-creation:v2:${storageScope}:${projectId}`
}

function selectedProjectKey(storageScope: string): string {
  return `optisensus:image-creation:project:v2:${storageScope}`
}

function defaultStoredState(): ImageCreationStoredState {
  return { version: 1, draft: emptyImageCreationDraft(), tasks: [] }
}

export function loadImageCreationState(storageScope: string, projectId: string): ImageCreationStoredState {
  if (typeof window === 'undefined' || !storageScope || !projectId) return defaultStoredState()
  try {
    const raw = window.localStorage.getItem(storageKey(storageScope, projectId))
    return parseImageCreationStoredState(raw) ?? defaultStoredState()
  } catch {
    return defaultStoredState()
  }
}

export function saveImageCreationState(
  storageScope: string,
  projectId: string,
  draft: ImageCreationDraft,
  tasks: readonly ImageCreationTask[],
): void {
  if (typeof window === 'undefined' || !storageScope || !projectId) return
  try {
    const state: ImageCreationStoredState = {
      version: 1,
      draft,
      tasks: tasks.slice(0, 20).map((task) => ({ ...task })),
    }
    window.localStorage.setItem(storageKey(storageScope, projectId), JSON.stringify(state))
  } catch {
    // 本地存储不可用时仍可在当前会话继续创作
  }
}

export function loadSelectedProject(storageScope: string): string | undefined {
  if (typeof window === 'undefined' || !storageScope) return undefined
  try {
    return window.localStorage.getItem(selectedProjectKey(storageScope)) ?? undefined
  } catch {
    return undefined
  }
}

export function saveSelectedProject(storageScope: string, projectId: string): void {
  if (typeof window === 'undefined' || !storageScope || !projectId) return
  try {
    window.localStorage.setItem(selectedProjectKey(storageScope), projectId)
  } catch {
    // 忽略存储失败
  }
}

// 分单必须在发送前落盘。刷新只展示待核对的这一笔，不自动续跑剩余张数。
export function reserveImagePart(
  storageScope: string,
  projectId: string,
  task: ImageCreationTask,
  previousKey?: string,
) {
  const key = storageKey(storageScope, projectId)
  const state = parseImageCreationStoredState(window.localStorage.getItem(key))
  if (!state) throw new Error('无法保存恢复键，请刷新并检查本地存储')
  const previous = state.tasks.find((t) => t.id === task.id)
  if (
    previous?.idempotencyKey !== previousKey ||
    (previous && !['failed', 'uncertain'].includes(previous.status))
  )
    throw new Error('任务已变化，请刷新核对原单')
  const tasks = retainImageTasks([task, ...state.tasks.filter((t) => t.id !== task.id)])
  if (tasks.length > 20) throw new Error('待核对任务过多，请先查询原单')
  try {
    const serialized = JSON.stringify({ ...state, tasks })
    window.localStorage.setItem(key, serialized)
    if (window.localStorage.getItem(key) !== serialized) throw new Error()
  } catch {
    throw new Error('无法保存恢复键，请检查本地存储')
  }
}

export function retainImageTasks(tasks: ImageCreationTask[]) {
  if (tasks.length <= 20) return tasks
  const last = tasks.findLastIndex(
    (task, index) =>
      index > 0 && (task.status === 'succeeded' || (task.status === 'failed' && !task.snapshot.split)),
  )
  if (last > 0) return tasks.filter((_, index) => index !== last)
  return tasks
}
