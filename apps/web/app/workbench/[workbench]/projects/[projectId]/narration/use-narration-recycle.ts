'use client'

import { useEffect, useState } from 'react'
import { errorMessageOf } from '../../../../../../lib/narration-client.ts'
import {
  deleteNarrationTask,
  purgeNarrationTask,
  restoreNarrationTask,
} from '../../../../../../lib/narration-recycle-client.ts'
import type {
  JmPurgeResult,
  JmTaskSummary,
  JmTaskTrashEntry,
  NarrationNotice,
} from '../../../../../../lib/narration-types.ts'
import { runAuthoringTask, type AuthoringScope } from './authoring-scope.ts'
import { useAuthoringScope } from './use-authoring-scope.ts'

export type RecyclePending =
  | { kind: 'delete'; task: JmTaskSummary }
  | { kind: 'restore'; entry: JmTaskTrashEntry }
  | { kind: 'purge'; entry: JmTaskTrashEntry }

export type NarrationRecycleOptions = {
  workspaceId: string
  projectId: string
  canWrite: boolean
  busy: boolean
  setNotice: (notice: NarrationNotice | null) => void
  reloadTasks: () => Promise<void>
  reloadTrash: () => Promise<void>
  clearDeletedTask: (taskId: string) => void
}

export type NarrationRecycleState = {
  trashOpen: boolean
  pending: RecyclePending | null
  recycleBusy: boolean
  toggleTrash: () => void
  requestDelete: (task: JmTaskSummary) => void
  requestRestore: (entry: JmTaskTrashEntry) => void
  requestPurge: (entry: JmTaskTrashEntry) => void
  cancelConfirm: () => void
  confirmRecycle: () => void
}

type RecycleContext = NarrationRecycleOptions & {
  scope: AuthoringScope
  pending: RecyclePending | null
  recycleBusy: boolean
  setPending: (pending: RecyclePending | null) => void
  setRecycleBusy: (busy: boolean) => void
}

function purgeMessage(name: string, result: JmPurgeResult): string {
  if (result.alreadyPurged) return `任务「${name}」已彻底清理，未重复执行清理`
  const cleanup = result.cleanup
  if (!cleanup) return `已永久清理任务「${name}」（释放引用 ${result.releasedHolds} 处）`
  return (
    `已永久清理任务「${name}」（释放引用 ${result.releasedHolds} 处，` +
    `清理版本 ${cleanup.deletedVersions} 个，清理对象 ${cleanup.deletedObjects} 个）`
  )
}

async function runDelete(context: RecycleContext, task: JmTaskSummary): Promise<NarrationNotice> {
  const entry = await deleteNarrationTask(context.workspaceId, context.projectId, task.id, task.version)
  context.clearDeletedTask(task.id)
  await Promise.all([context.reloadTasks(), context.reloadTrash()]).catch(() => undefined)
  return { tone: 'ok', text: `任务「${task.name}」已移入回收站（v${entry.version}）` }
}

async function runRestore(context: RecycleContext, entry: JmTaskTrashEntry): Promise<NarrationNotice> {
  const task = await restoreNarrationTask(context.workspaceId, context.projectId, entry.id, entry.version)
  await Promise.all([context.reloadTasks(), context.reloadTrash()]).catch(() => undefined)
  return { tone: 'ok', text: `已恢复口播任务「${task.name}」（v${task.version}）` }
}

async function runPurge(context: RecycleContext, entry: JmTaskTrashEntry): Promise<NarrationNotice> {
  const result = await purgeNarrationTask(context.workspaceId, context.projectId, entry.id, entry.version)
  await Promise.all([context.reloadTasks(), context.reloadTrash()]).catch(() => undefined)
  return { tone: 'ok', text: purgeMessage(entry.name, result) }
}

async function executePending(context: RecycleContext): Promise<void> {
  const pending = context.pending
  if (!pending || !context.canWrite || context.busy || context.recycleBusy || context.scope.busy) return
  await runAuthoringTask({
    scope: context.scope,
    key: `recycle-${pending.kind}`,
    exclusive: true,
    start: () => {
      context.setNotice(null)
      context.setRecycleBusy(true)
    },
    work: () => {
      if (pending.kind === 'delete') return runDelete(context, pending.task)
      if (pending.kind === 'restore') return runRestore(context, pending.entry)
      return runPurge(context, pending.entry)
    },
    success: (notice) => {
      context.setPending(null)
      context.setNotice(notice)
    },
    failure: (error) => context.setNotice({ tone: 'error', text: errorMessageOf(error) }),
    finish: () => context.setRecycleBusy(false),
  })
}

function guardRequest(
  context: RecycleContext,
  next: RecyclePending,
  setPending: (pending: RecyclePending | null) => void,
): void {
  if (!context.canWrite || context.busy || context.recycleBusy || context.scope.busy) return
  context.setNotice(null)
  setPending(next)
}

export function useNarrationRecycle(options: NarrationRecycleOptions): NarrationRecycleState {
  const [trashOpen, setTrashOpen] = useState(false)
  const [pending, setPending] = useState<RecyclePending | null>(null)
  const [recycleBusy, setRecycleBusy] = useState(false)
  const scope = useAuthoringScope({ workspaceId: options.workspaceId, projectId: options.projectId })
  useEffect(() => {
    setPending(null)
    setRecycleBusy(false)
  }, [options.workspaceId, options.projectId])
  const context: RecycleContext = {
    ...options,
    scope,
    pending,
    recycleBusy,
    setPending,
    setRecycleBusy,
  }
  return {
    trashOpen,
    pending,
    recycleBusy,
    toggleTrash: () => {
      if (pending?.kind === 'purge' && !recycleBusy && !scope.busy) setPending(null)
      setTrashOpen((open) => !open)
    },
    requestDelete: (task) => guardRequest(context, { kind: 'delete', task }, setPending),
    requestRestore: (entry) => guardRequest(context, { kind: 'restore', entry }, setPending),
    requestPurge: (entry) => guardRequest(context, { kind: 'purge', entry }, setPending),
    cancelConfirm: () => {
      if (recycleBusy || scope.busy) return
      setPending(null)
    },
    confirmRecycle: () => void executePending(context),
  }
}
