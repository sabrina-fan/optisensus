import { useSearchParams } from 'next/navigation.js'
import { useEffect, useRef, useState } from 'react'
import type { AuthoringScope, AuthoringTarget } from './authoring-scope.ts'
import { useAuthoringScope } from './use-authoring-scope.ts'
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
  authoring: AuthoringScope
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

function editorKindOf(query: { get(name: string): string | null }): NarrationForm['kind'] {
  const taskId = query.get('taskId')
  const kind = query.get('kind')
  return !taskId && kind === 'tour' ? 'tour' : 'narration'
}

function useEditorLocalState(kind: NarrationForm['kind']) {
  const [form, setForm] = useState<NarrationForm>(() => ({ ...emptyNarrationForm(), kind }))
  const [currentTask, setCurrentTask] = useState<JmTask | null>(null)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  useEffect(() => {
    setBusy(false)
  }, [currentTask?.id, currentTask?.round_key])
  return { form, setForm, currentTask, setCurrentTask, busy, setBusy, formError, setFormError }
}

function editorAuthoringTarget(options: NarrationEditorOptions, currentTask: JmTask | null): AuthoringTarget {
  return {
    actor: options.actor,
    workspaceId: options.workspaceId,
    projectId: options.projectId,
    taskId: currentTask?.id ?? null,
    taskVersion: currentTask?.version ?? 0,
    roundKey: currentTask?.round_key ?? null,
  }
}

export function useEditorCore(options: NarrationEditorOptions): EditorCoreState {
  const query = useSearchParams()
  const local = useEditorLocalState(editorKindOf(query))
  const authoring = useAuthoringScope(editorAuthoringTarget(options, local.currentTask))
  const draftRef = useRef<NarrationDraftController | null>(null)
  const onPersisted = (task: JmTask): void => {
    const activeDraft = draftRef.current
    if (activeDraft?.hasDraft()) void activeDraft.afterExplicitSave(task, true)
  }
  const segmentation = useNarrationSegmentation({
    ...options,
    authoring,
    currentTask: local.currentTask,
    setBusy: local.setBusy,
    setForm: local.setForm,
    setCurrentTask: local.setCurrentTask,
    onPersisted,
  })
  const promptsState = useNarrationPrompts({
    ...options,
    authoring,
    currentTask: local.currentTask,
    setCurrentTask: local.setCurrentTask,
    setBusy: local.setBusy,
    onPersisted,
  })
  const draft = useNarrationDraft({
    actor: options.actor,
    workspaceId: options.workspaceId,
    projectId: options.projectId,
    models: options.models,
    canWrite: options.canWrite,
    currentTask: local.currentTask,
    form: local.form,
    segmentDrafts: segmentation.segmentDrafts,
    promptsState,
    segmentation: { applyDraft: segmentation.applyDraft },
    setCurrentTask: local.setCurrentTask,
    setForm: local.setForm,
    setBusy: local.setBusy,
    setFormError: local.setFormError,
    setNotice: options.setNotice,
  })
  draftRef.current = draft
  return {
    authoring,
    ...local,
    segmentation,
    promptsState,
    draft,
  }
}
