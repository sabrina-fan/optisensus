import type { EditorContext } from './use-editor-core.ts'
import { runAuthoringTask } from './authoring-scope.ts'
import { saveAction } from './save-narration.ts'
import type { TourEditorState } from './use-tour-state.ts'
import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import {
  applyNarrationLibrary,
  calibrateNarrationPace,
  errorMessageOf,
  fetchNarrationTask,
  generateNarrationTask,
} from '../../../../../../lib/narration-client.ts'
import {
  emptyNarrationForm,
  formFromTask,
  samePaceForm,
  selectModelInForm,
  type NarrationForm,
} from '../../../../../../lib/narration-form.ts'
import { segmentsChanged } from '../../../../../../lib/narration-save-merge.ts'
import { applyTourSettingsField, tourStyleOptions } from '../../../../../../lib/narration-tour-form.ts'
import type { TourCatalog, TourSettingsField } from '../../../../../../lib/narration-tour-types.ts'
import type { JmDurationSource, JmTask } from '../../../../../../lib/narration-types.ts'
import type { NarrationPromptsState } from './use-narration-prompts.ts'

function pendingPaceEdits(context: EditorContext): boolean {
  const task = context.currentTask
  if (!task || task.kind !== 'narration') return false
  const { form, segmentation } = context
  const saved = formFromTask(task, context.models)
  const changed = segmentsChanged(task, segmentation.segmentDrafts)
  if (!changed && samePaceForm(form, saved)) return false
  context.setNotice({ tone: 'error', text: '请先保存文案和分段修改' })
  return true
}

function libraryApplyTarget(context: EditorContext): JmTask | null {
  if (!context.canWrite) return null
  const taskBefore = context.currentTask
  if (!taskBefore) {
    context.setFormError('请先保存草稿再套用素材库')
    return null
  }
  if (pendingPaceEdits(context)) return null
  if (context.form.libraryId.length === 0) {
    context.setFormError('请选择要套用的授权素材库')
    return null
  }
  return taskBefore
}

async function applyLibraryAction(context: EditorContext, measure: boolean): Promise<void> {
  const taskBefore = libraryApplyTarget(context)
  if (!taskBefore) return
  const lease = context.authoring.begin('editor-apply-library', true)
  if (!lease) return
  context.setFormError(null)
  context.setNotice(null)
  context.setBusy(true)
  const { workspaceId, projectId } = context
  try {
    const task = await applyNarrationLibrary(
      workspaceId,
      projectId,
      taskBefore.id,
      context.form.libraryId,
      taskBefore.version,
    )
    if (!context.authoring.isActive(lease)) return
    context.setCurrentTask(task)
    context.setForm((previous) => ({ ...previous, libraryId: task.libraryId ?? '' }))
    if (measure && task.kind === 'narration') {
      const measured = await calibrateNarrationPace(workspaceId, projectId, task.id, task.version, 'measure')
      if (!context.authoring.isActive(lease)) return
      context.setCurrentTask(measured)
      context.setNotice({
        tone: 'ok',
        text: `已测量参考语速，当前语速和分段保持不变（v${measured.version}）`,
      })
      return
    }
    context.setNotice({ tone: 'ok', text: `已套用人物与音色（v${task.version}）` })
  } catch (error) {
    if (context.authoring.isActive(lease)) {
      context.setNotice({ tone: 'error', text: errorMessageOf(error) })
    }
  } finally {
    if (context.authoring.finish(lease)) {
      await context.reloadTasks().catch(() => undefined)
      context.setBusy(false)
    }
  }
}

async function syncTaskAfterTranscriptionAction(context: EditorContext): Promise<void> {
  const taskId = context.currentTask?.id
  if (!taskId || !context.authoring.isTask(taskId)) return
  const ticket = context.authoring.capture()
  try {
    const task = await fetchNarrationTask(context.workspaceId, context.projectId, taskId)
    if (!context.authoring.isCurrent(ticket)) return
    context.setCurrentTask(task)
    context.setForm((previous) => ({ ...previous, script: task.script }))
    await context.reloadTasks().catch(() => undefined)
    if (!context.authoring.isCurrent(ticket)) return
    context.setNotice({ tone: 'ok', text: `语音转写已完成，已回填原文（v${task.version}）` })
  } catch (error) {
    if (context.authoring.isCurrent(ticket)) {
      context.setNotice({ tone: 'error', text: errorMessageOf(error) })
    }
  }
}

async function syncTaskAfterSegmentAction(context: EditorContext): Promise<void> {
  const taskId = context.currentTask?.id
  if (!taskId || !context.authoring.isTask(taskId)) return
  const ticket = context.authoring.capture()
  try {
    const task = await fetchNarrationTask(context.workspaceId, context.projectId, taskId)
    if (!context.authoring.isCurrent(ticket)) return
    context.setCurrentTask(task)
    await context.reloadTasks().catch(() => undefined)
    if (!context.authoring.isCurrent(ticket)) return
    context.setNotice({ tone: 'ok', text: `片段复核状态已更新（v${task.version}）` })
  } catch (error) {
    if (context.authoring.isCurrent(ticket)) {
      context.setNotice({ tone: 'error', text: errorMessageOf(error) })
    }
  }
}

async function syncTaskAfterGenerationAction(context: EditorContext, background = false): Promise<void> {
  const taskId = context.currentTask?.id
  if (!taskId || !context.authoring.isTask(taskId)) return
  const ticket = context.authoring.capture()
  await fetchNarrationTask(context.workspaceId, context.projectId, taskId)
    .then(async (task) => {
      if (!context.authoring.isCurrent(ticket)) return
      context.setCurrentTask((current) =>
        current?.id === taskId && !(background && context.draft.hasDraft()) && task.version >= current.version
          ? task
          : current,
      )
      await context.reloadTasks().catch(() => undefined)
    })
    .catch(() => undefined)
}

async function syncTaskAfterReferenceAction(context: EditorContext): Promise<void> {
  const taskId = context.currentTask?.id
  if (!taskId || !context.authoring.isTask(taskId)) return
  const ticket = context.authoring.capture()
  try {
    const task = await fetchNarrationTask(context.workspaceId, context.projectId, taskId)
    if (!context.authoring.isCurrent(ticket)) return
    context.setCurrentTask(task)
    await context.reloadTasks().catch(() => undefined)
  } catch (error) {
    if (context.authoring.isCurrent(ticket)) {
      context.setNotice({ tone: 'error', text: errorMessageOf(error) })
    }
  }
}

async function syncTaskAfterCopyAction(context: EditorContext, task: JmTask): Promise<void> {
  if (!context.authoring.isTask(task.id)) return
  context.draft.reset()
  context.setCurrentTask(task)
  context.setForm(formFromTask(task, context.models))
  context.setFormError(null)
  await context.reloadTasks().catch(() => undefined)
}

async function syncTaskAfterRestartAction(context: EditorContext, task: JmTask): Promise<void> {
  if (!context.authoring.isTask(context.currentTask?.id ?? '')) return
  context.draft.reset()
  context.setCurrentTask(task)
  context.setForm(formFromTask(task, context.models))
  context.setFormError(null)
  await context.reloadTasks().catch(() => undefined)
}

async function syncTaskAfterTemplateAction(context: EditorContext, task: JmTask): Promise<void> {
  if (!context.authoring.isTask(context.currentTask?.id ?? '')) return
  context.setCurrentTask(task)
  context.setForm((previous) => ({ ...previous, libraryId: task.libraryId ?? previous.libraryId }))
  await context.reloadTasks().catch(() => undefined)
}

async function generateAction(context: EditorContext): Promise<void> {
  if (!context.canWrite) return
  const task = context.currentTask
  if (!task) {
    context.setNotice({ tone: 'error', text: '请先保存口播任务草稿' })
    return
  }
  await runAuthoringTask({
    scope: context.authoring,
    key: 'editor-generate',
    exclusive: true,
    start: () => {
      context.setFormError(null)
      context.setNotice(null)
      context.setBusy(true)
    },
    work: () => generateNarrationTask(context.workspaceId, context.projectId, task.id, task.version),
    success: (result) => {
      context.setCurrentTask(result.task)
      context.setNotice({
        tone: 'ok',
        text: `${result.message}（${result.model.displayName} v${result.model.configVersion}）`,
      })
    },
    failure: (error) => context.setNotice({ tone: 'error', text: errorMessageOf(error) }),
    finish: () => context.setBusy(false),
  })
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

export function buildEditorHandlers(context: EditorContext, tour: TourEditorState) {
  return {
    startNew: () => startNewAction(context),
    save: () => void saveAction(context, tour),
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
    syncTaskAfterGeneration: (background?: boolean) => syncTaskAfterGenerationAction(context, background),
    clearDeletedTask: (taskId: string) => clearDeletedTaskAction(context, taskId),
    syncTaskAfterReference: () => syncTaskAfterReferenceAction(context),
    syncTaskAfterCopy: (task: JmTask) => syncTaskAfterCopyAction(context, task),
    syncTaskAfterRestart: (task: JmTask) => syncTaskAfterRestartAction(context, task),
    syncTaskAfterTemplate: (task: JmTask) => syncTaskAfterTemplateAction(context, task),
    setField: (field: keyof NarrationForm, value: string) => changeField(context, field, value),
    setTourField: (field: TourSettingsField, value: string | boolean) =>
      changeTourFieldAction(context, tour.catalog, field, value),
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
