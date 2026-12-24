'use client'

import { useEffect, useRef, useState } from 'react'
import {
  changeHistoryClip,
  createGalleryTask,
  createGalleryTemplate,
  listGalleryEntries,
  listGalleryTasks,
  listGalleryTemplates,
  listHistoryClips,
  readGalleryTask,
  retireGalleryTemplate,
  updateGalleryTemplate,
} from './gallery-client.ts'
import {
  taskSummaryOf,
  type GalleryClipView,
  type GalleryEntryView,
  type GalleryTaskPayload,
  type GalleryTaskSummaryView,
  type GalleryTaskView,
  type GalleryTemplateView,
} from './gallery-model.ts'

type GalleryNotice = { tone: 'success' | 'error' | 'info'; text: string }

function useGalleryStore() {
  const sequence = useRef(0)
  const [entries, setEntries] = useState<GalleryEntryView[]>([])
  const [templates, setTemplates] = useState<GalleryTemplateView[]>([])
  const [clips, setClips] = useState<GalleryClipView[]>([])
  const [tasks, setTasks] = useState<GalleryTaskSummaryView[]>([])
  const [selectedTask, setSelectedTask] = useState<GalleryTaskView | undefined>(undefined)
  const [loading, setLoading] = useState(false)
  const [busyKey, setBusyKey] = useState<string | undefined>(undefined)
  const [notice, setNotice] = useState<GalleryNotice | undefined>(undefined)
  return {
    sequence,
    entries,
    setEntries,
    templates,
    setTemplates,
    clips,
    setClips,
    tasks,
    setTasks,
    selectedTask,
    setSelectedTask,
    loading,
    setLoading,
    busyKey,
    setBusyKey,
    notice,
    setNotice,
  }
}

type GalleryStore = ReturnType<typeof useGalleryStore>

function upsertTemplate(
  templates: readonly GalleryTemplateView[],
  next: GalleryTemplateView,
): GalleryTemplateView[] {
  const found = templates.some((entry) => entry.templateId === next.templateId)
  if (!found) return [...templates, next]
  return templates.map((entry) => (entry.templateId === next.templateId ? next : entry))
}

function upsertClip(clips: readonly GalleryClipView[], next: GalleryClipView): GalleryClipView[] {
  return clips.map((entry) => (entry.clipId === next.clipId ? next : entry))
}

function upsertTask(
  tasks: readonly GalleryTaskSummaryView[],
  next: GalleryTaskSummaryView,
): GalleryTaskSummaryView[] {
  return [next, ...tasks.filter((entry) => entry.taskId !== next.taskId)]
}

function useGalleryLoad(store: GalleryStore, base: string, projectBase: string) {
  useEffect(() => {
    const token = ++store.sequence.current
    store.setSelectedTask(undefined)
    store.setNotice(undefined)
    store.setLoading(true)
    void Promise.all([
      listGalleryEntries(base),
      listGalleryTemplates(base, true),
      listHistoryClips(projectBase),
      listGalleryTasks(projectBase),
    ]).then(([entries, templates, clips, tasks]) => {
      if (store.sequence.current !== token) return
      store.setLoading(false)
      if (entries.ok) store.setEntries(entries.data)
      if (templates.ok) store.setTemplates(templates.data)
      if (clips.ok) store.setClips(clips.data)
      if (tasks.ok) store.setTasks(tasks.data)
      const firstFailure = [entries, templates, clips, tasks].find((result) => !result.ok)
      if (firstFailure && !firstFailure.ok) store.setNotice({ tone: 'error', text: firstFailure.message })
    })
  }, [base, projectBase])
}

function useTemplateCreate(store: GalleryStore, base: string) {
  return async function createTemplate(name: string, entryId: string): Promise<void> {
    if (store.busyKey !== undefined) return
    store.setBusyKey('template-create')
    store.setNotice(undefined)
    const result = await createGalleryTemplate(base, { name: name.trim(), entryId })
    store.setBusyKey(undefined)
    if (!result.ok) {
      store.setNotice({ tone: 'error', text: result.message })
      return
    }
    store.setTemplates((current) => upsertTemplate(current, result.data))
    store.setNotice({
      tone: 'success',
      text: `模板「${result.data.name}」已创建，固定版本 ${result.data.version}，封面、预览与授权已保存。`,
    })
  }
}

function useTemplateUpdate(store: GalleryStore, base: string) {
  return async function updateTemplate(
    templateId: string,
    expectedVersion: number,
    entryId: string,
  ): Promise<void> {
    if (store.busyKey !== undefined) return
    store.setBusyKey('template-update')
    store.setNotice(undefined)
    const result = await updateGalleryTemplate(base, templateId, { expectedVersion, entryId })
    store.setBusyKey(undefined)
    if (!result.ok) {
      store.setNotice({ tone: 'error', text: result.message })
      return
    }
    store.setTemplates((current) => upsertTemplate(current, result.data))
    store.setNotice({
      tone: 'success',
      text: `模板「${result.data.name}」已更新到版本 ${result.data.version}，旧任务仍固定原版本。`,
    })
  }
}

function useTemplateRetire(store: GalleryStore, base: string) {
  return async function retireTemplate(templateId: string, expectedVersion: number): Promise<void> {
    if (store.busyKey !== undefined) return
    store.setBusyKey('template-retire')
    store.setNotice(undefined)
    const result = await retireGalleryTemplate(base, templateId, expectedVersion)
    store.setBusyKey(undefined)
    if (!result.ok) {
      store.setNotice({ tone: 'error', text: result.message })
      return
    }
    store.setTemplates((current) => upsertTemplate(current, result.data))
    store.setNotice({ tone: 'success', text: '模板已停用；历史任务保留原版本，新任务不可再引用该模板。' })
  }
}

function useClipAction(store: GalleryStore, projectBase: string) {
  return async function changeClip(clipId: string, action: 'delete' | 'restore'): Promise<void> {
    if (store.busyKey !== undefined) return
    store.setBusyKey(`clip:${clipId}:${action}`)
    store.setNotice(undefined)
    const result = await changeHistoryClip(projectBase, clipId, action)
    store.setBusyKey(undefined)
    if (!result.ok) {
      store.setNotice({ tone: 'error', text: result.message })
      return
    }
    store.setClips((current) => upsertClip(current, result.data))
    store.setNotice(
      action === 'delete'
        ? {
            tone: 'info',
            text: `历史成片「${result.data.title}」已删除，新建任务不可引用；已有任务保持不变。`,
          }
        : { tone: 'success', text: `历史成片「${result.data.title}」已恢复，可重新绑定为参考。` },
    )
  }
}

function useTaskCreate(store: GalleryStore, projectBase: string) {
  return async function createTask(payload: GalleryTaskPayload): Promise<void> {
    if (store.busyKey !== undefined) return
    store.setBusyKey('task-create')
    store.setNotice(undefined)
    const result = await createGalleryTask(projectBase, payload)
    store.setBusyKey(undefined)
    if (!result.ok) {
      store.setNotice({ tone: 'error', text: result.message })
      return
    }
    store.setSelectedTask(result.data)
    store.setTasks((current) => upsertTask(current, taskSummaryOf(result.data)))
    store.setNotice({
      tone: 'success',
      text: `任务已创建并固定模板版本 ${result.data.template.version}，逐条绑定已回读。`,
    })
  }
}

function useTaskOpen(store: GalleryStore, projectBase: string) {
  return async function openTask(taskId: string): Promise<void> {
    if (store.busyKey !== undefined) return
    store.setBusyKey('task-open')
    store.setNotice(undefined)
    const result = await readGalleryTask(projectBase, taskId)
    store.setBusyKey(undefined)
    if (!result.ok) {
      store.setNotice({ tone: 'error', text: result.message })
      return
    }
    store.setSelectedTask(result.data)
  }
}

export function useGalleryState(base: string, projectBase: string) {
  const store = useGalleryStore()
  useGalleryLoad(store, base, projectBase)
  const createTemplate = useTemplateCreate(store, base)
  const updateTemplate = useTemplateUpdate(store, base)
  const retireTemplate = useTemplateRetire(store, base)
  const changeClip = useClipAction(store, projectBase)
  const createTask = useTaskCreate(store, projectBase)
  const openTask = useTaskOpen(store, projectBase)
  return {
    entries: store.entries,
    templates: store.templates,
    clips: store.clips,
    tasks: store.tasks,
    selectedTask: store.selectedTask,
    loading: store.loading,
    busyKey: store.busyKey,
    notice: store.notice,
    createTemplate,
    updateTemplate,
    retireTemplate,
    changeClip,
    createTask,
    openTask,
  }
}
