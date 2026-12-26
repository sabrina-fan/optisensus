import type { ModelHarness, ModelScenario } from './mp-005-harness.mts'
import { startModelHarness } from './mp-005-harness.mts'
import { seedLProfile } from './mp-005-l-fixtures.mts'

const profiles: readonly [string, string][] = [
  ['canvas-create', 'vendor-l-canvas-create-v1'],
  ['canvas-chat', 'vendor-l-canvas-chat-v1'],
  ['canvas-update', 'vendor-l-canvas-update-v1'],
  ['canvas-update-forbidden', 'vendor-l-canvas-update-forbidden-v1'],
  ['canvas-connect', 'vendor-l-canvas-connect-v1'],
  ['canvas-connect-self', 'vendor-l-canvas-connect-self-v1'],
  ['canvas-batch-invalid', 'vendor-l-canvas-batch-invalid-v1'],
  ['canvas-undeclared', 'vendor-l-canvas-undeclared-v1'],
  ['canvas-delete', 'vendor-l-canvas-delete-v1'],
  ['canvas-arrange', 'vendor-l-canvas-arrange-v1'],
  ['canvas-summary', 'vendor-l-canvas-summary-v1'],
  ['canvas-query', 'vendor-l-canvas-query-v1'],
  ['canvas-get-node', 'vendor-l-canvas-get-node-v1'],
  ['canvas-delete-connection', 'vendor-l-canvas-delete-connection-v1'],
  ['canvas-group-delete', 'vendor-l-canvas-group-delete-v1'],
  ['canvas-group-delete-batch', 'vendor-l-canvas-group-delete-batch-v1'],
]

export type AssistantSuite = {
  harness: ModelHarness
  initial: ModelScenario
  next: () => Promise<ModelScenario>
}

function seedProfiles(harness: ModelHarness, namespace: string): void {
  for (const [profileKey, modelId] of profiles) {
    seedLProfile(harness.simulator, namespace, { profileKey, modelId })
  }
}

async function newCanvasScenario(harness: ModelHarness): Promise<ModelScenario> {
  const next = await harness.newScenario('ic')
  seedProfiles(harness, next.group.namespace)
  return next
}

export async function startAssistantSuite(): Promise<AssistantSuite> {
  const harness = await startModelHarness()
  const initial = await newCanvasScenario(harness)
  return { harness, initial, next: () => newCanvasScenario(harness) }
}

export function runBody(
  grantId: string | undefined,
  profileKey: string,
  content = '请按授权范围操作画布',
): Record<string, unknown> {
  return {
    ...(grantId === undefined ? {} : { grantId }),
    purpose: 'text.generate',
    profileKey,
    parameters: { prompt: '合成画布助手请求' },
    messages: [{ role: 'user', content }],
  }
}
