import type { BeforeProjectChange } from './project-change.ts'
import { useNewDrafts } from './use-studio-entry.ts'
import { useJmCny } from './JmMoney.tsx'
import type { TourSettingsField } from '../../../../../../lib/narration-tour-types.ts'
import { budgetFields, formFromTask, type NarrationForm } from '../../../../../../lib/narration-form.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import { buildEditorHandlers } from './narration-editor-actions.ts'
import { useNarrationBudget, type NarrationBudgetState } from './use-narration-budget.ts'
import type { NarrationPromptsState } from './use-narration-prompts.ts'
import type { NarrationSegmentationState } from './use-narration-segmentation.ts'
import { useEditorCore, type EditorContext, type NarrationEditorOptions } from './use-editor-core.ts'
import type { NarrationDraftController } from './use-narration-draft.ts'
import { useReferenceState, type ReferenceEditorState } from './use-reference-state.ts'
import { useTourState, type TourEditorState } from './use-tour-state.ts'

export type { NarrationEditorOptions } from './use-editor-core.ts'

export type NarrationEditorState = NarrationSegmentationState &
  NarrationPromptsState &
  NarrationBudgetState & {
    tour: TourEditorState
    references: ReferenceEditorState
    draft: NarrationDraftController
    form: NarrationForm
    currentTask: JmTask | null
    busy: boolean
    formError: string | null
    beforeProjectChange: BeforeProjectChange
    startNew: (kind: NarrationForm['kind']) => void
    openTask: (taskId: string) => void
    save: () => void
    applyLibrary: (measure?: boolean) => void
    generate: () => void
    syncTaskAfterTranscription: () => Promise<void>
    syncTaskAfterSegment: () => Promise<void>
    syncTaskAfterGeneration: (background?: boolean) => Promise<void>
    syncTaskAfterRestart: (task: JmTask) => Promise<void>
    syncTaskAfterTemplate: (task: JmTask) => Promise<void>
    clearDeletedTask: (taskId: string) => void
    syncTaskAfterReference: () => Promise<void>
    syncTaskAfterCopy: (task: JmTask) => Promise<void>
    setField: (field: keyof NarrationForm, value: string) => void
    setTourField: (field: TourSettingsField, value: string | boolean) => void
    setModel: (profileKey: string) => void
    setParameter: (name: string, value: string | boolean) => void
    setSegmentField: (index: number, field: 'text' | 'duration', value: string) => void
    setPromptDraft: (index: number, value: string) => void
    setShootingMode: NarrationPromptsState['setShootingMode']
    setWardrobe: (value: string) => void
  }

function applyBudgetTask(core: ReturnType<typeof useEditorCore>, task: JmTask | null) {
  core.setCurrentTask(task)
  if (!task || task.id !== core.currentTask?.id) return
  const before = budgetFields(core.currentTask)
  const saved = budgetFields(task)
  core.setForm((form) => ({
    ...form,
    budgetCny: form.budgetCny === before.budgetCny ? saved.budgetCny : form.budgetCny,
    budget: form.budget === before.budget ? saved.budget : form.budget,
    creditBudget: form.creditBudget === before.creditBudget ? saved.creditBudget : form.creditBudget,
  }))
}

export function useNarrationEditor(options: NarrationEditorOptions): NarrationEditorState {
  const core = useEditorCore(options)
  const context: EditorContext = { ...options, ...core, cny: useJmCny() }
  const budgetState = useNarrationBudget({
    ...options,
    authoring: core.authoring,
    currentTask: core.currentTask,
    busy: core.busy,
    hasDraft: core.draft.hasDraft,
    reopenTask: (taskId) => void core.draft.openTask(taskId),
    syncCleanTask: (task) => {
      core.setCurrentTask(task)
      core.setForm(formFromTask(task, options.models))
      void options.reloadTasks().catch(() => undefined)
    },
    setBusy: core.setBusy,
    setCurrentTask: (task) => applyBudgetTask(core, task),
  })
  const tour = useTourState({
    ...options,
    authoring: core.authoring,
    currentTask: core.currentTask,
    form: core.form,
    busy: core.busy,
    setForm: core.setForm,
    setCurrentTask: core.setCurrentTask,
    setBusy: core.setBusy,
  })
  const contextHandlers = buildEditorHandlers(context, tour)
  const references = useReferenceState({
    authoring: core.authoring,
    workspaceId: options.workspaceId,
    projectId: options.projectId,
    currentTask: core.currentTask,
    canWrite: options.canWrite,
    setBusy: core.setBusy,
    setNotice: options.setNotice,
    reloadTasks: options.reloadTasks,
    onTaskChanged: () => contextHandlers.syncTaskAfterReference(),
    onCopiedTask: (task) => contextHandlers.syncTaskAfterCopy(task),
  })
  return {
    ...core.segmentation,
    ...core.promptsState,
    ...budgetState,
    tour,
    references,
    draft: core.draft,
    form: core.form,
    currentTask: core.currentTask,
    busy: core.busy,
    formError: core.formError,
    ...contextHandlers,
    ...useNewDrafts(context, contextHandlers.startNew),
  }
}
