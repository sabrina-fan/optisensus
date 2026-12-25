import { emptyImageCreationDraft } from './image-creation-model.ts'
import { parseImageCreationStoredState } from './image-creation-stored-parse.ts'
import type {
  ImageCreationDraft,
  ImageCreationStoredState,
  ImageCreationTask,
} from './image-creation-types.ts'

function storageKey(workspaceId: string, projectId: string): string {
  return `optisensus:image-creation:v1:${workspaceId}:${projectId}`
}

function selectedProjectKey(workspaceId: string): string {
  return `optisensus:image-creation:project:v1:${workspaceId}`
}

export function defaultStoredState(): ImageCreationStoredState {
  return { version: 1, draft: emptyImageCreationDraft(), tasks: [] }
}

export function loadImageCreationState(workspaceId: string, projectId: string): ImageCreationStoredState {
  if (typeof window === 'undefined' || !workspaceId || !projectId) return defaultStoredState()
  try {
    const raw = window.localStorage.getItem(storageKey(workspaceId, projectId))
    return parseImageCreationStoredState(raw) ?? defaultStoredState()
  } catch {
    return defaultStoredState()
  }
}

export function saveImageCreationState(
  workspaceId: string,
  projectId: string,
  draft: ImageCreationDraft,
  tasks: readonly ImageCreationTask[],
): void {
  if (typeof window === 'undefined' || !workspaceId || !projectId) return
  try {
    const state: ImageCreationStoredState = {
      version: 1,
      draft,
      tasks: tasks.slice(0, 20).map((task) => ({ ...task })),
    }
    window.localStorage.setItem(storageKey(workspaceId, projectId), JSON.stringify(state))
  } catch {
    // 本地存储不可用时仍可在当前会话继续创作
  }
}

export function loadSelectedProject(workspaceId: string): string | undefined {
  if (typeof window === 'undefined' || !workspaceId) return undefined
  try {
    return window.localStorage.getItem(selectedProjectKey(workspaceId)) ?? undefined
  } catch {
    return undefined
  }
}

export function saveSelectedProject(workspaceId: string, projectId: string): void {
  if (typeof window === 'undefined' || !workspaceId || !projectId) return
  try {
    window.localStorage.setItem(selectedProjectKey(workspaceId), projectId)
  } catch {
    // 忽略存储失败
  }
}
