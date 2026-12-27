import type { GenerationFixture } from './mp-005-generation-flow.mts'
import { createAssistantCanvas, createGrant } from './canvas-assistant-http.mts'
import type { CanvasDocument } from '../../src/canvas/index.ts'

const name = 'popost_render'
const key = 'media-legacy'
const title = '合成短片'
const id = 'text-approved'

function withRender(document: CanvasDocument) {
  const display = 'Popost · ' + title
  const after = structuredClone(document)
  after.nodes.push({
    id,
    type: 'text',
    title: display,
    position: { x: 0, y: 0 },
    width: 340,
    height: 200,
    ports: [{ id: 'out', direction: 'output', mediaType: 'text' }],
    metadata: { content: display, status: 'success', popostTurnKey: key },
  })
  return after
}

export async function previousRender({ harness: h, sc, projectA }: GenerationFixture) {
  const { connectCanvasAssistantStore } = (await import(
    new URL('../../dist/canvas-assistant-store/index.js', import.meta.url).href
  )) as typeof import('../../src/canvas-assistant-store/index.ts')
  const { turnId } = (await import(
    new URL('../../dist/canvas-assistant/turn-key.js', import.meta.url).href
  )) as typeof import('../../src/canvas-assistant/turn-key.ts')
  const { workspaceId, namespace: ownerNamespace, account } = sc.group
  const scope = { workspaceId, ownerNamespace, workbench: 'ic' as const, userId: account.userId }
  const { id: canvasId, document } = await createAssistantCanvas(h, sc)
  const { grant } = await createGrant(h, sc, canvasId, { allowedTools: [name], allowedNodeIds: [] })
  const grantId = grant.id
  const afterDocument = withRender(document)
  const store = await connectCanvasAssistantStore(h.adminUrl)
  const summary = '添加可回读的 Popost 工程节点'
  const source = { scope, canvasId, grantId }
  try {
    const change = await store.createChange({
      ...source,
      baseVersion: 1,
      summary,
      beforeDocument: document,
      afterDocument,
      operations: [{ tool: name, kind: 'write', targetIds: [id], summary }],
    })
    const messages = [
      { role: 'user', content: title },
      { role: 'assistant', toolCalls: [{ name, arguments: { title } }] },
      { role: 'tool', name },
    ]
    const receipt = {
      conversation: { grantId, media: { projectId: projectA.id, assets: [] }, messages },
      body: { change, toolResults: [{ name, kind: 'write', result: { status: 'succeeded', nodeId: id } }] },
    }
    await store.appendAudit({
      ...source,
      id: turnId(scope, canvasId, key),
      changeId: change.id,
      action: 'assistant.run',
      outcome: 'ok',
      details: { receipt: JSON.stringify(receipt) },
    })
    return { canvasId, changeId: change.id, afterDocument }
  } finally {
    await store.disconnect()
  }
}
