import { startAssetsPlatformStub, type AssetsPlatformStub } from './assets-platform-stub.mts'
import { identityConfig, publicKey } from './identity-http-fixtures.mts'
import { startLocalTlsGrantProxy, type LocalTlsGrantProxy } from './local-tls-grant-proxy.mts'
import { startRemakeModelSimulator, type RemakeModelSimulator } from './ic-015-analysis-simulator.mts'
import { startMp003Simulator, type Mp003Simulator } from './mp-003-simulator.mts'
import { failWithCleanup } from './startup-cleanup.mts'

export type PlanSimulators = {
  simulator: Mp003Simulator
  modelSimulator: RemakeModelSimulator
  platform: AssetsPlatformStub
  proxy: LocalTlsGrantProxy
}

function isModelPath(pathname: string): boolean {
  return (
    pathname.startsWith('/v1/models/') ||
    pathname.startsWith('/v1/speech/') ||
    pathname.startsWith('/v1/storage/assets/av_sim_')
  )
}

export async function startPlanSimulators(cors = false): Promise<PlanSimulators> {
  let simulator: Mp003Simulator | undefined
  let modelSimulator: RemakeModelSimulator | undefined
  let platform: AssetsPlatformStub | undefined
  let proxy: LocalTlsGrantProxy | undefined
  try {
    const startedSimulator = await startMp003Simulator()
    simulator = startedSimulator
    const startedModelSimulator = await startRemakeModelSimulator({
      clientId: identityConfig.clientId,
      tenantId: identityConfig.tenantId,
      environment: 'test',
      keyId: identityConfig.keyId,
      issuer: identityConfig.issuer,
      audience: identityConfig.audience,
      publicKey,
      baseScope: identityConfig.scope,
    })
    modelSimulator = startedModelSimulator
    const startedPlatform = await startAssetsPlatformStub({
      ...identityConfig,
      environment: 'test',
      publicKey,
      partSizeBytes: 4096,
      readGrantTtlSeconds: 60,
      cors,
      readGrantScheme: 'http',
    })
    platform = startedPlatform
    const startedProxy = await startLocalTlsGrantProxy(
      (pathname) =>
        pathname.startsWith('/v1/speech/analyses') || pathname.startsWith('/v1/usage/usage_spa_')
          ? startedModelSimulator.analysisUrl
          : pathname.startsWith('/v2/') || pathname.startsWith('/v3/')
            ? startedSimulator.url
            : isModelPath(pathname)
              ? startedModelSimulator.url
              : startedPlatform.url,
      startedPlatform.url,
    )
    proxy = startedProxy
    return {
      simulator: startedSimulator,
      modelSimulator: startedModelSimulator,
      platform: startedPlatform,
      proxy: startedProxy,
    }
  } catch (error) {
    return failWithCleanup(error, [
      () => proxy?.close(),
      () => platform?.close(),
      () => modelSimulator?.close(),
      () => simulator?.close(),
    ])
  }
}
