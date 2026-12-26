import { retainImageTasks } from '../../../lib/image-creation-storage.ts'
import type { ImageCreationTask, ImageCreationTaskStatus } from '../../../lib/image-creation-types.ts'

const TASK_LABELS: Record<ImageCreationTaskStatus, string> = {
  pending: '等待结果',
  succeeded: '已完成',
  failed: '失败',
  uncertain: '待恢复',
}

export function taskStatusLabel(status: ImageCreationTaskStatus): string {
  return TASK_LABELS[status]
}

export function formatTaskTime(iso: string): string {
  return iso.replace('T', ' ').slice(0, 19)
}

export function upsertImageTask(
  tasks: readonly ImageCreationTask[],
  task: ImageCreationTask,
): ImageCreationTask[] {
  const rest = tasks.filter((item) => item.id !== task.id)
  return retainImageTasks([task, ...rest]).slice(0, 20)
}

export function succeededMessage(task: ImageCreationTask): string {
  const actual = task.registered?.length ?? 0
  const prefix = task.replayed ? '已按原幂等键恢复，未重复派发；' : ''
  return `${prefix}生成完成：实际 ${actual} 张已核对并归档`
}

export function nextLocalId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2)}`
}

export function shortPrompt(prompt: string, max = 26): string {
  const compact = prompt.replace(/\s+/gu, ' ').trim()
  return compact.length > max ? `${compact.slice(0, max)}…` : compact
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
