import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import { formFromTask, type NarrationForm } from '../../../../../../lib/narration-form.ts'
import { snapshotFromState } from '../../../../../../lib/narration-draft-model.ts'
import type {
  NarrationDraftPrompts,
  NarrationDraftSnapshot,
  ParsedNarrationDraft,
} from '../../../../../../lib/narration-draft-types.ts'
import type {
  JmShootingMode,
  JmTask,
  JmTaskPrompts,
  NarrationNotice,
} from '../../../../../../lib/narration-types.ts'

export type PendingDraft = {
  taskId: string
  roundKey: string
  baseline: string
  snapshot: NarrationDraftSnapshot
  editedAt: number
  checkpoint: string
}

export const BACKUP_DELAY_MS = 180

function taskLabel(task: JmTask): string {
  return task.kind === 'tour' ? '场景带看' : '口播'
}

export function openNotice(task: JmTask): NarrationNotice {
  return { tone: 'ok', text: `已打开${taskLabel(task)}任务（v${task.version}）` }
}

export function restoredNotice(task: JmTask): NarrationNotice {
  return { tone: 'ok', text: `已恢复未保存的编辑草稿（v${task.version}）` }
}

export function parsedDraftOf(input: {
  taskId: string
  roundKey: string
  baseline: string
  snapshot: NarrationDraftSnapshot
  editedAt: number
  checkpoint: string
  id?: string
}): ParsedNarrationDraft {
  return {
    id: input.id ?? `local_${input.checkpoint}`,
    taskId: input.taskId,
    roundKey: input.roundKey,
    version: 1,
    baseline: input.baseline,
    snapshot: input.snapshot,
    pending: true,
    editedAt: input.editedAt,
    checkpoint: input.checkpoint,
    savedAt: new Date(input.editedAt).toISOString(),
  }
}

type SnapshotSource = {
  form: NarrationForm
  segmentDrafts: readonly { text: string; duration: string }[]
  promptsState: {
    prompts: JmTaskPrompts | null
    shootingMode: JmShootingMode
    wardrobe: string
    promptDrafts: Record<number, string>
  }
}

export function snapshotForCurrent(
  options: SnapshotSource,
  task: JmTask,
  fallbackPrompts: NarrationDraftPrompts | null,
): NarrationDraftSnapshot {
  const promptsLoaded = options.promptsState.prompts?.task.id === task.id
  const prompts = promptsLoaded
    ? {
        shootingMode: options.promptsState.shootingMode,
        wardrobe: options.promptsState.wardrobe,
        promptDrafts: options.promptsState.promptDrafts,
      }
    : fallbackPrompts
  return snapshotFromState({ form: options.form, segments: options.segmentDrafts, prompts })
}

export function snapshotOfSavedTask(
  task: JmTask,
  models: readonly ModelCapability[],
): NarrationDraftSnapshot {
  return {
    schema: 1,
    form: formFromTask(task, models),
    segments: task.segments.map((segment) => ({
      text: typeof segment.text === 'string' ? segment.text : '',
      duration: typeof segment.duration === 'number' ? String(segment.duration) : '',
    })),
    prompts: null,
  }
}
