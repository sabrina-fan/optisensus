import assert from 'node:assert/strict'
import { rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { databaseAdminUrl, provisionTestSpace, summarizeSpace, syntheticBatch } from '@optisensus/database'
import { startTestPostgres } from '../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../infrastructure/database/support/passwords.mts'
import { syntheticDatabaseName } from '../../../apps/api/test/support/identity-http-fixtures.mts'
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
const { LocalObjectStorePlatform, runOriginalMigration } = (await import(
  new URL('../dist/original-migration/index.js', import.meta.url).href
)) as typeof import('../src/original-migration/index.ts')

const root = process.cwd()
const runDir = resolve(root, '.cache/original-data-migration-1229/real-apply-v3')
const samples = resolve(root, '.cache/original-data-migration-1229/samples-v1')
async function businessRowDigests(adminUrl: string, database: string): Promise<Record<string, string>> {
  const summary = await summarizeSpace(adminUrl, database)
  return Object.fromEntries(
    Object.entries(summary.tables).map(([key, value]) => [key, `${value.count}:${value.digest}`]),
  )
}

await rm(runDir, { recursive: true, force: true })
const container = await startTestPostgres()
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
  const platform = new LocalObjectStorePlatform(resolve(runDir, 'object-store'))
  const jmDebug = {
    ...jm,
    applyLibraryToTask: async (input: Parameters<typeof jm.applyLibraryToTask>[0]) => {
      try {
        return await jm.applyLibraryToTask(input)
      } catch (error) {
        const e = error as {
          code?: string
          message?: string
          meta?: { modelName?: unknown; target?: unknown }
        }
        console.error('JM_APPLY_ERROR', e.code, e.meta?.modelName, e.meta?.target, e.message)
        throw error
      }
    },
  }
  const deps = { platform, canvas, asset, books, jm: jmDebug, workflows, prompts, scriptVideo, popost }
  const request = {
    sources: [samples],
    scope: {
      workspaceId: 'ws-migration-real',
      ownerNamespace: 'ns-migration-real',
      userId: 'user-migration-real',
    },
    paths: {
      ledgerFile: resolve(runDir, 'migration-ledger.sqlite'),
      artifactsDir: resolve(runDir, 'artifacts'),
      objectStoreDir: resolve(runDir, 'object-store'),
    },
  }
  const first = await runOriginalMigration('apply', request, deps)
  const adminUrl = databaseAdminUrl(container.adminUrl, space.database)
  const rowsAfterFirst = await businessRowDigests(adminUrl, space.database)
  const second = await runOriginalMigration('apply', request, deps)
  const rowsAfterSecond = await businessRowDigests(adminUrl, space.database)
  const verified = await runOriginalMigration('verify', request, deps)
  const rowsAfterVerify = await businessRowDigests(adminUrl, space.database)
  assert.equal(first.summary.targetsCreated, 52)
  assert.equal(first.thisRun.targetsCreated, 52)
  assert.equal(second.summary.targetsCreated, first.summary.targetsCreated)
  assert.equal(second.thisRun.targetsCreated, 0)
  assert.equal(verified.summary.targetsCreated, first.summary.targetsCreated)
  assert.equal(verified.thisRun.targetsCreated, 0)
  const rowsUnchangedAfterSecond = isDeepStrictEqual(rowsAfterSecond, rowsAfterFirst)
  const rowsUnchangedAfterVerify = isDeepStrictEqual(rowsAfterVerify, rowsAfterFirst)
  assert.equal(rowsUnchangedAfterSecond, true)
  assert.equal(rowsUnchangedAfterVerify, true)
  const totals: Record<string, number> = {}
  for (const unit of verified.units) {
    for (const [key, value] of Object.entries(unit.metrics))
      totals[`${unit.kind}.${key}`] = (totals[`${unit.kind}.${key}`] ?? 0) + value
  }
  await writeFile(resolve(runDir, 'report-first.json'), JSON.stringify(first, null, 2), { mode: 0o600 })
  await writeFile(resolve(runDir, 'report-second.json'), JSON.stringify(second, null, 2), { mode: 0o600 })
  await writeFile(resolve(runDir, 'report-verify.json'), JSON.stringify(verified, null, 2), { mode: 0o600 })
  console.log(
    JSON.stringify(
      {
        first: { batchCumulative: first.summary, thisRun: first.thisRun },
        second: { batchCumulative: second.summary, thisRun: second.thisRun },
        verified: { batchCumulative: verified.summary, thisRun: verified.thisRun },
        rowsUnchanged: rowsUnchangedAfterSecond && rowsUnchangedAfterVerify,
        rowTablesCompared: Object.keys(rowsAfterFirst).length,
        totals,
        checks: verified.checks.map((item) => [item.id, item.status, item.actual, item.expected]),
        failures: verified.failures.map((item) => item.code),
        unmapped: [...new Set(verified.units.flatMap((unit) => unit.unmappedFields))],
        missingByKind: Object.fromEntries(
          [...new Set(verified.units.map((unit) => unit.kind))].map((kind) => [
            kind,
            verified.units
              .filter((unit) => unit.kind === kind)
              .reduce((n, unit) => n + unit.missingReferenceDigests.length, 0),
          ]),
        ),
      },
      null,
      2,
    ),
  )
  await Promise.allSettled([
    canvas.disconnect(),
    asset.disconnect(),
    books.disconnect(),
    jm.disconnect(),
    workflows.disconnect(),
    prompts.disconnect(),
    scriptVideo.disconnect(),
    popost.disconnect(),
  ])
  platform.close()
} finally {
  await container.stop().catch(() => undefined)
}
