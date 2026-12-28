import {
  startAssetsPlatformStub,
  type AssetsPlatformStub,
} from '../../../api/test/support/assets-platform-stub.mts'
import { startMp003Simulator, type Mp003Simulator } from '../../../api/test/support/mp-003-simulator.mts'
import type { SimModelCost } from '../../../api/test/support/mp-005-simulator-types.mts'
import { startMp005Simulator, type Mp005Simulator } from '../../../api/test/support/mp-005-simulator.mts'
import {
  startPlatformGateway,
  type PlatformGateway,
  type PlatformGatewayRoute,
} from '../../../api/test/support/platform-gateway.mts'
import { identity, keyPair } from './identity-fixtures.mts'

export type PlatformStack = {
  platform: AssetsPlatformStub
  simulator: Mp003Simulator
  modelsSimulator: Mp005Simulator | undefined
  gateway: PlatformGateway
}

export type PlatformStackOptions = {
  readGrantTtlSeconds?: number | undefined
  partSizeBytes?: number | undefined
  models?: boolean | undefined
  modelCost?: SimModelCost | undefined
  extraRoutes?: readonly PlatformGatewayRoute[] | undefined
}

function modelSimulatorOptions() {
  return {
    clientId: identity.clientId,
    tenantId: identity.tenantId,
    environment: identity.environment ?? 'test',
    keyId: identity.keyId,
    issuer: identity.issuer,
    audience: identity.audience,
    publicKey: keyPair.publicKey,
    baseScope: identity.scope,
  }
}

export async function startPlatformStack(options: PlatformStackOptions = {}): Promise<PlatformStack> {
  const platform = await startAssetsPlatformStub({
    ...identity,
    environment: 'test',
    publicKey: keyPair.publicKey,
    cors: true,
    partSizeBytes: options.partSizeBytes ?? 8,
    ...(options.readGrantTtlSeconds === undefined
      ? {}
      : { readGrantTtlSeconds: options.readGrantTtlSeconds }),
  })
  const simulator = await startMp003Simulator({ allowLoopbackHttpGrants: true })
  const modelsSimulator = options.models
    ? await startMp005Simulator({
        ...modelSimulatorOptions(),
        ...(options.modelCost && { modelCost: options.modelCost }),
      })
    : undefined
  const routes: PlatformGatewayRoute[] = [
    { prefix: '/v3/', target: simulator.url },
    { prefix: '/v2/', target: simulator.url },
  ]
  if (modelsSimulator) {
    routes.push(
      { prefix: '/v1/models/', target: modelsSimulator.url },
      { prefix: '/v1/speech/', target: modelsSimulator.url },
    )
  }
  if (options.extraRoutes) routes.push(...options.extraRoutes)
  const gateway = await startPlatformGateway({ routes, fallback: platform.url })
  return { platform, simulator, modelsSimulator, gateway }
}
