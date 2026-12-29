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
import { syntheticDatabaseName } from './support/identity-http-fixtures.mts'
import { createOriginalMigrationFixture } from './original-migration-fixtures.mts'
import type { LocalObjectStorePlatform as LocalObjectStorePlatformType } from '../src/original-migration/index.ts'

import type { MigrationReport } from '../src/original-migration/index.ts'
import {
  assertFirstImport,
  assertRollbackReport,
  holdRows,
  historyIds,
} from './support/original-migration-report.mts'

async function businessRowDigests(adminUrl: string, database: string): Promise<Record<string, string>> {
  const summary = await summarizeSpace(adminUrl, database)
  return Object.fromEntries(
    Object.entries(summary.tables).map(([key, value]) => [key, `${value.count}:${value.digest}`]),
  )
}

async function connectStores(env: Awaited<ReturnType<typeof provisionTestSpace>>['runtimeEnv']) {
  const canvas = await connectCanvasStore(env.OPTISENSUS_CANVAS_DATABASE_URL!)
  const asset = await connectAssetStore(env.OPTISENSUS_ASSETS_DATABASE_URL!)
  const books = await connectBookStore(env.OPTISENSUS_BOOKS_DATABASE_URL!)
  const jm = await connectJmStore(env.OPTISENSUS_JM_DATABASE_URL!, env.OPTISENSUS_ASSETS_DATABASE_URL!)
  const prompts = await connectPromptStore(env.OPTISENSUS_CANVAS_DATABASE_URL!)
  const scriptVideo = await connectScriptVideoStore(env.OPTISENSUS_PROJECT_DATABASE_URL!)
  const popost = await connectPopostStore(env.OPTISENSUS_PROJECT_DATABASE_URL!)
  return { canvas, asset, books, jm, prompts, scriptVideo, popost }
}

function migrationRequest(fixture: string, cache: string) {
  return {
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
}

type Scenario = {
  request: ReturnType<typeof migrationRequest>
  deps: Awaited<ReturnType<typeof connectStores>> & { platform: LocalObjectStorePlatformType }
}

async function assertBooks(first: MigrationReport, { request, deps: { books } }: Scenario) {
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
}

async function checkTasks(first: MigrationReport, { request, deps: { jm } }: Scenario) {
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
  return { loadJmTasks, tasksAfterFirst }
}

async function checkRepeatAndVerify(
  scenario: Scenario,
  first: MigrationReport,
  readRows: () => ReturnType<typeof businessRowDigests>,
) {
  const { request, deps } = scenario
  const { platform } = deps
  const rowsAfterFirst = await readRows()
  await assertBooks(first, scenario)
  const { loadJmTasks, tasksAfterFirst } = await checkTasks(first, scenario)
  const versionsAfterFirst = platform.versionCount()
  const holdsAfterFirst = platform.holdCount()
  const batchHoldsAfterFirst = platform.batchHoldCount(first.batchId)
  assert.ok(holdsAfterFirst > 0)
  assert.equal(batchHoldsAfterFirst, holdsAfterFirst)

  const second = await runOriginalMigration('apply', request, deps)
  assert.equal(second.summary.files, 967)
  assert.equal(second.summary.mapped, 45)
  assert.deepEqual(second.summary, first.summary)
  assert.deepEqual(historyIds(second), historyIds(first))
  assert.equal(second.thisRun.targetsCreated, 0)
  assert.equal(second.thisRun.targetsReused, 49)
  assert.equal(second.thisRun.targetsReused + historyIds(second).length, 52)
  assert.equal(second.thisRun.targetsCandidate, 51)
  assert.equal(second.failures.length, 0)
  assert.equal(platform.versionCount(), versionsAfterFirst)
  assert.equal(platform.holdCount(), holdsAfterFirst)
  assert.deepEqual(await readRows(), rowsAfterFirst)
  const tasksAfterSecond = await loadJmTasks()
  assert.equal(tasksAfterSecond.length, 17)
  assert.deepEqual(tasksAfterSecond, tasksAfterFirst)

  const verified = await runOriginalMigration('verify', request, deps)
  assert.equal(verified.command, 'verify')
  assert.deepEqual(verified.summary, first.summary)
  assert.deepEqual(historyIds(verified), historyIds(first))
  assert.equal(verified.checks.find((c) => c.id === 'ic_workflow_history')?.actual, 3)
  assert.equal(verified.thisRun.targetsCreated, 0)
  assert.equal(verified.thisRun.targetsReused, 0)
  assert.equal(verified.thisRun.targetsCandidate, 0)
  assert.equal(verified.failures.length, 0)
  assert.ok(verified.checks.every((check) => check.status === 'passed'))
  assert.equal(platform.holdCount(), holdsAfterFirst)
  assert.deepEqual(await readRows(), rowsAfterFirst)

  return { verified, loadJmTasks, tasksAfterFirst, holdsAfterFirst, readRows }
}

async function editTargets(verified: MigrationReport, { request, deps: { canvas, prompts, jm } }: Scenario) {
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
  const defaultId = verified.mappings.find(
    (row) => row.targetKind === 'jm_library' && row.targetId !== createdLibraryId,
  )!.targetId
  await jm.setDefaultLibrary(jmScope, defaultId, new Date())
  const modifiedLibrary = await jm.renameLibrary(createdLibraryId, 'user-edited-library', jmScope, new Date())
  return {
    canvasScope,
    promptScope,
    jmScope,
    modifiedCanvasId,
    removedCanvasId,
    createdPromptId,
    createdLibraryId,
    modifiedCanvas,
    modifiedPrompt,
    modifiedLibrary,
    defaultId,
  }
}

type Edits = Awaited<ReturnType<typeof editTargets>>

function assertEvidence(
  first: MigrationReport,
  request: Scenario['request'],
  { modifiedCanvasId, createdPromptId, createdLibraryId }: Edits,
) {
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
}

async function assertEditsPreserved({ canvas, prompts, jm }: Scenario['deps'], edits: Edits) {
  const {
    canvasScope,
    promptScope,
    jmScope,
    modifiedCanvasId,
    removedCanvasId,
    createdPromptId,
    createdLibraryId,
    modifiedCanvas,
    modifiedPrompt,
    modifiedLibrary,
  } = edits
  assert.equal((await jm.settingsFor(jmScope))?.defaultLibraryId, edits.defaultId)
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
}

type Previous = Awaited<ReturnType<typeof checkRepeatAndVerify>>

async function jmState(scenario: Scenario, previous: Previous) {
  const {
    request,
    deps: { jm },
  } = scenario
  const scope = {
    workspaceId: request.scope.workspaceId,
    ownerNamespace: request.scope.ownerNamespaces.jm,
    workbench: 'jm' as const,
  }
  const tasks = await previous.loadJmTasks()
  assert.deepEqual(tasks, previous.tasksAfterFirst)
  const linked = tasks.filter((t) => t.libraryId !== null)
  assert.equal(linked.length, 4)
  const ids = new Set(linked.map((t) => t.libraryId))
  assert.equal(ids.size, 2)
  const libraryIds = previous.verified.mappings
    .filter((row) => row.targetKind === 'jm_library')
    .map((row) => row.targetId)
  assert.equal(libraryIds.length, 3)
  for (const id of libraryIds) assert.equal((await jm.libraryById(id, scope))?.status, 'active')
  for (const task of linked) {
    assert.ok(libraryIds.includes(task.libraryId!))
    const media = await jm.taskMediaFor(task.id, { ...scope, projectId: task.projectId })
    assert.deepEqual(media.map((m) => m.role).sort(), ['person', 'voice'])
    for (const item of media) {
      assert.equal(item.sourceLibraryId, task.libraryId)
      const asset = await jm.assetFor(task.libraryId!, item.role, scope)
      assert.equal(item.platformVersionId, asset?.platformVersionId)
      assert.equal(item.sha256, asset?.sha256)
    }
  }
  const rows = Object.entries(await previous.readRows()).filter(([key]) => key.startsWith('business.jm_'))
  assert.ok(rows.some(([key]) => key === 'business.jm_library_settings'))
  return { rows, holds: holdRows(request.paths.objectStoreDir) }
}

async function checkRollback(
  scenario: Scenario,
  first: MigrationReport,
  previous: Previous,
  edited: boolean,
) {
  const { request, deps } = scenario
  const { platform } = deps
  const { verified, holdsAfterFirst, tasksAfterFirst } = previous
  const edits = edited ? await editTargets(verified, scenario) : null
  if (edits) assertEvidence(first, request, edits)
  const before = await jmState(scenario, previous)
  assert.equal(before.holds.length, holdsAfterFirst)
  let prior: MigrationReport['rollback']
  for (let pass = 0; pass < 2; pass++) {
    const rolledBack = await runOriginalMigration('rollback', request, deps)
    assert.deepEqual(await jmState(scenario, previous), before)
    assertRollbackReport(rolledBack, edits, holdsAfterFirst, tasksAfterFirst)
    assert.deepEqual(historyIds(rolledBack), historyIds(first))
    if (pass === 1) assert.deepEqual(rolledBack.rollback, prior)
    prior = rolledBack.rollback
    assert.equal(platform.holdCount(), holdsAfterFirst)
    assert.equal(platform.batchHoldCount(first.batchId), holdsAfterFirst)
    if (edits) await assertEditsPreserved(deps, edits)
  }
  const ledger = new MigrationLedger(request.paths.ledgerFile)
  try {
    assert.equal(ledger.getBatch(first.batchId)?.status, 'rolled_back')
  } finally {
    ledger.close()
  }
}

async function runMatrix(edited: boolean) {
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
    const connected = await connectStores(space.runtimeEnv)
    stores.push(...Object.values(connected))
    platform = new LocalObjectStorePlatform(join(cache, 'object-store'))
    const deps = { platform, ...connected }
    const request = migrationRequest(fixture, cache)
    const scenario = { request, deps }
    const first = await runOriginalMigration('apply', request, deps)
    assertFirstImport(first, root)
    const adminUrl = databaseAdminUrl(container.adminUrl, space.database)
    const previous = await checkRepeatAndVerify(scenario, first, () =>
      businessRowDigests(adminUrl, space.database),
    )
    await checkRollback(scenario, first, previous, edited)
    assert.deepEqual(await readFile(sourceZip), originalZip)
  } finally {
    await Promise.allSettled(stores.map((store) => store.disconnect()))
    platform?.close()
    await container.stop().catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
}
test('合成矩阵隔离导入、幂等、回滚与隐私报告', { timeout: 180_000 }, () => runMatrix(true))
test(
  '同一 967 文件矩阵无后改，仅移除 9 画布和 1 提示词，两次回滚保留全部 JM 关联',
  { timeout: 180_000 },
  () => runMatrix(false),
)
