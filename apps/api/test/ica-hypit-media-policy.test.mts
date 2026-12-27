import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AssistantToolContext } from '../src/canvas-assistant/types.ts'
const { mediaProposal, mediaToolsFor } = (await import(
  new URL('../dist/canvas-assistant/media.js', import.meta.url).href
)) as typeof import('../src/canvas-assistant/media.ts')
const { parseCreateGrantBody } = (await import(
  new URL('../dist/canvas-assistant/policy.js', import.meta.url).href
)) as typeof import('../src/canvas-assistant/policy.ts')
const wire = 'hypit_media_inspect'
const cut = 'hypit_media_cut'
const tiles = 'hypit_media_tiles'
const nodeId = 'node_v'
const document = {
  nodes: [{ id: nodeId, type: 'video', metadata: { status: 'success' } }],
} as unknown as AssistantToolContext['document']
function propose(permission: string, args: Record<string, unknown>, name = wire) {
  return mediaProposal(
    { document, allowedNodeIds: new Set([nodeId]), allowedTools: new Set([permission]) },
    { name, id: 'call_1', arguments: { nodeId, ...args } },
  ).result
}
const clip = { action: 'cut', startSec: 1.001, endSec: 1.501 }
test('新授权须选节点，仅允许获准动作，不扩展旧授权或暴露授权标识', () => {
  const grant = (allowedTools: string[], allowedNodeIds = [nodeId]) =>
    parseCreateGrantBody({ allowedTools, allowedNodeIds }).ok
  assert(grant([cut, tiles]))
  assert(!grant([cut], []))
  assert(!grant([tiles, 'get_canvas_summary']))
  assert.equal(propose(wire, { action: 'probe' }).status, 'awaiting_confirmation')
  for (const [permission, action] of [
    [wire, 'cut'],
    [wire, 'tiles'],
    [cut, 'tiles'],
    [tiles, 'probe'],
  ] as const)
    assert.throws(() => propose(permission, { ...clip, action }), { code: 'ASSISTANT_TOOL_UNAUTHORIZED' })
  assert.throws(() => propose(cut, clip, cut), { code: 'ASSISTANT_TOOL_UNAUTHORIZED' })
  assert.equal(propose(cut, clip).maxJobs, 1)
})
test('仅提案，确认上界覆盖 200 格、10×10、逐帧和定时两种语义', () => {
  const args = { action: 'tiles', columns: 10, rows: 10, frames: 200, cell: 120, labelTime: false }
  assert.equal(propose(tiles, args).maxJobs, 400)
  assert.equal(propose(tiles, args).maxPages, 2)
  assert.equal(propose(tiles, { ...args, everyFrame: true }).maxJobs, 201)
  assert.equal(propose(tiles, { action: 'tiles' }).maxJobs, 24)
})
test('拒绝字段混用、非整数毫秒、越界和客户端地址', () => {
  for (const patch of [
    { endSec: 1.5 },
    { endSec: 1.5011 },
    { startSec: -1 },
    { everyFrame: false },
    { videoUrl: 'file://forbidden' },
  ])
    assert.throws(() => propose(cut, { ...clip, ...patch }), { code: 'ASSISTANT_TOOL_ARGUMENTS_INVALID' })
  for (const patch of [
    { frames: 201 },
    { frames: 1.1 },
    { cell: 119 },
    { columns: 11 },
    { rows: 0 },
    { everyFrame: true, everySec: 1 },
    { everySec: 0.049 },
    { labelTime: 'true' },
    { rate: 3 },
    { startSec: 2, endSec: 2 },
    { startSec: NaN },
  ])
    assert.throws(() => propose(tiles, { action: 'tiles', ...patch }), {
      code: 'ASSISTANT_TOOL_ARGUMENTS_INVALID',
    })
})
test('模型声明只显示一个 wire 名，旧工具和仅宫格分别收窄字段', () => {
  const schema = (names: string[]) => {
    const tools = mediaToolsFor(names)
    assert.deepEqual(
      tools.map((t) => t.name),
      [wire],
    )
    return tools[0]!.parameters.properties as Record<string, { enum?: string[] }>
  }
  assert.deepEqual(schema([wire]).action?.enum, ['probe', 'boundaries'])
  assert.deepEqual(schema([tiles]).action?.enum, ['tiles'])
  assert.equal(schema([cut]).everySec, undefined)
  assert.deepEqual(schema([wire, cut, tiles]).action?.enum, ['probe', 'boundaries', 'cut', 'tiles'])
})
