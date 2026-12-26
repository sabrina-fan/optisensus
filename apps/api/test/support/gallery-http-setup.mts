import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { provisionTestSpace, syntheticBatch, type RolePasswords, type TestSpace } from '@optisensus/database'
import {
  startTestPostgres,
  type TestPostgres,
} from '../../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../../infrastructure/database/support/passwords.mts'
import { startOnFreePort, type RunningProcess } from '../../../../tools/dev/services-harness.mts'
import { createApiClient } from './identity-http-client.mts'
import {
  adminToken,
  identityConfig,
  privatePem,
  sessionSecret,
  syntheticDatabaseName,
  type FlowContext,
} from './identity-http-fixtures.mts'
import { closeResources, failWithCleanup, onceCleanup } from './startup-cleanup.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')

type StartedApi = { running: RunningProcess; base: string }

export type GalleryApiHarness = {
  readonly ctx: FlowContext
  readonly space: TestSpace
  readonly container: TestPostgres
  restart(): Promise<FlowContext>
  stop(): Promise<void>
}

function apiEnv(port: number, env: Record<string, string>): NodeJS.ProcessEnv {
  return {
    ...process.env,
    OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'allow',
    ...env,
    NODE_ENV: 'production',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    OPTISENSUS_SESSION_SECRET: sessionSecret,
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
    OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
    OPTISENSUS_PUBLIC_WEB_URL: 'http://127.0.0.1:3100',
  }
}

async function startApi(env: Record<string, string>): Promise<StartedApi> {
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => apiEnv(port, env),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '风格图鉴 API',
  })
  return { running: started.running, base: `http://127.0.0.1:${started.port}` }
}

function contextFor(base: string, space: TestSpace, running: RunningProcess): FlowContext {
  return {
    client: createApiClient(base),
    authUrl: space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

export async function startGalleryApiHarness(options: { batch?: string } = {}): Promise<GalleryApiHarness> {
  let container: TestPostgres | undefined
  let started: StartedApi | undefined
  try {
    container = await startTestPostgres()
    const passwords: RolePasswords = createRolePasswords()
    const space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: syntheticDatabaseName(),
      passwords,
      batch: syntheticBatch(options.batch ?? 'gallery'),
    })
    started = await startApi(space.runtimeEnv)
    const stop = onceCleanup(() => closeResources([() => started?.running.stop(), () => container?.stop()]))
    return {
      ctx: contextFor(started.base, space, started.running),
      space,
      container,
      async restart() {
        await started!.running.stop()
        started = await startApi(space.runtimeEnv)
        return contextFor(started.base, space, started.running)
      },
      stop,
    }
  } catch (error) {
    return failWithCleanup(error, [() => started?.running.stop(), () => container?.stop()])
  }
}
