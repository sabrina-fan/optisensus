import { useState, type Dispatch, type SetStateAction } from 'react'
import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import {
  applyNarrationLibrary,
  createNarrationTask,
  errorMessageOf,
  fetchNarrationTask,
  generateNarrationTask,
  updateNarrationTask,
} from '../../../../../../lib/narration-client.ts'
import {
  buildNarrationPayload,
  emptyNarrationForm,
  formFromTask,
  selectedModelOf,
  selectModelInForm,
  snapshotOfTask,
  type NarrationForm,
} from '../../../../../../lib/narration-form.ts'
import type { JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'

export type NarrationEditorOptions = {
  workspaceId: string
  projectId: string
  models: readonly ModelCapability[]
  canWrite: boolean
  setNotice: (notice: NarrationNotice | null) => void
  reloadTasks: () => Promise<void>
}

type EditorContext = NarrationEditorOptions & {
  form: NarrationForm
  currentTask: JmTask | null
  busy: boolean
  setForm: Dispatch<SetStateAction<NarrationForm>>
  setCurrentTask: (task: JmTask | null) => void
  setBusy: (busy: boolean) => void
  setFormError: (message: string | null) => void
}

export type NarrationEditorState = {
  form: NarrationForm
  currentTask: JmTask | null
  busy: boolean
  formError: string | null
  startNew: () => void
  openTask: (taskId: string) => void
  save: () => void
  applyLibrary: () => void
  generate: () => void
  syncTaskAfterTranscription: () => void
  setField: (field: keyof NarrationForm, value: string) => void
  setModel: (profileKey: string) => void
  setParameter: (name: string, value: string | boolean) => void
}

async function openTaskAction(context: EditorContext, taskId: string): Promise<void> {
  context.setBusy(true)
  context.setFormError(null)
  context.setNotice(null)
  try {
    const task = await fetchNarrationTask(context.workspaceId, context.projectId, taskId)
    context.setCurrentTask(task)
    context.setForm(formFromTask(task, context.models))
    context.setNotice({ tone: 'ok', text: `已打开口播任务（v${task.version}）` })
  } catch (error) {
    context.setNotice({ tone: 'error', text: errorMessageOf(error) })
  } finally {
    context.setBusy(false)
  }
}

async function saveAction(context: EditorContext): Promise<void> {
  if (!context.canWrite) return
  context.setFormError(null)
  context.setNotice(null)
  const model = selectedModelOf(context.models, context.form.modelProfileKey)
  const payload = buildNarrationPayload(context.form, model, snapshotOfTask(context.currentTask))
  if (!payload.ok) {
    context.setFormError(payload.message)
    return
  }
  context.setBusy(true)
  try {
    const task = context.currentTask
      ? await updateNarrationTask(context.workspaceId, context.projectId, context.currentTask.id, {
          ...payload.value,
          expectedVersion: context.currentTask.version,
        })
      : await createNarrationTask(context.workspaceId, context.projectId, {
          ...payload.value,
          kind: 'narration',
        })
    context.setCurrentTask(task)
    context.setForm(formFromTask(task, context.models))
    await context.reloadTasks().catch(() => undefined)
    context.setNotice({ tone: 'ok', text: `草稿已保存（v${task.version}）` })
  } catch (error) {
    context.setNotice({ tone: 'error', text: errorMessageOf(error) })
  } finally {
    context.setBusy(false)
  }
}

async function applyLibraryAction(context: EditorContext): Promise<void> {
  if (!context.canWrite) return
  if (!context.currentTask) {
    context.setFormError('请先保存草稿再套用素材库')
    return
  }
  if (context.form.libraryId.length === 0) {
    context.setFormError('请选择要套用的授权素材库')
    return
  }
  context.setFormError(null)
  context.setNotice(null)
  context.setBusy(true)
  try {
    const task = await applyNarrationLibrary(
      context.workspaceId,
      context.projectId,
      context.currentTask.id,
      context.form.libraryId,
    )
    context.setCurrentTask(task)
    context.setForm((previous) => ({ ...previous, libraryId: task.libraryId ?? '' }))
    await context.reloadTasks().catch(() => undefined)
    context.setNotice({ tone: 'ok', text: `已套用人物与音色（v${task.version}）` })
  } catch (error) {
    context.setNotice({ tone: 'error', text: errorMessageOf(error) })
  } finally {
    context.setBusy(false)
  }
}

async function syncTaskAfterTranscriptionAction(context: EditorContext): Promise<void> {
  const taskId = context.currentTask?.id
  if (!taskId) return
  try {
    const task = await fetchNarrationTask(context.workspaceId, context.projectId, taskId)
    context.setCurrentTask(task)
    context.setForm((previous) => ({ ...previous, script: task.script }))
    await context.reloadTasks().catch(() => undefined)
    context.setNotice({ tone: 'ok', text: `语音转写已完成，已回填原文（v${task.version}）` })
  } catch (error) {
    context.setNotice({ tone: 'error', text: errorMessageOf(error) })
  }
}

async function generateAction(context: EditorContext): Promise<void> {
  if (!context.canWrite) return
  if (!context.currentTask) {
    context.setNotice({ tone: 'error', text: '请先保存口播任务草稿' })
    return
  }
  context.setFormError(null)
  context.setNotice(null)
  context.setBusy(true)
  try {
    const result = await generateNarrationTask(
      context.workspaceId,
      context.projectId,
      context.currentTask.id,
      context.currentTask.version,
    )
    context.setCurrentTask(result.task)
    context.setNotice({
      tone: 'ok',
      text: `${result.message}（${result.model.displayName} v${result.model.configVersion}）`,
    })
  } catch (error) {
    context.setNotice({ tone: 'error', text: errorMessageOf(error) })
  } finally {
    context.setBusy(false)
  }
}

function changeField(context: EditorContext, field: keyof NarrationForm, value: string): void {
  context.setFormError(null)
  context.setForm((previous) => ({ ...previous, [field]: value }))
}

export function useNarrationEditor(options: NarrationEditorOptions): NarrationEditorState {
  const [form, setForm] = useState<NarrationForm>(emptyNarrationForm)
  const [currentTask, setCurrentTask] = useState<JmTask | null>(null)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const context: EditorContext = {
    ...options,
    form,
    currentTask,
    busy,
    setForm,
    setCurrentTask,
    setBusy,
    setFormError,
  }
  function startNew(): void {
    if (busy || !options.canWrite) return
    setCurrentTask(null)
    setForm(emptyNarrationForm())
    setFormError(null)
    options.setNotice(null)
  }
  return {
    form,
    currentTask,
    busy,
    formError,
    startNew,
    openTask: (taskId) => {
      void openTaskAction(context, taskId)
    },
    save: () => {
      void saveAction(context)
    },
    applyLibrary: () => {
      void applyLibraryAction(context)
    },
    generate: () => {
      void generateAction(context)
    },
    syncTaskAfterTranscription: () => {
      void syncTaskAfterTranscriptionAction(context)
    },
    setField: (field, value) => changeField(context, field, value),
    setModel: (profileKey) => {
      setFormError(null)
      setForm((previous) => selectModelInForm(previous, profileKey, options.models))
    },
    setParameter: (name, value) => {
      setFormError(null)
      setForm((previous) => ({
        ...previous,
        parameterValues: { ...previous.parameterValues, [name]: value },
      }))
    },
  }
}
