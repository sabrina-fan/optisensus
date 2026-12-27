import { initialAppearance } from './jm-presets.ts'
import type { Dispatch, SetStateAction } from 'react'
import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import {
  applyNarrationLibrary,
  calibrateNarrationPace,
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
import { buildMergedUpdatePayload, segmentsChanged } from '../../../../../../lib/narration-save-merge.ts'
import { applyTourSettingsField, tourStyleOptions } from '../../../../../../lib/narration-tour-form.ts'
import type { TourCatalog, TourSettingsField } from '../../../../../../lib/narration-tour-types.ts'
import type { JmDurationSource, JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'
import type { NarrationPromptsState } from './use-narration-prompts.ts'
import type { NarrationDraftController } from './use-narration-draft.ts'
import type { NarrationSegmentationState } from './use-narration-segmentation.ts'

export type NarrationEditorOptions = {
  workspaceId: string
  projectId: string
  models: readonly ModelCapability[]
  canWrite: boolean
  setNotice: (notice: NarrationNotice | null) => void
  reloadTasks: () => Promise<void>
  reloadModels?: () => Promise<unknown>
}

export type EditorContext = NarrationEditorOptions & {
  form: NarrationForm
  currentTask: JmTask | null
  busy: boolean
  setForm: Dispatch<SetStateAction<NarrationForm>>
  setCurrentTask: Dispatch<SetStateAction<JmTask | null>>
  setBusy: (busy: boolean) => void
  setFormError: (message: string | null) => void
  segmentation: NarrationSegmentationState
  promptsState: NarrationPromptsState
  draft: NarrationDraftController
}

async function persistSavedTask(
  context: EditorContext,
  taskBefore: JmTask | null,
  hadDraft: boolean,
  request: () => Promise<JmTask>,
): Promise<void> {
  context.setBusy(true)
  try {
    const task = await request()
    context.setCurrentTask(task)
    context.setForm(formFromTask(task, context.models))
    await context.draft.afterExplicitSave(task, taskBefore !== null && hadDraft)
    await context.reloadTasks().catch(() => undefined)
    context.setNotice({ tone: 'ok', text: `草稿已保存（v${task.version}）` })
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
  const taskBefore = context.currentTask
  const hadDraft = context.draft.hasDraft()
  const tourFields = context.form.kind === 'tour' ? { tour_settings: context.form.tourSettings } : {}
  if (taskBefore) {
    const merged = buildMergedUpdatePayload({
      form: context.form,
      model,
      snapshot: snapshotOfTask(taskBefore),
      currentTask: taskBefore,
      segmentDrafts: context.segmentation.segmentDrafts,
      prompts: context.promptsState.prompts,
      shootingMode: context.promptsState.shootingMode,
      wardrobe: context.promptsState.wardrobe,
      promptDrafts: context.promptsState.promptDrafts,
    })
    if (!merged.ok) {
      context.setFormError(merged.message)
      return
    }
    await persistSavedTask(context, taskBefore, hadDraft, () =>
      updateNarrationTask(context.workspaceId, context.projectId, taskBefore.id, {
        ...merged.value,
        ...tourFields,
      }),
    )
    return
  }
  const created = buildNarrationPayload(context.form, model, snapshotOfTask(null))
  if (!created.ok) {
    context.setFormError(created.message)
    return
  }
  await persistSavedTask(context, null, false, () =>
    createNarrationTask(context.workspaceId, context.projectId, {
      ...created.value,
      ...initialAppearance(context.promptsState),
      ...tourFields,
      kind: context.form.kind,
    }),
  )
}
function pendingPaceEdits(context: EditorContext): boolean {
  const task = context.currentTask
  if (!task || task.kind !== 'narration') return false
  const { form, segmentation } = context
  const saved = formFromTask(task, context.models)
  const changed = segmentsChanged(task, segmentation.segmentDrafts)
  const fields = [
    'script',
    'speed',
    'expectedSeconds',
    'durationSource',
    'name',
    'scene',
    'budget',
    'modelProfileKey',
  ] as const
  const sameForm =
    fields.every((key) => form[key] === saved[key]) &&
    JSON.stringify(form.parameterValues) === JSON.stringify(saved.parameterValues)
  if (!changed && sameForm) return false
  context.setNotice({ tone: 'error', text: '请先保存文案和分段修改' })
  return true
}

async function applyLibraryAction(context: EditorContext, measure: boolean): Promise<void> {
  if (!context.canWrite) return
  if (!context.currentTask) {
    context.setFormError('请先保存草稿再套用素材库')
    return
  }
  if (pendingPaceEdits(context)) return
  if (context.form.libraryId.length === 0) {
    context.setFormError('请选择要套用的授权素材库')
    return
  }
  context.setFormError(null)
  context.setNotice(null)
  context.setBusy(true)
  const { workspaceId, projectId } = context
  try {
    const task = await applyNarrationLibrary(
      workspaceId,
      projectId,
      context.currentTask.id,
      context.form.libraryId,
    )
    context.setCurrentTask(task)
    context.setForm((previous) => ({ ...previous, libraryId: task.libraryId ?? '' }))
    if (measure && task.kind === 'narration') {
      const measured = await calibrateNarrationPace(workspaceId, projectId, task.id, task.version, 'measure')
      context.setCurrentTask(measured)
      context.setNotice({
        tone: 'ok',
        text: `已测量参考语速，当前语速和分段保持不变（v${measured.version}）`,
      })
      return
    }
    context.setNotice({ tone: 'ok', text: `已套用人物与音色（v${task.version}）` })
  } catch (error) {
    context.setNotice({ tone: 'error', text: errorMessageOf(error) })
  } finally {
    await context.reloadTasks().catch(() => undefined)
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
      context.setCurrentTask((current) =>
        current?.id === taskId && task.version >= current.version ? task : current,
      )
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

async function syncTaskAfterCopyAction(context: EditorContext, task: JmTask): Promise<void> {
  context.draft.reset()
  context.setCurrentTask(task)
  context.setForm(formFromTask(task, context.models))
  context.setFormError(null)
  await context.reloadTasks().catch(() => undefined)
}

async function syncTaskAfterRestartAction(context: EditorContext, task: JmTask): Promise<void> {
  context.draft.reset()
  context.setCurrentTask(task)
  context.setForm(formFromTask(task, context.models))
  context.setFormError(null)
  await context.reloadTasks().catch(() => undefined)
}

async function syncTaskAfterTemplateAction(context: EditorContext, task: JmTask): Promise<void> {
  context.setCurrentTask(task)
  context.setForm((previous) => ({ ...previous, libraryId: task.libraryId ?? previous.libraryId }))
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
    context.draft.markDirty()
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
  context.draft.markDirty()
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
  context.draft.markDirty()
}

function startNewAction(context: EditorContext): void {
  if (context.busy || !context.canWrite) return
  void context.draft.flush()
  context.draft.reset()
  context.promptsState.setWardrobe('')
  context.promptsState.setShootingMode('tripod')
  context.setCurrentTask(null)
  context.setForm(emptyNarrationForm())
  context.setFormError(null)
  context.setNotice(null)
}

function clearDeletedTaskAction(context: EditorContext, taskId: string): void {
  if (context.currentTask?.id !== taskId) return
  context.draft.reset()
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
  context.draft.markDirty()
}

function changeParameterAction(context: EditorContext, name: string, value: string | boolean): void {
  context.setFormError(null)
  context.setForm((previous) => ({
    ...previous,
    parameterValues: { ...previous.parameterValues, [name]: value },
  }))
  context.draft.markDirty()
}

export function buildEditorHandlers(context: EditorContext, tourCatalog: TourCatalog | null) {
  return {
    startNew: () => startNewAction(context),
    openTask: (taskId: string) => void context.draft.openTask(taskId),
    save: () => void saveAction(context),
    applyLibrary: (measure = false) => void applyLibraryAction(context, measure),
    plan: () => {
      if (!pendingPaceEdits(context)) context.segmentation.plan()
    },
    calibrate: () => {
      if (!pendingPaceEdits(context)) context.segmentation.calibrate()
    },
    generate: () => void generateAction(context),
    syncTaskAfterTranscription: () => syncTaskAfterTranscriptionAction(context),
    syncTaskAfterSegment: () => syncTaskAfterSegmentAction(context),
    syncTaskAfterGeneration: () => syncTaskAfterGenerationAction(context),
    clearDeletedTask: (taskId: string) => clearDeletedTaskAction(context, taskId),
    syncTaskAfterReference: () => syncTaskAfterReferenceAction(context),
    syncTaskAfterCopy: (task: JmTask) => syncTaskAfterCopyAction(context, task),
    syncTaskAfterRestart: (task: JmTask) => syncTaskAfterRestartAction(context, task),
    syncTaskAfterTemplate: (task: JmTask) => syncTaskAfterTemplateAction(context, task),
    setField: (field: keyof NarrationForm, value: string) => changeField(context, field, value),
    setTourField: (field: TourSettingsField, value: string | boolean) =>
      changeTourFieldAction(context, tourCatalog, field, value),
    setModel: (profileKey: string) => changeModelAction(context, profileKey, context.models),
    setParameter: (name: string, value: string | boolean) => changeParameterAction(context, name, value),
    setSegmentField: (index: number, field: 'text' | 'duration', value: string) => {
      context.segmentation.setSegmentField(index, field, value)
      context.draft.markDirty()
    },
    setPromptDraft: (index: number, value: string) => {
      context.promptsState.setPromptDraft(index, value)
      context.draft.markDirty()
    },
    setShootingMode: (mode: Parameters<NarrationPromptsState['setShootingMode']>[0]) => {
      context.promptsState.setShootingMode(mode)
      context.draft.markDirty()
    },
    setWardrobe: (value: string) => {
      context.promptsState.setWardrobe(value)
      context.draft.markDirty()
    },
  }
}
