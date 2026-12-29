import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { databaseAdminUrl, provisionTestSpace, summarizeSpace, syntheticBatch } from '@optisensus/database'
import { startTestPostgres } from '../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../infrastructure/database/support/passwords.mts'
const { connectAssetStore } = (await import(
  new URL('../dist/asset-store.js', import.meta.url).href
)) as typeof import('../src/asset-store.ts')
const { connectBookStore } = (await import(
  new URL('../dist/book-store.js', import.meta.url).href
)) as typeof import('../src/book-store.ts')
const { connectCanvasStore } = (await import(
  new URL('../dist/canvas-store.js', import.meta.url).href
)) as typeof import('../src/canvas-store.ts')
const { connectJmStore } = (await import(
  new URL('../dist/jm-store.js', import.meta.url).href
)) as typeof import('../src/jm-store.ts')
const { LocalObjectStorePlatform, MigrationLedger, runOriginalMigration } = (await import(
  new URL('../dist/original-migration/index.js', import.meta.url).href
)) as typeof import('../src/original-migration/index.ts')
const { connectPopostStore } = (await import(
  new URL('../dist/popost/store.js', import.meta.url).href
)) as typeof import('../src/popost/store.ts')
const { connectPromptStore } = (await import(
  new URL('../dist/prompt-store.js', import.meta.url).href
)) as typeof import('../src/prompt-store.ts')
const { connectScriptVideoStore } = (await import(
  new URL('../dist/script-video/store.js', import.meta.url).href
)) as typeof import('../src/script-video/store.ts')
const { connectWorkflowStore } = (await import(
  new URL('../dist/workflow-store.js', import.meta.url).href
)) as typeof import('../src/workflow-store.ts')
import { syntheticDatabaseName } from './support/identity-http-fixtures.mts'
import { createOriginalMigrationFixture } from './original-migration-fixtures.mts'
import type { LocalObjectStorePlatform as LocalObjectStorePlatformType } from '../src/original-migration/index.ts'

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

async function businessRowDigests(adminUrl: string, database: string): Promise<Record<string, string>> {
  const summary = await summarizeSpace(adminUrl, database)
  return Object.fromEntries(
    Object.entries(summary.tables).map(([key, value]) => [key, `${value.count}:${value.digest}`]),
  )
}

test('合成矩阵隔离导入、幂等、回滚与隐私报告', { timeout: 180_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'optisensus-original-migration-integration-'))
  const fixture = await createOriginalMigrationFixture(join(root, 'source'))
  const cache = join(root, 'cache')
  const sourceZip = join(fixture, 'ic/standard-01.zip')
  const originalZip = await readFile(sourceZip)
  const container = await startTestPostgres()
  let platform: LocalObjectStorePlatformType | undefined
  const stores: { disconnect: () => Promise<unknown> }[] = []
  try {
    const space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: syntheticDatabaseName(),
      passwords: createRolePasswords(),
      batch: syntheticBatch('origdatamigration'),
    })
    const env = space.runtimeEnv
    const canvas = await connectCanvasStore(env.OPTISENSUS_CANVAS_DATABASE_URL!)
    const asset = await connectAssetStore(env.OPTISENSUS_ASSETS_DATABASE_URL!)
    const books = await connectBookStore(env.OPTISENSUS_BOOKS_DATABASE_URL!)
    const jm = await connectJmStore(env.OPTISENSUS_JM_DATABASE_URL!, env.OPTISENSUS_ASSETS_DATABASE_URL!)
    const workflows = await connectWorkflowStore(env.OPTISENSUS_WORKFLOWS_DATABASE_URL!)
    const prompts = await connectPromptStore(env.OPTISENSUS_CANVAS_DATABASE_URL!)
    const scriptVideo = await connectScriptVideoStore(env.OPTISENSUS_PROJECT_DATABASE_URL!)
    const popost = await connectPopostStore(env.OPTISENSUS_PROJECT_DATABASE_URL!)
    stores.push(canvas, asset, books, jm, workflows, prompts, scriptVideo, popost)
    platform = new LocalObjectStorePlatform(join(cache, 'object-store'))
    const deps = { platform, canvas, asset, books, jm, workflows, prompts, scriptVideo, popost }
    const request = {
      sources: [fixture],
      scope: {
        workspaceId: 'ws-original-integration',
        ownerNamespace: 'ns-original-integration-ic',
        ownerNamespaces: {
          ic: 'ns-original-integration-ic',
          cy: 'ns-original-integration-cy',
          jm: 'ns-original-integration-jm',
        },
        userId: 'user-original-integration',
      },
      paths: {
        ledgerFile: join(cache, 'migration-ledger.sqlite'),
        artifactsDir: join(cache, 'artifacts'),
        objectStoreDir: join(cache, 'object-store'),
      },
    }

    const first = await runOriginalMigration('apply', request, deps)
    assert.deepEqual(first.summary, {
      files: 967,
      bytes: first.summary.bytes,
      units: 78,
      mapped: 45,
      rawPreserved: 921,
      duplicates: 1,
      rejected: 0,
      credentialsExcluded: 0,
      targetsCreated: 52,
      targetsRetained: 52,
      missingReferences: 10,
    })
    assert.equal(first.failures.length, 0)
    assert.ok(first.checks.every((check) => check.status === 'passed'))
    assert.equal(first.thisRun.files, 967)
    assert.equal(first.thisRun.mapped, 45)
    assert.equal(first.thisRun.rawPreserved, 921)
    assert.equal(first.thisRun.duplicates, 1)
    assert.equal(first.thisRun.targetsCreated, 52)
    assert.equal(first.thisRun.targetsReused, 0)
    assert.equal(first.thisRun.targetsCandidate, 51)
    assert.equal(first.retainedOriginals.length, 922)
    const adminUrl = databaseAdminUrl(container.adminUrl, space.database)
    const rowsAfterFirst = await businessRowDigests(adminUrl, space.database)
    const serialized = JSON.stringify(first)
    assert.ok(!serialized.includes(root))
    assert.equal(first.privacy.contentIncluded, false)
    assert.equal(first.privacy.absolutePathsIncluded, false)
    assert.equal(first.privacy.credentialValuesIncluded, false)

    const totals = metricTotals(first.units)
    assert.equal(totals['ic-zip.archives'], 8)
    assert.equal(totals['ic-zip.projects'], 8)
    assert.equal(totals['ic-zip.media'], 32)
    assert.equal(totals['ic-zip.nodes'], 46)
    assert.equal(totals['ic-zip.connections'], 21)
    assert.equal(totals['ic-zip.missing_media'], 0)
    assert.equal(totals['ic-sqlite.canvas_rows'], 6)
    assert.equal(totals['ic-sqlite.canvas_valid'], 5)
    assert.equal(totals['ic-sqlite.canvas_empty_or_deleted'], 1)
    assert.equal(totals['ic-sqlite.nodes'], 28)
    assert.equal(totals['ic-sqlite.connections'], 12)
    assert.equal(totals['ic-sqlite.missing_reference_keys'], 10)
    assert.equal(totals['ic-sqlite.workflows_mapped'], 3)
    assert.equal(totals['ic-sqlite.prompts_mapped'], 1)
    assert.equal(totals['ic-sqlite.asset_entries'], 8)
    assert.equal(totals['cy-book-dir.books'], 5)
    assert.equal(totals['cy-book-dir.pages'], 27)
    assert.equal(totals['cy-book-dir.ideas'], 6)
    assert.equal(totals['cy-book-dir.drafts'], 2)
    assert.equal(totals['cy-book-dir.assets'], 2)
    assert.equal(totals['cy-book-dir.render_files'], 60)
    assert.equal(totals['cy-studio-project.studio_projects'], 8)
    assert.equal(totals['cy-studio-project.files'], 137)
    assert.equal(totals['cy-studio-project.media_files'], 43)
    assert.equal(totals['cy-studio-project.source_code_files'], 54)
    assert.equal(totals['cy-studio-project.beats'], 10)
    assert.equal(totals['cy-studio-project.clips'], 4)
    assert.equal(totals['cy-studio-project.captions'], 15)
    assert.equal(totals['cy-studio-project.assets'], 1)
    assert.equal(totals['cy-studio-project.exports'], 1)
    assert.equal(totals['cy-job.jobs'], 11)
    assert.equal(totals['cy-job.files'], 570)
    assert.equal(totals['cy-job.media_files'], 142)
    assert.equal(totals['cy-job.source_code_files'], 256)
    assert.equal(totals['cy-job.transcripts'], 15)
    assert.equal(totals['cy-job.book_sound'], 6)
    assert.equal(totals['cy-job.book_sources'], 6)
    assert.equal(totals['cy-job.edl'], 4)
    assert.equal(totals['cy-job.plans'], 26)
    assert.equal(totals['cy-job.final_outputs'], 24)
    assert.equal(totals['cy-job.editor_projects'], 0)
    assert.equal(totals['jm-library.libraries'], 3)
    assert.equal(totals['jm-library.library_assets'], 6)
    assert.equal(totals['jm-library.missing_assets'], 0)
    assert.equal(totals['jm-task.task_snapshots'], 19)
    assert.equal(totals['jm-task.tasks'], 17)
    assert.equal(totals['jm-task.segments'], 28)
    assert.equal(totals['jm-task.completed_snapshots'], 3)
    assert.equal(totals['jm-task.draft_snapshots'], 16)
    assert.equal(totals['jm-task.drafts_mapped'], 8)
    assert.equal(totals['jm-task.media_files_preserved'], 40)
    assert.equal(totals['jm-task.library_applied'], 4)
    assert.equal(totals['jm-task.archive_snapshots'], 1)
    assert.equal(totals['jm-task.archive_segments'], 2)
    assert.equal(totals['jm-task.output_references'], 4)
    assert.equal(totals['jm-task.finished_file_references'], 4)
    assert.equal(totals['jm-output.outputs'], 3)
    assert.equal(totals['jm-output.media_files'], 3)
    assert.equal(totals['script-video.projects'], 1)
    assert.equal(totals['script-video.nodes'], 12)
    assert.equal(totals['script-video.connections'], 8)
    assert.equal(totals['script-video.rows'], 4)
    assert.equal(totals['script-video.manifest_media'], 4)
    assert.equal(totals['script-video.media_files'], 5)
    assert.equal(totals['popost-zip.archives'], 3)
    assert.equal(totals['popost-zip.members'], 17)
    assert.equal(totals['popost-zip.media_members'], 4)
    assert.equal(totals['popost-zip.segments'], 4)
    assert.equal(totals['popost-zip.scenes'], 6)
    assert.equal(totals['popost-zip.pages'], 2)
    assert.equal(totals['popost-zip.assets'], 0)
    assert.equal(totals['popost-zip.reviews'], 0)
    assert.equal(totals['popost-media.media_files'], 5)
    assert.equal(totals['remake-zip.archives'], 4)
    assert.equal(totals['remake-zip.members'], 44)
    assert.equal(totals['remake-zip.media_members'], 18)
    assert.equal(totals['remake-zip.segments'], 10)
    assert.equal(totals['remake-zip.shots'], 10)
    assert.equal(totals['remake-zip.review_fields'], 43)
    assert.equal(totals['remake-zip.review_flagged'], 2)
    assert.equal(totals['remake-media.media_files'], 7)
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
    assert.equal(createdKinds.get('workflow'), 3)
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

    const bookMappings = first.mappings.filter(
      (mapping) => mapping.targetKind === 'book' && mapping.status === 'created',
    )
    let bookPages = 0
    for (const mapping of bookMappings) {
      const detail = await books.detail(
        {
          workspaceId: request.scope.workspaceId,
          ownerNamespace: request.scope.ownerNamespaces.cy,
          workbench: 'cy',
        },
        mapping.targetId,
      )
      assert.ok(detail !== null)
      bookPages += detail.book.pageCount
    }
    assert.equal(bookPages, 27)

    const jmTaskIds = first.mappings
      .filter((mapping) => mapping.targetKind === 'jm_task')
      .map((mapping) => mapping.targetId)
    const loadJmTasks = async () => {
      const tasks = []
      for (const taskId of jmTaskIds) {
        const task = await jm.taskByIdInWorkspace(taskId, {
          workspaceId: request.scope.workspaceId,
          ownerNamespace: request.scope.ownerNamespaces.jm,
          workbench: 'jm',
        })
        assert.ok(task)
        tasks.push(task)
      }
      return tasks
    }
    const tasksAfterFirst = await loadJmTasks()
    assert.equal(tasksAfterFirst.length, 17)
    const appliedTasks = tasksAfterFirst.filter((task) => task.libraryId !== null)
    assert.equal(appliedTasks.length, 4)
    assert.ok(
      appliedTasks.every(
        (task) => task.materialRevision !== null && /^[a-f0-9]{16}$/u.test(task.materialRevision),
      ),
    )
    const versionsAfterFirst = platform.versionCount()
    const holdsAfterFirst = platform.holdCount()
    const batchHoldsAfterFirst = platform.batchHoldCount(first.batchId)
    assert.ok(holdsAfterFirst > 0)
    assert.equal(batchHoldsAfterFirst, holdsAfterFirst)

    const second = await runOriginalMigration('apply', request, deps)
    assert.equal(second.summary.files, 967)
    assert.equal(second.summary.mapped, 45)
    assert.equal(second.summary.targetsCreated, 52)
    assert.equal(second.summary.targetsRetained, 52)
    assert.equal(second.thisRun.targetsCreated, 0)
    assert.equal(second.thisRun.targetsReused, 52)
    assert.equal(second.thisRun.targetsCandidate, 51)
    assert.equal(second.failures.length, 0)
    assert.equal(platform.versionCount(), versionsAfterFirst)
    assert.equal(platform.holdCount(), holdsAfterFirst)
    assert.deepEqual(await businessRowDigests(adminUrl, space.database), rowsAfterFirst)
    const tasksAfterSecond = await loadJmTasks()
    assert.equal(tasksAfterSecond.length, 17)
    assert.deepEqual(tasksAfterSecond, tasksAfterFirst)

    const verified = await runOriginalMigration('verify', request, deps)
    assert.equal(verified.command, 'verify')
    assert.equal(verified.summary.targetsCreated, 52)
    assert.equal(verified.summary.targetsRetained, 52)
    assert.equal(verified.thisRun.targetsCreated, 0)
    assert.equal(verified.thisRun.targetsReused, 0)
    assert.equal(verified.thisRun.targetsCandidate, 0)
    assert.equal(verified.failures.length, 0)
    assert.ok(verified.checks.every((check) => check.status === 'passed'))
    assert.equal(platform.holdCount(), holdsAfterFirst)
    assert.deepEqual(await businessRowDigests(adminUrl, space.database), rowsAfterFirst)

    const canvasScope = {
      workspaceId: request.scope.workspaceId,
      ownerNamespace: request.scope.ownerNamespaces.ic,
      workbench: 'ic' as const,
    }
    const promptScope = { ...canvasScope, canManage: true }
    const jmScope = {
      workspaceId: request.scope.workspaceId,
      ownerNamespace: request.scope.ownerNamespaces.jm,
      workbench: 'jm' as const,
    }
    const createdCanvasIds = verified.mappings
      .filter((mapping) => mapping.targetKind === 'canvas_project' && mapping.status === 'created')
      .map((mapping) => mapping.targetId)
    const modifiedCanvasId = createdCanvasIds[0]!
    const removedCanvasId = createdCanvasIds[1]!
    const canvasBefore = await canvas.open({ scope: canvasScope, projectId: modifiedCanvasId })
    const modifiedCanvas = await canvas.rename({
      scope: canvasScope,
      projectId: modifiedCanvasId,
      expectedVersion: canvasBefore.version,
      name: 'user-edited-canvas',
    })
    const createdPromptId = verified.mappings.find(
      (mapping) => mapping.targetKind === 'prompt' && mapping.status === 'created',
    )!.targetId
    const promptBefore = await prompts.getPrompt({ scope: promptScope, promptId: createdPromptId })
    const modifiedPrompt = await prompts.updatePrompt({
      scope: promptScope,
      promptId: createdPromptId,
      expectedVersion: promptBefore.version,
      changes: { title: 'user-edited-prompt' },
    })
    const createdLibraryId = verified.mappings.find(
      (mapping) => mapping.targetKind === 'jm_library' && mapping.status === 'created',
    )!.targetId
    const modifiedLibrary = await jm.renameLibrary(
      createdLibraryId,
      'user-edited-library',
      jmScope,
      new Date(),
    )
    const evidenceLedger = new MigrationLedger(request.paths.ledgerFile)
    try {
      const evidence = evidenceLedger.listTargetEvidence(first.batchId)
      assert.equal(evidence.length, 13)
      for (const [targetKind, targetId] of [
        ['canvas_project', modifiedCanvasId],
        ['prompt', createdPromptId],
        ['jm_library', createdLibraryId],
      ] as const) {
        assert.ok(evidence.some((item) => item.targetKind === targetKind && item.targetId === targetId))
      }
    } finally {
      evidenceLedger.close()
    }

    const rolledBack = await runOriginalMigration('rollback', request, deps)
    assert.equal(rolledBack.command, 'rollback')
    assert.equal(rolledBack.rollback?.removed, 10)
    assert.equal(rolledBack.rollback?.retained, 42)
    assert.equal(rolledBack.rollback?.releasedObjects, 0)
    assert.equal(rolledBack.rollback?.retainedHolds, holdsAfterFirst)
    assert.equal(platform.holdCount(), holdsAfterFirst)
    assert.equal(platform.batchHoldCount(first.batchId), holdsAfterFirst)
    assert.ok(
      rolledBack.rollback?.targets.some(
        (target) =>
          target.kind === 'book' &&
          target.status === 'retained' &&
          target.reasonCodes.includes('TARGET_POLICY_RETAINED'),
      ),
    )
    assert.equal(
      rolledBack.rollback?.targets.find(
        (target) => target.kind === 'canvas_project' && target.id === modifiedCanvasId,
      )?.reasonCodes[0],
      'TARGET_MODIFIED_AFTER_MIGRATION',
    )
    assert.equal(
      rolledBack.rollback?.targets.find((target) => target.kind === 'prompt' && target.id === createdPromptId)
        ?.reasonCodes[0],
      'TARGET_MODIFIED_AFTER_MIGRATION',
    )
    assert.equal(
      rolledBack.rollback?.targets.find(
        (target) => target.kind === 'jm_library' && target.id === createdLibraryId,
      )?.reasonCodes[0],
      'TARGET_MODIFIED_AFTER_MIGRATION',
    )
    assert.equal(
      rolledBack.rollback?.targets.find(
        (target) => target.kind === 'canvas_project' && target.id === removedCanvasId,
      )?.status,
      'removed',
    )
    assert.equal(
      rolledBack.checks.find((check) => check.id === 'rollback_objects_released')?.status,
      'skipped',
    )
    assert.equal(rolledBack.checks.find((check) => check.id === 'rollback_holds_preserved')?.status, 'passed')
    const canvasAfter = await canvas.open({ scope: canvasScope, projectId: modifiedCanvasId })
    assert.equal(canvasAfter.name, modifiedCanvas.name)
    assert.equal(canvasAfter.version, modifiedCanvas.version)
    const promptAfter = await prompts.getPrompt({ scope: promptScope, promptId: createdPromptId })
    assert.equal(promptAfter.title, modifiedPrompt.title)
    assert.equal(promptAfter.version, modifiedPrompt.version)
    const libraryAfter = await jm.libraryById(createdLibraryId, jmScope)
    assert.equal(libraryAfter?.name, modifiedLibrary.name)
    assert.equal(libraryAfter?.status, 'active')
    await assert.rejects(canvas.open({ scope: canvasScope, projectId: removedCanvasId }))
    assert.deepEqual(await loadJmTasks(), tasksAfterFirst)
    assert.deepEqual(await readFile(sourceZip), originalZip)
    const ledger = new MigrationLedger(request.paths.ledgerFile)
    try {
      assert.equal(ledger.getBatch(first.batchId)?.status, 'rolled_back')
    } finally {
      ledger.close()
    }
  } finally {
    await Promise.allSettled(stores.map((store) => store.disconnect()))
    platform?.close()
    await container.stop().catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
})
