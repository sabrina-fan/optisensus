import { randomUUID } from 'node:crypto'
import { databaseAdminUrl, provisionTestSpace, syntheticBatch, type TestSpace } from '@optisensus/database'
import {
  startTestPostgres,
  type TestPostgres,
} from '../../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../../infrastructure/database/support/passwords.mts'
import { startAssetsPlatformStub, type AssetsPlatformStub } from './assets-platform-stub.mts'
import { identityConfig, privatePem, publicKey, syntheticDatabaseName } from './identity-http-fixtures.mts'
import { startWorkerProcess, type WorkerProcess } from './worker-process.mts'

export type WorkerOutboxHarness = {
  readonly adminUrl: string
  readonly space: TestSpace
  readonly stub: AssetsPlatformStub
  readonly ownerNamespace: string
  startWorker(overrides?: Readonly<Record<string, string>>): Promise<WorkerProcess>
  stopWorker(worker: WorkerProcess): Promise<void>
  close(): Promise<void>
}

type Context = {
  container: TestPostgres
  space: TestSpace
  stub: AssetsPlatformStub
  workers: WorkerProcess[]
}

function workerEnv(ctx: Context, overrides: Readonly<Record<string, string>> = {}): Record<string, string> {
  return {
    ...ctx.space.runtimeEnv,
    NODE_ENV: 'production',
    TC_PLATFORM_BASE_URL: ctx.stub.url,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    OPTISENSUS_SESSION_SECRET: randomUUID(),
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
    OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: randomUUID(),
    OPTISENSUS_PUBLIC_WEB_URL: 'http://127.0.0.1:3100',
    OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: privatePem,
    OPTISENSUS_SERVICE_JWT_KEY_ID: identityConfig.keyId,
    OPTISENSUS_SERVICE_JWT_ISSUER: identityConfig.issuer,
    OPTISENSUS_SERVICE_JWT_AUDIENCE: identityConfig.audience,
    OPTISENSUS_SERVICE_JWT_CLIENT_ID: identityConfig.clientId,
    OPTISENSUS_SERVICE_JWT_ENVIRONMENT: 'test',
    OPTISENSUS_SERVICE_JWT_TENANT_ID: identityConfig.tenantId,
    OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: identityConfig.ownerNamespace,
    OPTISENSUS_SERVICE_JWT_SCOPE: identityConfig.scope,
    OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '30',
    OPTISENSUS_WORKER_POLL_INTERVAL_MS: '50',
    OPTISENSUS_WORKER_LEASE_MS: '5000',
    OPTISENSUS_WORKER_REBIND_INTERVAL_MS: '60000',
    OPTISENSUS_WORKER_SHUTDOWN_GRACE_MS: '1000',
    ...overrides,
  }
}

export async function startWorkerOutboxHarness(): Promise<WorkerOutboxHarness> {
  const stub = await startAssetsPlatformStub({
    ...identityConfig,
    publicKey,
  })
  const container = await startTestPostgres()
  let space: TestSpace
  try {
    space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: syntheticDatabaseName(),
      passwords: createRolePasswords(),
      batch: syntheticBatch('task'),
    })
  } catch (error) {
    await container.stop().catch(() => undefined)
    await stub.close().catch(() => undefined)
    throw error
  }
  const ctx: Context = { container, space, stub, workers: [] }
  return {
    adminUrl: databaseAdminUrl(container.adminUrl, space.database),
    space,
    stub,
    ownerNamespace: identityConfig.ownerNamespace,
    async startWorker(overrides = {}) {
      const worker = await startWorkerProcess({ env: workerEnv(ctx, overrides) })
      ctx.workers.push(worker)
      return worker
    },
    async stopWorker(worker) {
      const index = ctx.workers.indexOf(worker)
      if (index >= 0) ctx.workers.splice(index, 1)
      await worker.stop().catch(() => undefined)
    },
    async close() {
      for (const worker of [...ctx.workers].reverse()) {
        await worker.stop({ timeoutMs: 8000 }).catch(() => undefined)
      }
      ctx.workers.length = 0
      await container.stop().catch(() => undefined)
      await stub.close().catch(() => undefined)
    },
  }
}
