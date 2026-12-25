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
import { applyTourSettingsField, tourStyleOptions } from '../../../../../../lib/narration-tour-form.ts'
import type { TourCatalog, TourSettingsField } from '../../../../../../lib/narration-tour-types.ts'
import type { JmDurationSource, JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'
import { useNarrationBudget, type NarrationBudgetState } from './use-narration-budget.ts'
import { useNarrationPrompts, type NarrationPromptsState } from './use-narration-prompts.ts'
import { useNarrationSegmentation, type NarrationSegmentationState } from './use-narration-segmentation.ts'
import { useReferenceState, type ReferenceEditorState } from './use-reference-state.ts'
import { useTourState, type TourEditorState } from './use-tour-state.ts'

export type NarrationEditorOptions = {
  workspaceId: string
  projectId: string
  models: readonly ModelCapability[]
  canWrite: boolean
  setNotice: (notice: NarrationNotice | null) => void
  reloadTasks: () => Promise<void>
  reloadModels?: () => Promise<unknown>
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

export type NarrationEditorState = NarrationSegmentationState &
  NarrationPromptsState &
  NarrationBudgetState & {
    tour: TourEditorState
    references: ReferenceEditorState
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
    syncTaskAfterSegment: () => void
    syncTaskAfterGeneration: () => Promise<void>
    clearDeletedTask: (taskId: string) => void
    syncTaskAfterReference: () => void
    syncTaskAfterCopy: (task: JmTask) => void
    setField: (field: keyof NarrationForm, value: string) => void
    setTourField: (field: TourSettingsField, value: string | boolean) => void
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
    context.setNotice({
      tone: 'ok',
      text: `已打开${task.kind === 'tour' ? '场景带看' : '口播'}任务（v${task.version}）`,
    })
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
  const tourFields = context.form.kind === 'tour' ? { tour_settings: context.form.tourSettings } : {}
  try {
    const task = context.currentTask
      ? await updateNarrationTask(context.workspaceId, context.projectId, context.currentTask.id, {
          ...payload.value,
          ...tourFields,
          expectedVersion: context.currentTask.version,
        })
      : await createNarrationTask(context.workspaceId, context.projectId, {
          ...payload.value,
          ...tourFields,
          kind: context.form.kind,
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

async function syncTaskAfterSegmentAction(context: EditorContext): Promise<void> {
  const taskId = context.currentTask?.id
  if (!taskId) return
  try {
    const task = await fetchNarrationTask(context.workspaceId, context.projectId, taskId)
    context.setCurrentTask(task)
    await context.reloadTasks().catch(() => undefined)
    context.setNotice({ tone: 'ok', text: `片段复核状态已更新（v${task.version}）` })
  } catch (error) {
    context.setNotice({ tone: 'error', text: errorMessageOf(error) })
  }
}

async function syncTaskAfterGenerationAction(context: EditorContext): Promise<void> {
  const taskId = context.currentTask?.id
  if (!taskId) return
  await fetchNarrationTask(context.workspaceId, context.projectId, taskId)
    .then(async (task) => {
      context.setCurrentTask(task)
      await context.reloadTasks().catch(() => undefined)
    })
    .catch(() => undefined)
}

async function syncTaskAfterReferenceAction(context: EditorContext): Promise<void> {
  const taskId = context.currentTask?.id
  if (!taskId) return
  try {
    const task = await fetchNarrationTask(context.workspaceId, context.projectId, taskId)
    context.setCurrentTask(task)
    await context.reloadTasks().catch(() => undefined)
  } catch (error) {
    context.setNotice({ tone: 'error', text: errorMessageOf(error) })
  }
}

async function syncTaskAfterCopyAction(
  context: EditorContext,
  task: JmTask,
  models: readonly ModelCapability[],
): Promise<void> {
  context.setCurrentTask(task)
  context.setForm(formFromTask(task, models))
  context.setFormError(null)
  await context.reloadTasks().catch(() => undefined)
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
  if (field === 'tourSettings') return
  context.setFormError(null)
  if (field === 'kind') {
    if (context.currentTask) return
    context.setForm((previous) => ({
      ...previous,
      kind: value === 'tour' ? 'tour' : 'narration',
    }))
    return
  }
  context.setForm((previous) => {
    if (field === 'durationSource') {
      const durationSource: JmDurationSource = value === 'text' || value === 'benchmark' ? value : 'auto'
      return {
        ...previous,
        durationSource,
        expectedSeconds: durationSource === 'auto' ? '' : previous.expectedSeconds,
        timingTouched: true,
      }
    }
    if (field === 'expectedSeconds') {
      return { ...previous, expectedSeconds: value, timingTouched: true }
    }
    return { ...previous, [field]: value }
  })
}

function changeTourFieldAction(
  context: EditorContext,
  catalog: TourCatalog | null,
  field: TourSettingsField,
  value: string | boolean,
): void {
  context.setFormError(null)
  context.setForm((previous) => {
    let settings = applyTourSettingsField(previous.tourSettings, field, value)
    if (field === 'theme') {
      const styles = tourStyleOptions(catalog, settings.theme)
      if (!styles.some((option) => option.value === settings.style)) {
        settings = { ...settings, style: styles[0]?.value ?? settings.style }
      }
    }
    return { ...previous, tourSettings: settings }
  })
}

function startNewAction(context: EditorContext): void {
  if (context.busy || !context.canWrite) return
  context.setCurrentTask(null)
  context.setForm(emptyNarrationForm())
  context.setFormError(null)
  context.setNotice(null)
}

function clearDeletedTaskAction(context: EditorContext, taskId: string): void {
  if (context.currentTask?.id !== taskId) return
  context.setCurrentTask(null)
  context.setForm(emptyNarrationForm())
  context.setFormError(null)
}

function changeModelAction(
  context: EditorContext,
  profileKey: string,
  models: readonly ModelCapability[],
): void {
  context.setFormError(null)
  context.setForm((previous) => selectModelInForm(previous, profileKey, models))
}

function changeParameterAction(context: EditorContext, name: string, value: string | boolean): void {
  context.setFormError(null)
  context.setForm((previous) => ({
    ...previous,
    parameterValues: { ...previous.parameterValues, [name]: value },
  }))
}

function editorHandlers(context: EditorContext, models: readonly ModelCapability[], tour: TourEditorState) {
  return {
    startNew: () => startNewAction(context),
    openTask: (taskId: string) => void openTaskAction(context, taskId),
    save: () => void saveAction(context),
    applyLibrary: () => void applyLibraryAction(context),
    generate: () => void generateAction(context),
    syncTaskAfterTranscription: () => void syncTaskAfterTranscriptionAction(context),
    syncTaskAfterSegment: () => void syncTaskAfterSegmentAction(context),
    syncTaskAfterGeneration: () => syncTaskAfterGenerationAction(context),
    clearDeletedTask: (taskId: string) => clearDeletedTaskAction(context, taskId),
    syncTaskAfterReference: () => void syncTaskAfterReferenceAction(context),
    syncTaskAfterCopy: (task: JmTask) => void syncTaskAfterCopyAction(context, task, models),
    setField: (field: keyof NarrationForm, value: string) => changeField(context, field, value),
    setTourField: (field: TourSettingsField, value: string | boolean) =>
      changeTourFieldAction(context, tour.catalog, field, value),
    setModel: (profileKey: string) => changeModelAction(context, profileKey, models),
    setParameter: (name: string, value: string | boolean) => changeParameterAction(context, name, value),
  }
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
  const segmentation = useNarrationSegmentation({ ...options, currentTask, setBusy, setForm, setCurrentTask })
  const promptsState = useNarrationPrompts({ ...options, currentTask, setCurrentTask, setBusy })
  const budgetState = useNarrationBudget({ ...options, currentTask, setBusy, setCurrentTask })
  const tour = useTourState({
    ...options,
    currentTask,
    form,
    busy,
    setForm,
    setCurrentTask,
    setBusy,
  })
  const references = useReferenceState({
    workspaceId: options.workspaceId,
    projectId: options.projectId,
    currentTask,
    canWrite: options.canWrite,
    setBusy,
    setNotice: options.setNotice,
    reloadTasks: options.reloadTasks,
    onTaskChanged: () => syncTaskAfterReferenceAction(context),
    onCopiedTask: (task) => syncTaskAfterCopyAction(context, task, options.models),
  })
  return {
    form,
    currentTask,
    busy,
    formError,
    ...segmentation,
    ...promptsState,
    ...budgetState,
    tour,
    references,
    ...editorHandlers(context, options.models, tour),
  }
}
