import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import type { MigrationReport } from '../../src/original-migration/index.ts'
const expectedMetrics = {
  'ic-zip.archives': 8,
  'ic-zip.projects': 8,
  'ic-zip.media': 32,
  'ic-zip.nodes': 46,
  'ic-zip.connections': 21,
  'ic-zip.missing_media': 0,
  'ic-sqlite.canvas_rows': 6,
  'ic-sqlite.canvas_valid': 5,
  'ic-sqlite.canvas_empty_or_deleted': 1,
  'ic-sqlite.nodes': 28,
  'ic-sqlite.connections': 12,
  'ic-sqlite.missing_reference_keys': 10,
  'ic-sqlite.workflows_source': 3,
  'ic-sqlite.workflows_retained': 3,
  'ic-sqlite.workflows_mapped': 0,
  'ic-sqlite.prompts_mapped': 1,
  'ic-sqlite.asset_entries': 8,
  'cy-book-dir.books': 5,
  'cy-book-dir.pages': 27,
  'cy-book-dir.ideas': 6,
  'cy-book-dir.drafts': 2,
  'cy-book-dir.assets': 2,
  'cy-book-dir.render_files': 60,
  'cy-studio-project.studio_projects': 8,
  'cy-studio-project.files': 137,
  'cy-studio-project.media_files': 43,
  'cy-studio-project.source_code_files': 54,
  'cy-studio-project.beats': 10,
  'cy-studio-project.clips': 4,
  'cy-studio-project.captions': 15,
  'cy-studio-project.assets': 1,
  'cy-studio-project.exports': 1,
  'cy-job.jobs': 11,
  'cy-job.files': 570,
  'cy-job.media_files': 142,
  'cy-job.source_code_files': 256,
  'cy-job.transcripts': 15,
  'cy-job.book_sound': 6,
  'cy-job.book_sources': 6,
  'cy-job.edl': 4,
  'cy-job.plans': 26,
  'cy-job.final_outputs': 24,
  'cy-job.editor_projects': 0,
  'jm-library.libraries': 3,
  'jm-library.library_assets': 6,
  'jm-library.missing_assets': 0,
  'jm-task.task_snapshots': 19,
  'jm-task.tasks': 17,
  'jm-task.segments': 28,
  'jm-task.completed_snapshots': 3,
  'jm-task.draft_snapshots': 16,
  'jm-task.drafts_mapped': 8,
  'jm-task.media_files_preserved': 40,
  'jm-task.library_applied': 4,
  'jm-task.archive_snapshots': 1,
  'jm-task.archive_segments': 2,
  'jm-task.output_references': 4,
  'jm-task.finished_file_references': 4,
  'jm-output.outputs': 3,
  'jm-output.media_files': 3,
  'script-video.projects': 1,
  'script-video.nodes': 12,
  'script-video.connections': 8,
  'script-video.rows': 4,
  'script-video.manifest_media': 4,
  'script-video.media_files': 5,
  'popost-zip.archives': 3,
  'popost-zip.members': 17,
  'popost-zip.media_members': 4,
  'popost-zip.segments': 4,
  'popost-zip.scenes': 6,
  'popost-zip.pages': 2,
  'popost-zip.assets': 0,
  'popost-zip.reviews': 0,
  'popost-media.media_files': 5,
  'remake-zip.archives': 4,
  'remake-zip.members': 44,
  'remake-zip.media_members': 18,
  'remake-zip.segments': 10,
  'remake-zip.shots': 10,
  'remake-zip.review_fields': 43,
  'remake-zip.review_flagged': 2,
  'remake-media.media_files': 7,
}

function metricTotals(units: readonly { kind: string; metrics: Readonly<Record<string, number>> }[]) {
  const totals: Record<string, number> = {}
  for (const unit of units) {
    for (const [key, value] of Object.entries(unit.metrics)) {
      const metric = `${unit.kind}.${key}`
      totals[metric] = (totals[metric] ?? 0) + value
    }
  }
  return totals
}

function assertMetrics(first: MigrationReport) {
  const totals = metricTotals(first.units)
  for (const [metric, expected] of Object.entries(expectedMetrics)) {
    assert.equal(totals[metric], expected, metric)
  }
  assert.equal(
    totals['jm-task.media_files_preserved']! +
      totals['jm-library.library_assets']! +
      totals['jm-output.media_files']!,
    49,
  )

  const missingByKind = Object.fromEntries(
    [...new Set(first.units.map((unit) => unit.kind))].map((kind) => [
      kind,
      first.units
        .filter((unit) => unit.kind === kind)
        .reduce((total, unit) => total + unit.missingReferenceDigests.length, 0),
    ]),
  )
  assert.equal(missingByKind['ic-sqlite'], 10)
  assert.ok(Object.entries(missingByKind).every(([kind, count]) => kind === 'ic-sqlite' || count === 0))
}

function assertMappings(first: MigrationReport) {
  const createdKinds = new Map<string, number>()
  for (const mapping of first.mappings) {
    if (mapping.status !== 'created') continue
    createdKinds.set(mapping.targetKind, (createdKinds.get(mapping.targetKind) ?? 0) + 1)
  }
  assert.equal(createdKinds.get('canvas_project'), 9)
  assert.equal(createdKinds.get('book'), 5)
  assert.equal(createdKinds.get('jm_task'), 17)
  assert.equal(createdKinds.get('jm_editor_draft'), 7)
  assert.equal(createdKinds.get('jm_library'), 3)
  assert.equal(createdKinds.get('jm_library_asset'), 6)
  assert.equal(createdKinds.get('script_video_copy'), 1)
  assert.equal(createdKinds.get('prompt'), 1)
  assert.equal(createdKinds.has('workflow'), false)
  assert.equal(createdKinds.get('cy_job_candidate') ?? 0, 0)
  assert.equal(createdKinds.get('cy_studio_project_candidate') ?? 0, 0)
  assert.ok(
    first.mappings.some(
      (mapping) => mapping.targetKind === 'cy_job_candidate' && mapping.status === 'candidate',
    ),
  )
  assert.ok(
    first.mappings.some(
      (mapping) => mapping.targetKind === 'cy_studio_project_candidate' && mapping.status === 'candidate',
    ),
  )
  assert.ok(first.checks.some((check) => check.id === 'target_books' && check.actual === 5))
}

export function historyIds(report: MigrationReport) {
  const records = report.mappings.filter((m) => m.targetKind === 'ic_workflow_history')
  assert.equal(records.length, 3)
  assert.ok(records.every((m) => m.status === 'retained' && m.sourceKind === 'ic-sqlite'))
  const ids = records.map((m) => m.targetId).sort()
  assert.equal(new Set(ids).size, 3)
  assert.equal(report.summary.targetsCreated + ids.length, 52)
  assert.equal(report.summary.targetsRetained - ids.length, 52)
  assert.ok(!report.mappings.some((m) => m.targetKind === 'workflow'))
  return ids
}

export function assertFirstImport(first: MigrationReport, root: string) {
  assert.deepEqual(first.summary, {
    files: 967,
    bytes: first.summary.bytes,
    units: 78,
    mapped: 45,
    rawPreserved: 921,
    duplicates: 1,
    rejected: 0,
    credentialsExcluded: 0,
    targetsCreated: 49,
    targetsRetained: 55,
    missingReferences: 10,
  })
  assert.equal(first.failures.length, 0)
  assert.ok(first.checks.every((check) => check.status === 'passed'))
  assert.equal(first.thisRun.files, 967)
  assert.equal(first.thisRun.mapped, 45)
  assert.equal(first.thisRun.rawPreserved, 921)
  assert.equal(first.thisRun.duplicates, 1)
  assert.equal(first.thisRun.targetsCreated, 49)
  assert.equal(first.thisRun.targetsCreated + historyIds(first).length, 52)
  assert.equal(first.thisRun.targetsReused, 0)
  assert.equal(first.thisRun.targetsCandidate, 51)
  assert.equal(first.retainedOriginals.length, 922)
  const serialized = JSON.stringify(first)
  assert.ok(!serialized.includes(root))
  assert.equal(first.privacy.contentIncluded, false)
  assert.equal(first.privacy.absolutePathsIncluded, false)
  assert.equal(first.privacy.credentialValuesIncluded, false)

  assertMetrics(first)
  assertMappings(first)
}

export function holdRows(objectStoreDir: string) {
  const db = new DatabaseSync(join(objectStoreDir, 'object-store.sqlite'), {
    readOnly: true,
  })
  try {
    return db.prepare('SELECT * FROM [holds] ORDER BY version_id, holder_id').all()
  } finally {
    db.close()
  }
}

function assertTargetCounts(
  rollback: NonNullable<MigrationReport['rollback']>,
  edited: boolean,
  tasks: readonly { libraryId: string | null }[],
) {
  const removed = rollback.targets.filter((target) => target.status === 'removed')
  const libraries = rollback.targets.filter((target) => target.kind === 'jm_library')
  assert.equal(libraries.length, 3)
  for (const library of libraries) {
    assert.equal(library.status, 'retained')
    assert.ok(library.reasonCodes.includes('JM_LIBRARY_NO_ATOMIC_DELETE'))
  }
  for (const task of tasks) {
    if (task.libraryId)
      assert.ok(
        rollback.targets
          .find((row) => row.id === task.libraryId)
          ?.reasonCodes.includes('JM_LIBRARY_HAS_TASK_REFERENCES'),
      )
  }
  if (edited) {
    // 一幅画布、提示词和素材库已改，另一个库已设为默认。仅余八幅画布可移除。
    assert.equal(rollback.removed, 8)
    assert.equal(rollback.retained, 41)
    assert.deepEqual(
      removed.map((row) => row.kind),
      Array<string>(8).fill('canvas_project'),
    )
  } else {
    // 原件未改，四条任务关联仍有效，十笔移除只能是九幅画布和一条提示词。
    assert.equal(rollback.removed, 10)
    assert.equal(rollback.retained, 39)
    assert.deepEqual(removed.map((row) => row.kind).sort(), [
      ...Array<string>(9).fill('canvas_project'),
      'prompt',
    ])
  }
  assert.equal(rollback.targets.filter((row) => row.status === 'retained').length, rollback.retained)
}

export function assertRollbackReport(
  rolledBack: MigrationReport,
  edits: null | {
    defaultId: string
    modifiedCanvasId: string
    removedCanvasId: string
    createdPromptId: string
    createdLibraryId: string
  },
  holdsAfterFirst: number,
  tasks: readonly { libraryId: string | null }[],
) {
  assert.equal(rolledBack.command, 'rollback')
  const { rollback } = rolledBack
  assert.ok(rollback)
  assertTargetCounts(rollback, edits !== null, tasks)
  // 三份只读历史档案独立于可回滚的业务写入，仍须逐件保留。
  assert.equal(rollback.retained + historyIds(rolledBack).length, edits ? 44 : 42)
  assert.equal(rollback.releasedObjects, 0)
  assert.equal(rollback.retainedHolds, holdsAfterFirst)
  assert.ok(
    rollback.targets.some(
      (target) =>
        target.kind === 'book' &&
        target.status === 'retained' &&
        target.reasonCodes.includes('TARGET_POLICY_RETAINED'),
    ),
  )
  if (edits) {
    assert.ok(
      rollback.targets
        .find((row) => row.id === edits.defaultId)
        ?.reasonCodes.includes('JM_LIBRARY_IS_DEFAULT'),
    )
    for (const [kind, id] of [
      ['canvas_project', edits.modifiedCanvasId],
      ['prompt', edits.createdPromptId],
      ['jm_library', edits.createdLibraryId],
    ] as const) {
      assert.equal(
        rollback.targets.find((target) => target.kind === kind && target.id === id)?.reasonCodes[0],
        'TARGET_MODIFIED_AFTER_MIGRATION',
      )
    }
    assert.equal(
      rollback.targets.find(
        (target) => target.kind === 'canvas_project' && target.id === edits.removedCanvasId,
      )?.status,
      'removed',
    )
  }
  assert.equal(rolledBack.checks.find((check) => check.id === 'rollback_objects_released')?.status, 'skipped')
  assert.equal(rolledBack.checks.find((check) => check.id === 'rollback_holds_preserved')?.status, 'passed')
}
