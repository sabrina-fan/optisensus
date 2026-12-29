import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { adminSqlExecute, provisionTestSpace, syntheticBatch } from '@optisensus/database'
import { startTestPostgres } from '../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../infrastructure/database/support/passwords.mts'
import { syntheticDatabaseName } from './support/identity-http-fixtures.mts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const cliPath = join(root, 'tools/original-data-migration/cli.mts')

function cleanEnv(overrides: Readonly<Record<string, string>> = {}): NodeJS.ProcessEnv {
  return {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('OPTISENSUS_'))),
    NODE_ENV: process.env.NODE_ENV ?? 'test',
    ...overrides,
  }
}

function runCli(args: readonly string[], env: NodeJS.ProcessEnv) {
  return spawnSync(process.execPath, [cliPath, ...args], {
    encoding: 'utf8',
    env,
    timeout: 90_000,
  })
}

function guardrailUrls(secret: string): Record<string, string> {
  const base = `127.0.0.1:55432/optisensus_test_guard`
  return {
    OPTISENSUS_IDENTITY_DATABASE_URL: `postgresql://identity_app:${secret}@${base}`,
    OPTISENSUS_PROJECT_DATABASE_URL: `postgresql://project_app:${secret}@${base}`,
    OPTISENSUS_CANVAS_DATABASE_URL: `postgresql://canvas_app:${secret}@${base}`,
    OPTISENSUS_ASSETS_DATABASE_URL: `postgresql://assets_app:${secret}@${base}`,
    OPTISENSUS_BOOKS_DATABASE_URL: `postgresql://books_app:${secret}@${base}`,
    OPTISENSUS_JM_DATABASE_URL: `postgresql://jm_app:${secret}@${base}`,
    OPTISENSUS_WORKFLOWS_DATABASE_URL: `postgresql://workflows_app:${secret}@${base}`,
  }
}

function cliArgs(
  command: string,
  source: string,
  cache: string,
  scope: { workspaceId: string; ownerNamespace: string; userId: string },
  extra: readonly string[] = [],
): string[] {
  return [
    command,
    '--source',
    source,
    '--workspace-id',
    scope.workspaceId,
    '--owner-namespace',
    scope.ownerNamespace,
    '--user-id',
    scope.userId,
    '--cache-dir',
    cache,
    ...extra,
  ]
}

async function sourceWithSecret(rootDir: string): Promise<{ source: string; secret: string }> {
  const source = join(rootDir, 'source')
  const secret = `CLI_SECRET_${Math.random().toString(36).slice(2)}`
  await mkdir(source, { recursive: true })
  await writeFile(join(source, 'settings.json'), JSON.stringify({ model: 'synthetic' }))
  await writeFile(join(source, 'cookies.txt'), `token = ${secret}\n`)
  return { source, secret }
}

test('CLI plan/report 不连接业务库且敏感值零输出', async () => {
  const rootDir = await mkdtemp(join(tmpdir(), 'optisensus-cli-plan-'))
  try {
    const { source, secret } = await sourceWithSecret(rootDir)
    const cache = join(rootDir, 'cache')
    const output = join(rootDir, 'plan.json')
    const markdown = join(rootDir, 'plan.md')
    const bogusEnv = cleanEnv({
      OPTISENSUS_CANVAS_DATABASE_URL: `postgresql://canvas_app:${secret}@prod.example.test:5432/optisensus_test_bogus`,
    })
    const scope = { workspaceId: 'ws-plan', ownerNamespace: 'ns-plan', userId: 'user-plan' }
    const planned = runCli(
      cliArgs('plan', source, cache, scope, ['--output', output, '--markdown', markdown]),
      bogusEnv,
    )
    assert.equal(planned.status, 0, planned.stderr)
    assert.match(planned.stdout, /batch=mig_/u)
    assert.match(planned.stdout, /this_run_targets_created=0/u)
    assert.ok(!planned.stdout.includes(secret))
    assert.ok(!planned.stderr.includes(secret))
    assert.ok(!planned.stdout.includes(rootDir))
    const reportText = await readFile(output, 'utf8')
    assert.ok(!reportText.includes(secret))
    assert.ok(!reportText.includes(rootDir))
    const markdownText = await readFile(markdown, 'utf8')
    assert.match(markdownText, /## Batch cumulative/u)
    assert.match(markdownText, /## This run/u)
    const reported = runCli(cliArgs('report', source, cache, scope), bogusEnv)
    assert.equal(reported.status, 0, reported.stderr)
    assert.match(reported.stdout, /batch_targets_created=0/u)
    assert.match(reported.stdout, /this_run_targets_created=0/u)
    assert.ok(!reported.stdout.includes(secret))
    assert.ok(!reported.stderr.includes(secret))
  } finally {
    await rm(rootDir, { recursive: true, force: true })
  }
})

function assertDatabaseRejected(result: ReturnType<typeof runCli>, expected: string, secret: string) {
  assert.equal(result.status, 1)
  assert.equal((result.stderr ?? '').trim(), expected)
  assert.equal((result.stdout ?? '').trim(), '')
  const output = (result.stdout ?? '') + (result.stderr ?? '')
  assert.ok(!output.includes(secret))
  assert.ok(!output.includes('postgresql://'))
}

test('CLI 拒绝非本机、非测试库、跨库、角色错误与缺环境且不泄漏密码', async () => {
  const rootDir = await mkdtemp(join(tmpdir(), 'optisensus-cli-db-guard-'))
  try {
    const { source, secret } = await sourceWithSecret(rootDir)
    const cache = join(rootDir, 'cache')
    const scope = { workspaceId: 'ws-guard', ownerNamespace: 'ns-guard', userId: 'user-guard' }
    const base = guardrailUrls(secret)
    const cases: readonly [string, Record<string, string>, string][] = [
      [
        'non-local',
        {
          ...base,
          OPTISENSUS_CANVAS_DATABASE_URL: `postgresql://canvas_app:${secret}@prod.example.test:55432/optisensus_test_guard`,
        },
        'MIGRATION_DATABASE_HOST_NOT_LOCAL',
      ],
      [
        'non-test-name',
        {
          ...base,
          OPTISENSUS_CANVAS_DATABASE_URL: `postgresql://canvas_app:${secret}@127.0.0.1:55432/production`,
        },
        'MIGRATION_DATABASE_NAME_INVALID',
      ],
      [
        'cross-db',
        {
          ...base,
          OPTISENSUS_CANVAS_DATABASE_URL: `postgresql://canvas_app:${secret}@127.0.0.1:55432/optisensus_test_other`,
        },
        'MIGRATION_DATABASE_CROSS_DB',
      ],
      [
        'role-mismatch',
        {
          ...base,
          OPTISENSUS_CANVAS_DATABASE_URL: `postgresql://identity_app:${secret}@127.0.0.1:55432/optisensus_test_guard`,
        },
        'MIGRATION_DATABASE_ROLE_MISMATCH',
      ],
    ]
    for (const [, urls, expected] of cases) {
      const result = runCli(cliArgs('apply', source, cache, scope), cleanEnv(urls))
      assertDatabaseRejected(result, expected, secret)
    }
    const missing = { ...base }
    delete missing.OPTISENSUS_BOOKS_DATABASE_URL
    const missingResult = runCli(cliArgs('apply', source, cache, scope), cleanEnv(missing))
    assert.equal(missingResult.status, 1)
    assert.equal((missingResult.stderr ?? '').trim(), 'MIGRATION_DATABASE_ENV_MISSING')
    assert.ok(!`${missingResult.stdout ?? ''}${missingResult.stderr ?? ''}`.includes(secret))
  } finally {
    await rm(rootDir, { recursive: true, force: true })
  }
})

test('CLI 拒绝输出、缓存与源交叉、符号链接和硬链接回源', async () => {
  const rootDir = await mkdtemp(join(tmpdir(), 'optisensus-cli-path-guard-'))
  try {
    const { source } = await sourceWithSecret(rootDir)
    const cache = join(rootDir, 'cache')
    const scope = { workspaceId: 'ws-path', ownerNamespace: 'ns-path', userId: 'user-path' }
    const env = cleanEnv()
    const outputInSource = runCli(
      cliArgs('plan', source, cache, scope, ['--output', join(source, 'report.json')]),
      env,
    )
    assert.equal(outputInSource.status, 1)
    assert.equal((outputInSource.stderr ?? '').trim(), 'MIGRATION_OUTPUT_OVERLAPS_SOURCE')

    const cacheInSource = runCli(cliArgs('plan', source, join(source, 'cache'), scope), env)
    assert.equal(cacheInSource.status, 1)
    assert.equal((cacheInSource.stderr ?? '').trim(), 'MIGRATION_CACHE_OVERLAPS_SOURCE')

    const outside = join(rootDir, 'outside')
    await mkdir(outside, { recursive: true })
    const symlinkOutput = join(outside, 'report.json')
    await symlink(join(source, 'settings.json'), symlinkOutput)
    const symlinkResult = runCli(cliArgs('plan', source, cache, scope, ['--output', symlinkOutput]), env)
    assert.equal(symlinkResult.status, 1)
    assert.ok(
      ['MIGRATION_OUTPUT_OVERLAPS_SOURCE', 'MIGRATION_OUTPUT_SYMLINK_REJECTED'].includes(
        (symlinkResult.stderr ?? '').trim(),
      ),
    )

    const hardlinkOutput = join(outside, 'hardlink-report.json')
    await link(join(source, 'settings.json'), hardlinkOutput)
    const hardlinkResult = runCli(cliArgs('plan', source, cache, scope, ['--output', hardlinkOutput]), env)
    assert.equal(hardlinkResult.status, 1)
    assert.equal((hardlinkResult.stderr ?? '').trim(), 'MIGRATION_OUTPUT_HARDLINK_REJECTED')

    const cacheHardlink = join(outside, 'cache-hardlink')
    await link(join(source, 'settings.json'), cacheHardlink)
    const cacheHardlinkResult = runCli(cliArgs('plan', source, cacheHardlink, scope), env)
    assert.equal(cacheHardlinkResult.status, 1)
    assert.equal((cacheHardlinkResult.stderr ?? '').trim(), 'MIGRATION_CACHE_HARDLINK_REJECTED')

    const ledgerCache = join(outside, 'ledger-cache')
    await mkdir(ledgerCache, { recursive: true })
    await link(join(source, 'settings.json'), join(ledgerCache, 'migration-ledger.sqlite'))
    const ledgerHardlinkResult = runCli(cliArgs('plan', source, ledgerCache, scope), env)
    assert.equal(ledgerHardlinkResult.status, 1)
    assert.equal((ledgerHardlinkResult.stderr ?? '').trim(), 'MIGRATION_LEDGER_HARDLINK_REJECTED')

    const objectCache = join(outside, 'object-cache')
    await mkdir(join(objectCache, 'object-store'), { recursive: true })
    await link(join(source, 'settings.json'), join(objectCache, 'object-store', 'object-store.sqlite'))
    const objectHardlinkResult = runCli(cliArgs('plan', source, objectCache, scope), env)
    assert.equal(objectHardlinkResult.status, 1)
    assert.equal((objectHardlinkResult.stderr ?? '').trim(), 'MIGRATION_OBJECT_STORE_HARDLINK_REJECTED')

    const outputInCache = runCli(
      cliArgs('plan', source, cache, scope, ['--output', join(cache, 'report.json')]),
      env,
    )
    assert.equal(outputInCache.status, 1)
    assert.equal((outputInCache.stderr ?? '').trim(), 'MIGRATION_OUTPUT_OVERLAPS_CACHE')
  } finally {
    await rm(rootDir, { recursive: true, force: true })
  }
})

function authorizedScope(space: Awaited<ReturnType<typeof provisionTestSpace>>) {
  const workspaceId = String(space.batch.business.workspace.id)
  const userId = String(space.batch.business.membership.userId)
  const entitlement = space.batch.business.entitlements.find((row) => row.workbench === 'ic')
  assert.ok(entitlement)
  const ownerNamespace = String(entitlement.ownerNamespace)
  return { workspaceId, ownerNamespace, userId }
}

test('CLI 仅接受带测试标记的本机测试库和真实可授权 scope', { timeout: 180_000 }, async () => {
  const rootDir = await mkdtemp(join(tmpdir(), 'optisensus-cli-db-real-'))
  const container = await startTestPostgres()
  try {
    const { source, secret } = await sourceWithSecret(rootDir)
    const cache = join(rootDir, 'cache')
    const database = syntheticDatabaseName()
    const passwords = createRolePasswords()
    const space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database,
      passwords,
      batch: syntheticBatch('origdatamigrationcli'),
    })
    const env = cleanEnv(space.runtimeEnv)
    const validScope = authorizedScope(space)

    const wrongWorkspace = runCli(
      cliArgs('apply', source, cache, { ...validScope, workspaceId: 'workspace-missing' }),
      env,
    )
    assert.equal(wrongWorkspace.status, 1)
    assert.equal((wrongWorkspace.stderr ?? '').trim(), 'MIGRATION_SCOPE_WORKSPACE_INVALID')

    const wrongUser = runCli(cliArgs('apply', source, cache, { ...validScope, userId: 'user-missing' }), env)
    assert.equal(wrongUser.status, 1)
    assert.equal((wrongUser.stderr ?? '').trim(), 'MIGRATION_SCOPE_USER_INVALID')

    const wrongNamespace = runCli(
      cliArgs('apply', source, cache, { ...validScope, ownerNamespace: 'namespace-missing' }),
      env,
    )
    assert.equal(wrongNamespace.status, 1)
    assert.equal((wrongNamespace.stderr ?? '').trim(), 'MIGRATION_SCOPE_NAMESPACE_INVALID')

    const output = join(rootDir, 'apply.json')
    const applied = runCli(cliArgs('apply', source, cache, validScope, ['--output', output]), env)
    assert.equal(applied.status, 0, applied.stderr)
    assert.match(applied.stdout, /batch_targets_created=0/u)
    assert.match(applied.stdout, /this_run_targets_created=0/u)
    assert.ok(!`${applied.stdout ?? ''}${applied.stderr ?? ''}`.includes(secret))
    for (const password of Object.values(passwords)) {
      assert.ok(!`${applied.stdout ?? ''}${applied.stderr ?? ''}`.includes(password))
      assert.ok(!(await readFile(output, 'utf8')).includes(password))
    }
    const report = JSON.parse(await readFile(output, 'utf8')) as {
      thisRun: { targetsCreated: number; files: number; credentialsExcluded: number }
      summary: { targetsCreated: number }
    }
    assert.equal(report.thisRun.targetsCreated, 0)
    assert.equal(report.thisRun.files, 2)
    assert.equal(report.thisRun.credentialsExcluded, 1)
    assert.equal(report.summary.targetsCreated, 0)

    await adminSqlExecute(container.adminUrl, `COMMENT ON DATABASE "${database}" IS NULL`)
    const unmarked = runCli(cliArgs('verify', source, cache, validScope), env)
    assert.equal(unmarked.status, 1)
    assert.equal((unmarked.stderr ?? '').trim(), 'MIGRATION_DATABASE_MARKER_INVALID')
  } finally {
    await container.stop().catch(() => undefined)
    await rm(rootDir, { recursive: true, force: true })
  }
})
