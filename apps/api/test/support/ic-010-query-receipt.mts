import type * as flow from './mp-005-generation-flow.mts'
import { createAssistantCanvas } from './canvas-assistant-http.mts'
async function mediaFixture({ sc, harness: h }: flow.GenerationFixture) {
  const { connectCanvasAssistantStore } = (await import(
    new URL('../../dist/canvas-assistant-store/index.js', import.meta.url).href
  )) as typeof import('../../src/canvas-assistant-store/index.ts')
  const { turnId, digest } = (await import(
    new URL('../../dist/canvas-assistant/turn-key.js', import.meta.url).href
  )) as typeof import('../../src/canvas-assistant/turn-key.ts')
  const store = await connectCanvasAssistantStore(h.adminUrl)
  const scope = {
    workspaceId: sc.group.workspaceId,
    ownerNamespace: sc.group.namespace,
    workbench: 'ic' as const,
    userId: sc.group.account.userId,
  }
  return { scope, store, digest, turnId }
}
function mediaMetadata(taskId: string, assetReference: { assetId: string; versionId: string }) {
  return {
    mediaTurnKey: 'media-checked',
    generationInvocationId: taskId,
    generationOutputIndex: 0,
    assetReference,
    status: 'failed',
    errorDetails: 'PRIVATE_ERROR',
  }
}
// 仅构造未来媒体工具的读侧回执。变更由现有独立变更接口应用，素材由真实业务 HTTP 合成登记。
export async function seedApplied(
  fx: flow.GenerationFixture,
  assetReference: { assetId: string; versionId: string },
  taskId: string,
) {
  const { sc, harness: h } = fx
  const { scope, store, digest, turnId } = await mediaFixture(fx)
  const metadata = mediaMetadata(taskId, assetReference)
  const { mediaTurnKey } = metadata
  const nodeId = 'sample'
  const initial = await createAssistantCanvas(h, sc)
  const canvasId = initial.id
  const key = { scope, canvasId }
  const name = 'generate_image'
  try {
    const source = await store.createGrant({
      ...key,
      allowedTools: [name],
      allowedNodeIds: [],
      tokenHash: digest(canvasId),
    })
    const grantId = source.id
    const afterDocument = structuredClone(initial.document)
    afterDocument.nodes.push({ ...afterDocument.nodes[0]!, type: 'image', id: nodeId, metadata, ports: [] })
    const summary = '合成媒体应用记录'
    const change = await store.createChange({
      ...key,
      grantId,
      baseVersion: 1,
      summary,
      operations: [{ tool: name, kind: 'write', targetIds: [nodeId], summary }],
      beforeDocument: initial.document,
      afterDocument,
    })
    await store.confirmChange({ ...key, changeId: change.id, expectedVersion: 1 })
    const result = {
      status: 'succeeded',
      taskId,
      usageId: 'sim-usage',
      artifacts: [{ ...assetReference, mediaType: 'image/png' }],
    }
    const receipt = {
      conversation: { grantId, media: { projectId: fx.projectA.id, assets: [] } },
      body: { change, toolResults: [{ name, kind: 'write', result }] },
    }
    await store.appendAudit({
      ...key,
      grantId,
      changeId: change.id,
      id: turnId(scope, canvasId, mediaTurnKey),
      action: 'assistant.run',
      outcome: 'ok',
      details: { receipt: JSON.stringify(receipt) },
    })
    return { canvasId, source, metadata }
  } finally {
    await store.disconnect()
  }
}
