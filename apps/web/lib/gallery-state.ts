'use client'

import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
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

function useGalleryAction() {
  const [busyKey, setBusyKey] = useState<string>()
  const [notice, setNotice] = useState<GalleryNotice>()
  return { busyKey, setBusyKey, notice, setNotice }
}

type GalleryAction = ReturnType<typeof useGalleryAction>
type TemplateStore = GalleryAction & { setTemplates: Dispatch<SetStateAction<GalleryTemplateView[]>> }
type ProjectStore = GalleryAction & {
  setClips: Dispatch<SetStateAction<GalleryClipView[]>>
  setTasks: Dispatch<SetStateAction<GalleryTaskSummaryView[]>>
  setSelectedTask: Dispatch<SetStateAction<GalleryTaskView | undefined>>
}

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

function useTemplateCreate(store: TemplateStore, base: string) {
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

function useTemplateUpdate(store: TemplateStore, base: string) {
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

function useTemplateRetire(store: TemplateStore, base: string) {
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

function useClipAction(store: ProjectStore, projectBase: string) {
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

function useTaskCreate(store: ProjectStore, projectBase: string) {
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

function useTaskOpen(store: ProjectStore, projectBase: string) {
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

export function useGalleryCatalog(base: string) {
  const { busyKey, notice, setNotice, setBusyKey } = useGalleryAction()
  const [entries, setEntries] = useState<GalleryEntryView[]>([])
  const [templates, setTemplates] = useState<GalleryTemplateView[]>([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    void Promise.all([listGalleryEntries(base), listGalleryTemplates(base, true)]).then(([catalog, list]) => {
      if (!active) return
      setLoading(false)
      if (catalog.ok) setEntries(catalog.data)
      if (list.ok) setTemplates(list.data)
      const failure = [catalog, list].find((result) => !result.ok)
      if (failure) setNotice({ tone: 'error', text: failure.message })
    })
    return () => {
      active = false
    }
  }, [base, setNotice])
  const store = { busyKey, notice, setNotice, setBusyKey, setTemplates }
  return {
    entries,
    templates,
    loading,
    busyKey,
    notice,
    acceptTemplate: (t: GalleryTemplateView) => setTemplates((current) => upsertTemplate(current, t)),
    createTemplate: useTemplateCreate(store, base),
    updateTemplate: useTemplateUpdate(store, base),
    retireTemplate: useTemplateRetire(store, base),
  }
}

export function useGalleryProject(projectBase: string) {
  const { busyKey, notice, setNotice, setBusyKey } = useGalleryAction()
  const [clips, setClips] = useState<GalleryClipView[]>([])
  const [tasks, setTasks] = useState<GalleryTaskSummaryView[]>([])
  const [selectedTask, setSelectedTask] = useState<GalleryTaskView>()
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    void Promise.all([listHistoryClips(projectBase), listGalleryTasks(projectBase)]).then(
      ([history, list]) => {
        if (!active) return
        setLoading(false)
        if (history.ok) setClips(history.data)
        if (list.ok) setTasks(list.data)
        const failure = [history, list].find((result) => !result.ok)
        if (failure) setNotice({ tone: 'error', text: failure.message })
      },
    )
    return () => {
      active = false
    }
  }, [projectBase, setNotice])
  const store = { busyKey, notice, setNotice, setBusyKey, setClips, setTasks, setSelectedTask }
  return {
    clips,
    tasks,
    selectedTask,
    loading,
    busyKey,
    notice,
    changeClip: useClipAction(store, projectBase),
    createTask: useTaskCreate(store, projectBase),
    openTask: useTaskOpen(store, projectBase),
  }
}
