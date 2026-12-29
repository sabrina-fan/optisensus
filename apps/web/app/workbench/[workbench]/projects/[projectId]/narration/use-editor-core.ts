import { useSearchParams } from 'next/navigation.js'
import { useRef, useState } from 'react'
import { emptyNarrationForm, type NarrationForm } from '../../../../../../lib/narration-form.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import type { NarrationNotice } from '../../../../../../lib/narration-types.ts'
import { useNarrationDraft, type NarrationDraftController } from './use-narration-draft.ts'
import { useNarrationPrompts, type NarrationPromptsState } from './use-narration-prompts.ts'
import { useNarrationSegmentation, type NarrationSegmentationState } from './use-narration-segmentation.ts'

export type NarrationEditorOptions = {
  returnScope: string | null
  actor: string
  workspaceId: string
  projectId: string
  models: readonly ModelCapability[]
  canWrite: boolean
  setNotice: (notice: NarrationNotice | null) => void
  reloadTasks: () => Promise<void>
  reloadModels?: () => Promise<unknown>
}

export type EditorContext = EditorCoreState & NarrationEditorOptions & { cny: boolean }
export type EditorCoreState = {
  form: NarrationForm
  setForm: (update: NarrationForm | ((previous: NarrationForm) => NarrationForm)) => void
  currentTask: JmTask | null
  setCurrentTask: React.Dispatch<React.SetStateAction<JmTask | null>>
  busy: boolean
  setBusy: (busy: boolean) => void
  formError: string | null
  setFormError: (message: string | null) => void
  segmentation: NarrationSegmentationState
  promptsState: NarrationPromptsState
  draft: NarrationDraftController
}

export function useEditorCore(options: NarrationEditorOptions): EditorCoreState {
  const query = useSearchParams()
  const kind = !query.get('taskId') && query.get('kind') === 'tour' ? 'tour' : 'narration'
  const [form, setForm] = useState<NarrationForm>(() => ({ ...emptyNarrationForm(), kind }))
  const [currentTask, setCurrentTask] = useState<JmTask | null>(null)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const draftRef = useRef<NarrationDraftController | null>(null)
  const onPersisted = (task: JmTask): void => {
    const activeDraft = draftRef.current
    if (activeDraft?.hasDraft()) void activeDraft.afterExplicitSave(task, true)
  }
  const segmentation = useNarrationSegmentation({
    ...options,
    currentTask,
    setBusy,
    setForm,
    setCurrentTask,
    onPersisted,
  })
  const promptsState = useNarrationPrompts({
    ...options,
    currentTask,
    setCurrentTask,
    setBusy,
    onPersisted,
  })
  const draft = useNarrationDraft({
    actor: options.actor,
    workspaceId: options.workspaceId,
    projectId: options.projectId,
    models: options.models,
    canWrite: options.canWrite,
    currentTask,
    form,
    segmentDrafts: segmentation.segmentDrafts,
    promptsState,
    segmentation: { applyDraft: segmentation.applyDraft },
    setCurrentTask,
    setForm,
    setBusy,
    setFormError,
    setNotice: options.setNotice,
  })
  draftRef.current = draft
  return {
    form,
    setForm,
    currentTask,
    setCurrentTask,
    busy,
    setBusy,
    formError,
    setFormError,
    segmentation,
    promptsState,
    draft,
  }
}
