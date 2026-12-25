import type { SimInvocation, SimProfileConfig, SimUsage } from './mp-005-simulator-types.mts'
import { buildModeOutcome } from './mp-005-simulator-modes.mts'

export const SYNTHETIC_USAGE: SimUsage = {
  inputTokens: 4,
  outputTokens: 2,
  totalTokens: 6,
  providerFeeMicros: 0,
}

export function syntheticOutput(
  config: SimProfileConfig,
  configVersion: number,
  parameters: Record<string, unknown>,
): unknown {
  return {
    text: `synthetic:${config.modelId}:v${configVersion}`,
    parameters,
  }
}

export function completePendingInvocation(
  invocation: SimInvocation,
  config: SimProfileConfig,
  configVersion: number,
): SimInvocation['status'] {
  const depth = invocation.depth
  const generation = invocation.generation
  const modeInput = generation !== undefined ? { generation } : depth !== undefined ? { depth } : undefined
  const outcome =
    modeInput === undefined ? undefined : buildModeOutcome(modeInput, config.modelId, invocation.parameters)
  if (outcome === undefined) {
    invocation.status = 'succeeded'
    invocation.output = syntheticOutput(config, configVersion, invocation.parameters)
    invocation.usage = SYNTHETIC_USAGE
    return 'succeeded'
  }
  invocation.status = outcome.status
  invocation.output = outcome.output
  invocation.error = outcome.error
  invocation.usage = outcome.usage
  invocation.stream = outcome.stream
  return outcome.status
}
