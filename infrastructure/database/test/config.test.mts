import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DatabaseConfigError,
  MIGRATION_ENV_KEYS,
  RUNTIME_ENV_KEYS,
  resolveMigrationConfig,
  resolveRuntimeConfig,
  type EnvRecord,
} from '../src/index.mts'

function runtimeEnv(): EnvRecord {
  return {
    [RUNTIME_ENV_KEYS.auth]: 'postgresql://auth_app:auth-pass@127.0.0.1:5432/optisensus?schema=auth',
    [RUNTIME_ENV_KEYS.identity]:
      'postgresql://identity_app:id-pass@127.0.0.1:5432/optisensus?schema=business',
    [RUNTIME_ENV_KEYS.project]: 'postgresql://project_app:prj-pass@127.0.0.1:5432/optisensus?schema=business',
    [RUNTIME_ENV_KEYS.assets]: 'postgresql://assets_app:ast-pass@127.0.0.1:5432/optisensus?schema=business',
    [RUNTIME_ENV_KEYS.templates]:
      'postgresql://templates_app:tpl-pass@127.0.0.1:5432/optisensus?schema=business',
    [RUNTIME_ENV_KEYS.canvas]: 'postgresql://canvas_app:cnv-pass@127.0.0.1:5432/optisensus?schema=business',
    [RUNTIME_ENV_KEYS.books]: 'postgresql://books_app:bok-pass@127.0.0.1:5432/optisensus?schema=business',
    [RUNTIME_ENV_KEYS.imports]: 'postgresql://imports_app:imp-pass@127.0.0.1:5432/optisensus?schema=business',
    [RUNTIME_ENV_KEYS.delivery]:
      'postgresql://delivery_app:dlv-pass@127.0.0.1:5432/optisensus?schema=business',
    [RUNTIME_ENV_KEYS.library]: 'postgresql://library_app:lib-pass@127.0.0.1:5432/optisensus?schema=business',
    [RUNTIME_ENV_KEYS.gallery]: 'postgresql://gallery_app:gal-pass@127.0.0.1:5432/optisensus?schema=business',
    [RUNTIME_ENV_KEYS.observability]:
      'postgresql://observability_app:obs-pass@127.0.0.1:5432/optisensus?schema=business',
    [RUNTIME_ENV_KEYS.jm]: 'postgresql://jm_app:jm-pass@127.0.0.1:5432/optisensus?schema=business',
    [RUNTIME_ENV_KEYS.workflows]:
      'postgresql://workflows_app:wf-pass@127.0.0.1:5432/optisensus?schema=business',
  }
}

function migrationEnv(): EnvRecord {
  return {
    [MIGRATION_ENV_KEYS.auth]: 'postgresql://auth_migrator:mig-pass@127.0.0.1:5432/optisensus?schema=auth',
    [MIGRATION_ENV_KEYS.business]:
      'postgresql://business_migrator:biz-pass@127.0.0.1:5432/optisensus?schema=business',
  }
}

function replaces(env: EnvRecord, key: string, value: string): EnvRecord {
  return { ...env, [key]: value }
}

function without(env: EnvRecord, key: string): EnvRecord {
  return Object.fromEntries(Object.entries(env).filter(([name]) => name !== key))
}

test('运行时配置只接受各模块对应的运行时账号与 schema', () => {
  const config = resolveRuntimeConfig(runtimeEnv())
  assert.equal(config.auth, runtimeEnv()[RUNTIME_ENV_KEYS.auth])
  assert.equal(config.identity, runtimeEnv()[RUNTIME_ENV_KEYS.identity])
  assert.equal(config.project, runtimeEnv()[RUNTIME_ENV_KEYS.project])
  assert.equal(config.assets, runtimeEnv()[RUNTIME_ENV_KEYS.assets])
  assert.equal(config.templates, runtimeEnv()[RUNTIME_ENV_KEYS.templates])
  assert.equal(config.canvas, runtimeEnv()[RUNTIME_ENV_KEYS.canvas])
  assert.equal(config.books, runtimeEnv()[RUNTIME_ENV_KEYS.books])
  assert.equal(config.imports, runtimeEnv()[RUNTIME_ENV_KEYS.imports])
  assert.equal(config.delivery, runtimeEnv()[RUNTIME_ENV_KEYS.delivery])
  assert.equal(config.library, runtimeEnv()[RUNTIME_ENV_KEYS.library])
  assert.equal(config.gallery, runtimeEnv()[RUNTIME_ENV_KEYS.gallery])
  assert.equal(config.observability, runtimeEnv()[RUNTIME_ENV_KEYS.observability])
  assert.equal(config.jm, runtimeEnv()[RUNTIME_ENV_KEYS.jm])
  assert.equal(config.workflows, runtimeEnv()[RUNTIME_ENV_KEYS.workflows])
})

test('缺少任一运行时连接变量时明确报错', () => {
  for (const key of Object.values(RUNTIME_ENV_KEYS)) {
    const env = without(runtimeEnv(), key)
    assert.throws(
      () => resolveRuntimeConfig(env),
      (error: unknown) => error instanceof DatabaseConfigError && error.message.includes(key),
    )
  }
})

test('运行时配置拒绝迁移角色，即使账号与 schema 看起来匹配', () => {
  const cases: [string, string][] = [
    [RUNTIME_ENV_KEYS.auth, 'postgresql://auth_migrator:auth-pass@127.0.0.1:5432/optisensus?schema=auth'],
    [
      RUNTIME_ENV_KEYS.identity,
      'postgresql://business_migrator:id-pass@127.0.0.1:5432/optisensus?schema=business',
    ],
    [
      RUNTIME_ENV_KEYS.project,
      'postgresql://auth_migrator:prj-pass@127.0.0.1:5432/optisensus?schema=business',
    ],
  ]
  for (const [key, value] of cases) {
    assert.throws(() => resolveRuntimeConfig(replaces(runtimeEnv(), key, value)), /迁移角色|不匹配/)
  }
})

test('拒绝错配的模块角色、错误 schema 与非 PostgreSQL 连接串', () => {
  assert.throws(
    () =>
      resolveRuntimeConfig(
        replaces(
          runtimeEnv(),
          RUNTIME_ENV_KEYS.identity,
          'postgresql://project_app:p@127.0.0.1:5432/optisensus?schema=business',
        ),
      ),
    /role|角色|不匹配/,
  )
  assert.throws(
    () =>
      resolveRuntimeConfig(
        replaces(
          runtimeEnv(),
          RUNTIME_ENV_KEYS.auth,
          'postgresql://auth_app:p@127.0.0.1:5432/optisensus?schema=business',
        ),
      ),
    /schema/,
  )
  assert.throws(
    () =>
      resolveRuntimeConfig(
        replaces(
          runtimeEnv(),
          RUNTIME_ENV_KEYS.auth,
          'mysql://auth_app:p@127.0.0.1:5432/optisensus?schema=auth',
        ),
      ),
    /postgres/,
  )
  assert.throws(
    () =>
      resolveRuntimeConfig(
        replaces(
          runtimeEnv(),
          RUNTIME_ENV_KEYS.auth,
          'postgresql://auth_app@127.0.0.1:5432/optisensus?schema=auth',
        ),
      ),
    /密码/,
  )
})

test('迁移配置只接受两个迁移角色，且拒绝运行时账号', () => {
  const config = resolveMigrationConfig(migrationEnv())
  assert.equal(config.auth, migrationEnv()[MIGRATION_ENV_KEYS.auth])
  assert.equal(config.business, migrationEnv()[MIGRATION_ENV_KEYS.business])
  assert.throws(
    () =>
      resolveMigrationConfig(
        replaces(
          migrationEnv(),
          MIGRATION_ENV_KEYS.auth,
          'postgresql://auth_app:p@127.0.0.1:5432/optisensus?schema=auth',
        ),
      ),
    /迁移/,
  )
  assert.throws(
    () =>
      resolveMigrationConfig(
        replaces(
          migrationEnv(),
          MIGRATION_ENV_KEYS.business,
          'postgresql://business_migrator:p@127.0.0.1:5432/optisensus?schema=auth',
        ),
      ),
    /schema/,
  )
  const missing = without(migrationEnv(), MIGRATION_ENV_KEYS.business)
  assert.throws(
    () => resolveMigrationConfig(missing),
    (error: unknown) =>
      error instanceof DatabaseConfigError && error.message.includes(MIGRATION_ENV_KEYS.business),
  )
})

test('运行时配置不读取迁移变量或进程环境里的现有连接', () => {
  assert.throws(() => resolveRuntimeConfig(migrationEnv()), /OPTISENSUS_AUTH_DATABASE_URL/)
  const previous = process.env[RUNTIME_ENV_KEYS.auth]
  process.env[RUNTIME_ENV_KEYS.auth] = runtimeEnv()[RUNTIME_ENV_KEYS.auth]
  try {
    assert.throws(() => resolveRuntimeConfig({}), /OPTISENSUS_AUTH_DATABASE_URL/)
  } finally {
    if (previous === undefined) delete process.env[RUNTIME_ENV_KEYS.auth]
    else process.env[RUNTIME_ENV_KEYS.auth] = previous
  }
})
