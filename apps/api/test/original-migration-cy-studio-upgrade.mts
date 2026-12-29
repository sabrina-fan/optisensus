import type { ImportsStore } from '../src/imports-store.ts'
import assert from 'node:assert/strict'
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  buildRuntimeEnv,
  bootstrapClusterRoles,
  bootstrapDatabase,
  buildMigrationEnv,
  createTestDatabase,
  packageRootDirectory,
  runPrisma,
} from '@optisensus/database'
import { startTestPostgres } from '../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../infrastructure/database/support/passwords.mts'
import { syntheticDatabaseName } from './support/identity-http-fixtures.mts'

const migration = '20270101110000_cy_studio_history_format'
const format = 'cy-studio-history'
const { connectImportsStore } = (await import(
  new URL('../dist/imports-store.js', import.meta.url).href
)) as typeof import('../src/imports-store.ts')

async function deployPrevious(root: string, env: Record<string, string>) {
  const business = join(packageRootDirectory(), 'prisma/business')
  const path = join(root, 'migrations')
  await cp(join(business, 'migrations'), path, {
    recursive: true,
    filter: (source) => !source.endsWith(migration),
  })
  const config = join(root, 'config.mjs')
  await writeFile(
    config,
    `export default {schema:${JSON.stringify(join(business, 'schema.prisma'))},migrations:{path:${JSON.stringify(path)}},datasource:{url:process.env.OPTISENSUS_BUSINESS_MIGRATION_URL}}`,
  )
  await runPrisma(['migrate', 'deploy', '--config', config], env)
}

const scope = { workspaceId: 'w', ownerNamespace: 'o', workbench: 'cy' as const }
type Bench = 'ic' | 'jm' | 'cy'
function attempt(store: ImportsStore, workbench: Bench, value: string, suffix = '') {
  const id = workbench + '-' + value + suffix
  const digest = 'a'.repeat(64)
  const common = {
    archiveSha256: digest,
    archiveByteSize: 1,
    formatVersion: 1,
    report: {},
    createdByUserId: 'u',
  }
  const target = { ...scope, workbench }
  const preflight = (label: string) =>
    store.createPreflight({
      ...common,
      ...target,
      id,
      format: label,
      manifestHash: digest,
      includeAccountData: false,
      archiveFileName: 'fixture',
    })
  const commit = async () => {
    assert.equal(await store.claimPreflight(id, target), 'claimed')
    return store.commitImports({
      scope: target,
      preflightId: id,
      records: [
        {
          ...common,
          id,
          format: value,
          preflightId: id,
          sourceProjectId: id,
          sourceVersion: '1',
          sourceDigest: digest,
          projectId: id,
          name: 'fixture',
          snapshot: {},
        },
      ],
    })
  }
  return { preflight, commit, id }
}

async function refused(store: ImportsStore, workbench: Bench, value: string) {
  const { preflight, commit, id } = attempt(store, workbench, value)
  await assert.rejects(preflight(value), /23514.*import_preflights_format_check/su)
  await preflight({ ic: 'infinite-canvas', cy: 'cy-book', jm: 'jm-task' }[workbench])
  await assert.rejects(commit(), /23514.*project_imports_format_check/su)
  assert.equal(await store.importById(id, { ...scope, workbench }), null)
}

async function verifyUpgrade(store: ImportsStore, env: Record<string, string>) {
  const old = attempt(store, 'cy', 'cy-book')
  await old.preflight('cy-book')
  const [record] = await old.commit()
  const previous = await store.preflightById(old.id, scope)
  await refused(store, 'cy', format)
  const deploy = () => runPrisma(['migrate', 'deploy', '--config', 'prisma.business.config.ts'], env)
  assert.match(await deploy(), new RegExp(migration, 'u'))
  assert.match(await deploy(), /No pending migrations/u)
  assert.deepEqual(await store.importById(old.id, scope), record)
  assert.deepEqual(await store.preflightById(old.id, scope), previous)
  await refused(store, 'ic', format)
  await refused(store, 'jm', format)
  await refused(store, 'cy', 'unknown')
  for (const [wb, value] of [
    ['ic', 'infinite-canvas'],
    ['jm', 'jm-task'],
    ['cy', format],
  ] as const) {
    const current = attempt(store, wb, value, '-after')
    await current.preflight(value)
    assert.equal((await current.commit())[0]?.format, value)
  }
}

test('MIG-005 旧库双表升级、原记录保留、重复部署及格式隔离', { timeout: 180000 }, async () => {
  const container = await startTestPostgres()
  const root = await mkdtemp(join(tmpdir(), 'cy-upgrade-'))
  try {
    const { adminUrl } = container
    const database = syntheticDatabaseName()
    const passwords = createRolePasswords()
    await createTestDatabase(adminUrl, database)
    await bootstrapClusterRoles(adminUrl, passwords)
    await bootstrapDatabase(adminUrl, database)
    const env = buildMigrationEnv(adminUrl, database, passwords)
    await deployPrevious(root, env)
    const urls = buildRuntimeEnv(adminUrl, database, passwords)
    const store = await connectImportsStore(urls.OPTISENSUS_IMPORTS_DATABASE_URL!)
    try {
      await verifyUpgrade(store, env)
    } finally {
      await store.disconnect()
    }
  } finally {
    await container.stop()
    await rm(root, { recursive: true, force: true })
  }
})
