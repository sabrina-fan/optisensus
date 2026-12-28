import { taskMoney } from './money.ts'
import { snakeMoney } from './money-views.ts'
import { buildPromptSegmentsView } from './prompt-edits.js'
import { requireReferenceTask, type JmOperationDeps, type JmProjectContext } from './ops-shared.js'
import {
  roundHistoryView,
  safeBudgetRequests,
  safePromptHistory,
  safeReference,
  safeTaskMedia,
} from './round-views.js'
import type { JmTaskMediaRecord, JmTaskRecord } from './types.js'

const EDIT_SCRIPT_SCHEMA = 'jm.edit-script.export.v1'

export type EditScriptExportOutcome = {
  schemaVersion: string
  fileName: string
  export: Record<string, unknown>
}

function sanitizeFileName(name: string): string {
  const cleaned = Array.from(name, (char) => {
    const code = char.codePointAt(0) ?? 0
    const invalid = code <= 0x1f || code === 0x7f || String.raw`\/:*?"<>|`.includes(char)
    return invalid ? '_' : char
  })
    .join('')
    .trim()
  return cleaned.length > 0 ? cleaned.slice(0, 60) : '即梦任务'
}

function mediaPair(media: readonly JmTaskMediaRecord[]) {
  const pick = (role: 'person' | 'voice') => {
    const entry = media.find((item) => item.role === role)
    return entry === undefined ? null : safeTaskMedia(entry)
  }
  return { person: pick('person'), voice: pick('voice') }
}

function plannedSegmentsOf(task: JmTaskRecord) {
  const promptSegments = buildPromptSegmentsView(task)
  return promptSegments.map((segment) => ({
    index: segment.index,
    text: segment.text,
    duration: segment.duration,
    prompt: segment.prompt,
    prompt_override: segment.prompt_override,
    auto_prompt: segment.auto_prompt,
    is_custom: segment.is_custom,
  }))
}

type ExportParts = {
  task: JmTaskRecord
  media: readonly JmTaskMediaRecord[]
  references: Parameters<typeof safeReference>[0][]
  rounds: Parameters<typeof roundHistoryView>[0][]
  nowIso: string
}

function exportBodyOf(parts: ExportParts, plannedSegments: ReturnType<typeof plannedSegmentsOf>) {
  const { task, media, references, rounds, nowIso } = parts
  return {
    schema_version: EDIT_SCRIPT_SCHEMA,
    exported_at: nowIso,
    task_id: task.id,
    task_version: task.version,
    round: { number: task.roundNumber, key: task.roundKey },
    task_name: task.name,
    kind: task.kind,
    script: task.script,
    scene: task.scene,
    speed: task.speed,
    budget: task.budget,
    ...taskMoney(task),
    spent: task.spent,
    duration_source: task.durationSource,
    expected_seconds: task.expectedSeconds,
    shooting_mode: task.shootingMode,
    wardrobe: task.wardrobe,
    library_name: task.libraryName,
    planned_segments: plannedSegments,
    prompts: {
      custom_count: plannedSegments.filter((segment) => segment.is_custom).length,
      history: safePromptHistory(task.promptHistory),
    },
    references: references.filter((entry) => entry.status === 'active').map(safeReference),
    media: mediaPair(media),
    budget_summary: {
      ...(task.feeCurrency === 'CNY' &&
        snakeMoney({ limit: task.budget, spent: task.spent, remaining: task.budget - task.spent }, [
          'limit',
          'spent',
          'remaining',
        ])),
      limit: task.budget,
      spent: task.spent,
      remaining: task.budget - task.spent,
      requests: safeBudgetRequests(task.budgetRequests),
    },
    history: rounds.map(roundHistoryView),
  }
}

export async function buildEditScriptExport(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<EditScriptExportOutcome> {
  const task = await requireReferenceTask(deps.store, taskId, context.scope)
  const [media, references, rounds] = await Promise.all([
    deps.store.taskMediaFor(task.id, context.scope),
    deps.store.taskReferences(task.id, context.scope),
    deps.store.roundsForTask(task.id, context.scope),
  ])
  const planned = plannedSegmentsOf(task)
  const exported = exportBodyOf(
    { task, media, references, rounds, nowIso: deps.now().toISOString() },
    planned,
  )
  return {
    schemaVersion: EDIT_SCRIPT_SCHEMA,
    fileName: `${sanitizeFileName(task.name)}-剪辑稿-v${task.version}.json`,
    export: exported,
  }
}
