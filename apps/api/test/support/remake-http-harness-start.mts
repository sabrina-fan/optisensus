import { provisionTestSpace, syntheticBatch, type TestSpace } from '@optisensus/database'
import {
  startTestPostgres,
  type TestPostgres,
} from '../../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../../infrastructure/database/support/passwords.mts'
import { startAssetsPlatformStub } from './assets-platform-stub.mts'
import { identityConfig, publicKey, syntheticDatabaseName } from './identity-http-fixtures.mts'
import { startMp003Simulator } from './mp-003-simulator.mts'
import { startCombinedProxy } from './remake-http-proxy.mts'
import {
  harnessFacade,
  initializeHarness,
  startHarnessApi,
  stopHarnessRunning,
} from './remake-http-harness-state.mts'
import type { RemakeHarness } from './remake-http-harness-types.mts'
import { failWithCleanup } from './startup-cleanup.mts'

async function provisionHarnessSpace(adminUrl: string): Promise<TestSpace> {
  return provisionTestSpace({
    adminUrl,
    database: syntheticDatabaseName(),
    passwords: createRolePasswords(),
    batch: syntheticBatch('remake'),
  })
}

export async function startRemakeHarness(): Promise<RemakeHarness> {
  let simulator: Awaited<ReturnType<typeof startMp003Simulator>> | undefined
  let platform: Awaited<ReturnType<typeof startAssetsPlatformStub>> | undefined
  let proxy: Awaited<ReturnType<typeof startCombinedProxy>> | undefined
  let container: TestPostgres | undefined
  try {
    simulator = await startMp003Simulator({
      allowLoopbackHttpGrants: true,
      frameOutputMode: 'write-grant',
    })
    platform = await startAssetsPlatformStub({
      ...identityConfig,
      environment: 'test',
      publicKey,
      partSizeBytes: 16,
      readGrantTtlSeconds: 60,
      readGrantScheme: 'https',
    })
    proxy = await startCombinedProxy((pathname) =>
      pathname.startsWith('/v2/') || pathname.startsWith('/v3/') ? simulator!.url : platform!.url,
    )
    container = await startTestPostgres()
    const space = await provisionHarnessSpace(container.adminUrl)
    initializeHarness({
      simulator,
      platform,
      proxy,
      container,
      space,
      running: undefined,
      base: '',
      scenarios: new Map(),
      workers: [],
    })
    await startHarnessApi()
    return harnessFacade(simulator, platform, space)
  } catch (error) {
    return failWithCleanup(error, [
      () => stopHarnessRunning(),
      () => proxy?.close(),
      () => container?.stop(),
      () => platform?.close(),
      () => simulator?.close(),
    ])
  }
}
