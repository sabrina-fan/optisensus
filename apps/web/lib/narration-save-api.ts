import { updateNarrationTask } from './narration-client.ts'
import { prepareTaskCreation } from './narration-create-intent.ts'
import {
  buildNarrationPayload,
  selectedModelOf,
  snapshotOfTask,
  type NarrationForm,
  type NarrationFormResult,
} from './narration-form.ts'
import { buildMergedUpdatePayload, type NarrationEdits } from './narration-save-merge.ts'
import type { JmTask, JmVideoModel, NarrationUpdatePayload } from './narration-types.ts'

type EditorChanges = {
  intent?: string | undefined
  appearance?: Pick<NarrationUpdatePayload, 'shooting_mode' | 'wardrobe'>
  edits?: NarrationEdits
  retry?: Pick<NarrationUpdatePayload, 'shooting_mode' | 'wardrobe' | 'prompt_edits'> | undefined
}

export type NarrationUpdate = {
  task: JmTask
  payload: NarrationUpdatePayload
  save: (expectedVersion?: number) => Promise<JmTask>
}

// 校验不发请求，编辑器可先保存带看路线，再用回读的版本提交任务。
export function prepareNarrationSave(
  scope: { workspaceId: string; projectId: string; actor?: string },
  task: JmTask | null,
  form: NarrationForm,
  models: readonly JmVideoModel[],
  changes: EditorChanges = {},
): NarrationFormResult<NarrationUpdate | { task: null; save: () => Promise<JmTask> }> {
  const { workspaceId, projectId } = scope
  const model = selectedModelOf(models, form.modelProfileKey)
  const snapshot = snapshotOfTask(task)
  const tourFields = form.kind === 'tour' ? { tour_settings: form.tourSettings } : {}
  if (!task) {
    const created = buildNarrationPayload(form, model, snapshot)
    if (!created.ok) return created
    const payload = { ...created.value, ...changes.appearance, ...tourFields, kind: form.kind }
    return {
      ok: true,
      value: { task: null, save: prepareTaskCreation(scope, payload, changes.intent) },
    }
  }
  const input = { form, model, snapshot, currentTask: task }
  const merged = buildMergedUpdatePayload(changes.edits ? { ...input, ...changes.edits } : input)
  if (!merged.ok) return merged
  const payload = { ...merged.value, ...changes.retry, ...tourFields }
  return {
    ok: true,
    value: {
      task,
      payload,
      save: (expectedVersion = task.version) =>
        updateNarrationTask(workspaceId, projectId, task.id, { ...payload, expectedVersion }),
    },
  }
}

export async function saveNarrationForm(
  workspaceId: string,
  projectId: string,
  task: JmTask | null,
  form: NarrationForm,
  ...tail: [models: readonly JmVideoModel[], intent?: string]
): Promise<JmTask> {
  const [models, intent] = tail
  const prepared = prepareNarrationSave({ workspaceId, projectId }, task, form, models, { intent })
  if (!prepared.ok) throw new Error(prepared.message)
  return prepared.value.save()
}
