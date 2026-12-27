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

export function editBody(grantId: string, profileKey: string, content?: string) {
  return { ...runBody(grantId, profileKey, content), turnScope: { mode: 'edit' } }
}

// Exercise the shared planner and pending-change API independently of the single-mode model turn.
export async function planGroupBatch(h: ModelHarness, sc: ModelScenario, canvasId: string, grantId: string) {
  const { openAssistantCanvas, apiCall, assistantPath } = await import('./canvas-assistant-http.mts')
  const { planToolCalls, createToolContext, changeSummary } = (await import(
    new URL('../../dist/canvas-assistant/index.js', import.meta.url).href
  )) as typeof import('../../src/canvas-assistant/index.ts')
  const { connectCanvasAssistantStore } = (await import(
    new URL('../../dist/canvas-assistant-store/index.js', import.meta.url).href
  )) as typeof import('../../src/canvas-assistant-store/index.ts')
  const scope = {
    workspaceId: sc.group.workspaceId,
    workbench: 'ic' as const,
    ownerNamespace: sc.group.namespace,
    userId: sc.group.account.userId,
  }
  const canvas = await openAssistantCanvas(h, sc, canvasId)
  const store = await connectCanvasAssistantStore(h.adminUrl)
  try {
    const grant = await store.getGrant({ scope, canvasId, grantId })
    if (grant?.status !== 'active') throw new Error('缺少测试授权')
    const ctx = planToolCalls(
      createToolContext({
        canvasId,
        version: canvas.version,
        document: canvas.document,
        allowedNodeIds: grant.allowedNodeIds,
        allowedTools: grant.allowedTools,
      }),
      [
        { id: 'del', name: 'delete_node', arguments: { nodeId: 'group-g' } },
        {
          id: 'add',
          name: 'create_text_node',
          arguments: { title: '批内新节点', content: '批内新正文', position: { x: 900, y: 80 } },
        },
      ],
    )
    const change = await store.createChange({
      scope,
      canvasId,
      grantId,
      baseVersion: canvas.version,
      summary: changeSummary(ctx.operations),
      operations: ctx.operations,
      beforeDocument: canvas.document,
      afterDocument: ctx.document,
    })
    return apiCall(h, sc, assistantPath(sc.group, canvasId, '/changes/' + change.id))
  } finally {
    await store.disconnect()
  }
}
