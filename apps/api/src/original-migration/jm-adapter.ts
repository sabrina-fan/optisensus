import { type JmJsonObject, type JmTaskRecord } from '../jm/types.ts'
import { type AdapterContext, type AdapterMapping, type AdapterResult } from './adapter-types.ts'
import { metrics, preservedResult, safeErrorCode, target } from './adapter-util.ts'
import { readVerifiedSourceFile } from './catalog.ts'
import type { CatalogFile } from './catalog-types.ts'
import { jmDraftId, jmScope } from './jm-ids.ts'
import { type MigrationTarget } from './types.ts'
import { dateOr, finiteNonNegative, finitePositive, recordArray, text } from './util.ts'
import {
  type TaskSnapshot,
  jsonObject,
  taskSnapshots,
  primarySnapshot,
  taskInput,
  indexSnapshots,
  taskOutcomes,
} from './jm-snapshots.ts'
import { sanitizedRecord } from './jm-project-content.ts'
import { jmProjectTarget, needsProjectMapping } from './jm-project-target.ts'
import { withJmHistoryCost } from './jm-history-cost.ts'
import { mapLibraryToTask, runJmLibraryAdapter } from './jm-library.ts'

type TaskMapping = {
  context: AdapterContext
  task: JmTaskRecord
  primary: TaskSnapshot
  preserveExisting: boolean
  unmapped: string[]
}

async function readDraft(input: TaskMapping, file: CatalogFile) {
  const { task, unmapped } = input
  const data = jsonObject(await readVerifiedSourceFile(file))
  if (data === null) {
    unmapped.push('editor_draft_unparseable')
    return null
  }
  if (!needsProjectMapping(input.context)) return data
  if (data.task !== undefined && data.task !== input.primary.sourceTaskId) {
    unmapped.push('editor_draft_task_mismatch')
    return null
  }
  const round = data.round_key ?? data.round
  if (round && round !== task.roundKey && round !== input.primary.roundKey) {
    unmapped.push('editor_draft_round_mismatch')
    return null
  }
  return data
}

async function mapDraft(
  input: TaskMapping,
  file: CatalogFile,
  store: NonNullable<AdapterContext['deps']['jm']>,
) {
  const { task, context, unmapped } = input
  const scope = { ...jmScope(context), projectId: task.projectId }
  const data = await readDraft(input, file)
  if (!data) return null
  const checkpoint = text(data.checkpoint, `checkpoint-${file.digest.slice(0, 16)}`)

  const existing = await store.draftByCheckpoint(task.id, checkpoint, scope)
  const draftId = jmDraftId(task.id, checkpoint, file.digest)

  if (!existing && input.preserveExisting) {
    unmapped.push('editor_draft_existing_task_preserved')
    return null
  }
  const record =
    existing ??
    (await store.createDraft({
      id: draftId,
      taskId: task.id,
      scope,
      roundKey: needsProjectMapping(context) ? task.roundKey : text(data.round, task.roundKey),
      version: finitePositive(data.version, 1),
      baseline: text(data.baseline, ''),
      snapshot: sanitizedRecord(data.snapshot, 'editor_draft.snapshot', unmapped) as unknown as JmJsonObject,
      pending: data.pending === true,
      editedAt: finiteNonNegative(data.edited_at, 0),
      checkpoint,
      savedAt: dateOr(data.saved_at, context.now),
      createdByUserId: context.scope.userId,
      now: context.now,
    }))

  if (record.id !== draftId) {
    unmapped.push('editor_draft_checkpoint_conflict')
    return null
  }
  return { id: record.id, status: existing === null ? ('created' as const) : ('reused' as const) }
}

async function mapDrafts(
  input: TaskMapping,
): Promise<{ mappings: AdapterMapping[]; targets: MigrationTarget[] }> {
  const { context, unmapped } = input
  const store = context.deps.jm
  if (store === undefined) return { mappings: [], targets: [] }
  const mappings: AdapterMapping[] = []
  const targets: MigrationTarget[] = []

  for (const file of context.unit.files.filter((entry) => entry.name === '编辑草稿.json')) {
    try {
      const draft = await mapDraft(input, file, store)
      if (!draft) continue
      mappings.push({
        sourceKey: file.sourceKey,
        targetKind: 'jm_editor_draft',
        targetId: draft.id,
        status: draft.status,
        reasonCodes: ['EDITOR_DRAFT_MAPPED', 'PENDING_DOES_NOT_OVERWRITE_TASK'],
      })
      targets.push(target('jm_editor_draft', draft.id, draft.status, 'retained'))
    } catch (error) {
      unmapped.push(`editor_draft_write_${safeErrorCode(error)}`)
    }
  }
  return { mappings, targets }
}

function taskMetrics(
  context: AdapterContext,
  snapshots: readonly TaskSnapshot[],
  draftCount: number,
  libraryApplied: boolean,
  index: Awaited<ReturnType<typeof indexSnapshots>>,
) {
  const { archives, archiveSegments, outputReferences, finishedFileReferences } = index
  const mediaFiles = context.unit.files.filter((file) =>
    ['mp4', 'mov', 'wav', 'mp3', 'png', 'jpg', 'jpeg', 'webp'].includes(file.extension),
  ).length
  return metrics([
    ['task_snapshots', snapshots.length],
    ['tasks', 1],
    [
      'segments',
      snapshots.reduce((total, snapshot) => total + recordArray(snapshot.data.segments).length, 0),
    ],
    [
      'completed_snapshots',
      snapshots.filter((snapshot) => snapshot.status === 'complete' || snapshot.status === 'completed')
        .length,
    ],
    [
      'draft_snapshots',
      snapshots.filter((snapshot) => snapshot.status !== 'complete' && snapshot.status !== 'completed')
        .length,
    ],
    ['drafts_mapped', draftCount],
    ['media_files_preserved', mediaFiles],
    ['library_applied', libraryApplied ? 1 : 0],
    ['archive_snapshots', archives],
    ['archive_segments', archiveSegments],
    ['output_references', outputReferences],
    ['finished_file_references', finishedFileReferences],
  ])
}

async function runJmTaskAdapter(context: AdapterContext): Promise<AdapterResult> {
  const store = context.deps.jm
  const snapshots = await taskSnapshots(context.unit.files)
  const primary = primarySnapshot(snapshots)
  if (store === undefined || primary === null) {
    return preservedResult({
      unit: context.unit,
      metrics: metrics([['task_snapshots', snapshots.length]]),
      reasonCodes: ['JM_TASK_NOT_MAPPED', 'ORIGINAL_RETAINED'],
    })
  }
  const unmapped: string[] = []

  const destination = await jmProjectTarget(context, primary.sourceTaskId)
  if (!destination)
    return preservedResult({
      unit: context.unit,
      reasonCodes: ['PROJECT_MAPPING_MISSING', 'ORIGINAL_RETAINED'],
    })
  const values = taskInput(context, primary, unmapped, destination)
  let task = await store.taskById(destination.id, destination.scope)
  const created = task === null
  if (task === null) {
    try {
      task = await store.createTask(values)
    } catch (error) {
      return preservedResult({
        unit: context.unit,
        metrics: metrics([['task_snapshots', snapshots.length]]),
        reasonCodes: [safeErrorCode(error), 'ORIGINAL_RETAINED'],
      })
    }
  }
  return mappedTask(
    { context, primary, task, unmapped, preserveExisting: !created && needsProjectMapping(context) },
    snapshots,
    created,
  )
}

async function mappedTask(
  input: TaskMapping,
  snapshots: TaskSnapshot[],
  created: boolean,
): Promise<AdapterResult> {
  const { context, primary, task, unmapped, preserveExisting } = input
  const mappings: AdapterMapping[] = []
  const targets: MigrationTarget[] = []
  mappings.push({
    sourceKey: primary.file.sourceKey,
    targetKind: 'jm_task',
    targetId: task.id,
    status: created ? 'created' : 'reused',
    reasonCodes: ['JM_TASK_MAPPED', 'HISTORICAL_BUDGET_NOT_WRITTEN'],
  })
  targets.push(target('jm_task', task.id, created ? 'created' : 'reused', 'retained'))
  let libraryApplied = false
  try {
    libraryApplied = await mapLibraryToTask(context, primary, task, preserveExisting)
    if (primary.data.library_id && !libraryApplied) unmapped.push('task.library_id')
  } catch (error) {
    unmapped.push(`library_apply_${safeErrorCode(error)}`)
  }
  const drafts = await mapDrafts(input)
  mappings.push(...drafts.mappings)
  targets.push(...drafts.targets)

  const index = await indexSnapshots(context, snapshots, unmapped)
  mappings.push(...index.mappings)
  return {
    status: 'mapped',
    metrics: taskMetrics(context, snapshots, drafts.mappings.length, libraryApplied, index),
    targets,
    mappings,
    fileOutcomes: taskOutcomes(context, primary, task.id),
    missingReferenceDigests: [...new Set(index.missing)].sort(),
    unmappedFields: [...new Set(unmapped)].sort(),
    reasonCodes: [
      'JM_TASK_MAPPED',
      'HISTORICAL_BUDGET_NOT_WRITTEN',
      'NO_AUTOMATIC_RESUME',
      'ORIGINAL_PRESERVED',
    ],
    originalPreserved: true,
  }
}

async function runJmAuxiliaryAdapter(context: AdapterContext): Promise<AdapterResult> {
  const names = context.unit.files.map((file) => file.name)
  const histories = context.unit.files.filter((file) => file.name === '编辑草稿历史.jsonl')
  let historyLines = 0
  for (const file of histories) {
    const body = (await readVerifiedSourceFile(file)).toString('utf8')
    historyLines += body.split(/\r?\n/u).filter((line) => line.trim().length > 0).length
  }
  return preservedResult({
    unit: context.unit,
    metrics: metrics([
      ['settings_files', names.filter((name) => name === 'settings.json').length],
      ['archive_files', names.filter((name) => name === 'archive.json').length],
      ['draft_history_files', histories.length],
      ['draft_history_entries', historyLines],
      ['speech_check_files', names.filter((name) => name.endsWith('口播检查.json')).length],
      ['proofread_files', names.filter((name) => name === '文案识别校对.json').length],
      [
        'transcript_files',
        names.filter((name) => name === '提取文案.txt' || /重新识别前文案/u.test(name)).length,
      ],
    ]),
    unmappedFields: ['jm_settings_non_default_fields', 'historical_budget_not_written'],
    reasonCodes: ['JM_AUXILIARY_PRESERVED', 'HISTORICAL_BUDGET_NOT_WRITTEN', 'NO_AUTOMATIC_RESUME'],
  })
}

async function runJmOutputAdapter(context: AdapterContext): Promise<AdapterResult> {
  const mediaFiles = context.unit.files.filter((file) =>
    ['mp4', 'mov', 'webm', 'mkv', 'mp3', 'wav', 'm4a'].includes(file.extension),
  )
  return preservedResult({
    unit: context.unit,
    metrics: metrics([
      ['outputs', mediaFiles.length],
      ['media_files', mediaFiles.length],
      ['bytes', mediaFiles.reduce((total, file) => total + file.bytes, 0)],
    ]),
    reasonCodes: ['JM_FINAL_OUTPUT_PRESERVED', 'HISTORICAL_DELIVERABLE_NOT_REEXPORTED', 'ORIGINAL_PRESERVED'],
  })
}

export async function runJmAdapter(context: AdapterContext): Promise<AdapterResult> {
  if (context.unit.kind === 'jm-task') return withJmHistoryCost(context, runJmTaskAdapter)
  if (context.unit.kind === 'jm-library') return runJmLibraryAdapter(context)
  if (context.unit.kind === 'jm-output') return runJmOutputAdapter(context)
  return withJmHistoryCost(context, runJmAuxiliaryAdapter)
}
