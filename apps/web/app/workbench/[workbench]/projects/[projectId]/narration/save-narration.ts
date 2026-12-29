import type { EditorContext } from './use-editor-core.ts'
import type { TourEditorState } from './use-tour-state.ts'
import type { JmTask, NarrationUpdatePayload } from '../../../../../../lib/narration-types.ts'
import {
  createNarrationTask,
  updateNarrationTask,
  errorMessageOf,
} from '../../../../../../lib/narration-client.ts'
import {
  buildNarrationPayload,
  formFromTask,
  selectedModelOf,
  snapshotOfTask,
} from '../../../../../../lib/narration-form.ts'
import { planRowsFromDetail } from '../../../../../../lib/narration-tour-form.ts'
import { buildMergedUpdatePayload } from '../../../../../../lib/narration-save-merge.ts'
import { saveTourAndReadBack } from '../../../../../../lib/narration-tour-actions.ts'
import { initialAppearance } from './jm-presets.ts'
import type { AuthoringLease } from './authoring-scope.ts'

async function persistSavedTask(
  context: EditorContext,
  taskBefore: JmTask | null,
  hadDraft: boolean,
  request: (lease: AuthoringLease) => Promise<JmTask>,
): Promise<void> {
  const lease = context.authoring.begin('editor-save', true)
  if (!lease) return
  context.setBusy(true)
  try {
    const task = await request(lease)
    if (!context.authoring.isActive(lease)) return
    await context.draft.afterExplicitSave(task, taskBefore !== null && hadDraft)
    if (!context.authoring.isActive(lease)) return
    await context.reloadTasks().catch(() => undefined)
    if (!context.authoring.isActive(lease)) return
    // 切换任务会解除编辑器的忙碌状态，等保存收尾完毕再发布新任务。
    context.authoring.transitionTask(lease, task)
    context.setCurrentTask(task)
    context.setForm(formFromTask(task, context.models))
    context.setNotice({ tone: 'ok', text: `草稿已保存（v${task.version}）` })
  } catch (error) {
    if (context.authoring.isActive(lease)) {
      context.setNotice({ tone: 'error', text: errorMessageOf(error) })
    }
  } finally {
    if (context.authoring.finish(lease)) context.setBusy(false)
  }
}

function changedPlan(tour: TourEditorState, task: JmTask) {
  return (
    task.kind === 'tour' &&
    tour.detail?.task_id === task.id &&
    JSON.stringify(tour.planRows) !== JSON.stringify(planRowsFromDetail(tour.detail))
  )
}
export async function saveAction(context: EditorContext, tour: TourEditorState): Promise<void> {
  if (!context.canWrite || context.busy) return
  context.setFormError(null)
  context.setNotice(null)
  const model = selectedModelOf(context.models, context.form.modelProfileKey)
  const taskBefore = context.currentTask
  const { form } = context
  const hadDraft = context.draft.hasDraft()
  const tourFields = context.form.kind === 'tour' ? { tour_settings: context.form.tourSettings } : {}
  if (taskBefore) {
    if (context.promptsState.pendingPromptEdits && !context.draft.retryPrompts) {
      context.setNotice({ tone: 'error', text: '提示词修改尚未与当前版本核对，请在提示词加载完成后再保存。' })
      return
    }
    const merged = buildMergedUpdatePayload({
      form,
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
    await updateDraft(context, tour, taskBefore, hadDraft, {
      ...merged.value,
      ...context.draft.retryPrompts,
      ...tourFields,
    })
    return
  }
  const created = buildNarrationPayload(form, model, snapshotOfTask(null))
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
async function updateDraft(
  context: EditorContext,
  tour: TourEditorState,
  taskBefore: JmTask,
  hadDraft: boolean,
  payload: NarrationUpdatePayload,
) {
  const planChanged = changedPlan(tour, taskBefore)
  if (
    planChanged &&
    !hadDraft &&
    !payload.segments &&
    !payload.prompt_edits &&
    payload.wardrobe === undefined &&
    payload.shooting_mode === undefined &&
    JSON.stringify(context.form) === JSON.stringify(formFromTask(taskBefore, context.models))
  ) {
    tour.savePlan()
    return
  }
  await persistSavedTask(context, taskBefore, hadDraft, async (lease) => {
    const update = (expectedVersion: number) =>
      updateNarrationTask(context.workspaceId, context.projectId, taskBefore.id, {
        ...payload,
        expectedVersion,
      })
    if (!planChanged) return update(taskBefore.version)
    if (tour.detailLoading || tour.detail?.locked || tour.detailError)
      throw new Error('当前路线不可保存，请核对后重试。')
    const saved = await saveTourAndReadBack(context.workspaceId, context.projectId, taskBefore.id, {
      expectedVersion: taskBefore.version,
      tour_settings: context.form.tourSettings,
      plan: tour.planRows,
    })
    if (!context.authoring.isActive(lease)) return saved.task
    try {
      return await update(saved.task.version)
    } catch (error) {
      if (context.authoring.isActive(lease)) {
        tour.acceptSavedPlan(saved.task, saved.tour)
        restorePending(context, saved.task, payload)
      }
      throw new Error('路线已保存，任务其他修改未保存。' + errorMessageOf(error))
    }
  })
}

// 路线已改变版本，仅恢复用户实际修改的提示词，其余段使用新路线生成的内容。
function restorePending(context: EditorContext, task: JmTask, payload: NarrationUpdatePayload) {
  const { segmentation, promptsState } = context
  if (payload.segments) segmentation.applyDraft(task.id, segmentation.segmentDrafts)
  const promptDrafts: Record<number, string> = {}
  for (const edit of payload.prompt_edits ?? []) promptDrafts[edit.index] = edit.text
  const prompts = { shootingMode: promptsState.shootingMode, wardrobe: promptsState.wardrobe, promptDrafts }
  promptsState.applyDraftSnapshot(task.id, task.version, prompts)
  context.setCurrentTask(task)
  // 新路线的提示词返回前，草稿备份与立即重试都要保留未写入的修改。
  const { prompt_edits, shooting_mode, wardrobe } = payload
  context.draft.markDirty({
    taskId: task.id,
    version: task.version,
    roundKey: task.round_key,
    prompts,
    retry: {
      ...(prompt_edits && { prompt_edits }),
      ...(shooting_mode && { shooting_mode }),
      ...(wardrobe !== undefined && { wardrobe }),
    },
  })
}
