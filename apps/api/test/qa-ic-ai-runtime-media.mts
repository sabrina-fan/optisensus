import assert from 'node:assert/strict'
import { assistantPath } from './support/canvas-assistant-http.mts'
import { createIcCanvas, runBody } from './support/qa-ai-egress-matrix.mts'
import { assertMetering, expectVendorCall } from './qa-ic-ai-runtime-assertions.mts'
import type { QaAiRuntime } from './qa-ic-ai-runtime-fixture.mts'
import { toolCallReply } from './qa-ic-ai-runtime-types.mts'

type Tool = { name: string; description: string; parameters: { properties: Record<string, unknown> } }

async function requestProposal(runtime: QaAiRuntime, allowedTools: string[]) {
  const { group, vendor } = runtime
  const id = await createIcCanvas(runtime.ctx, group)
  const grant = await runtime.client.request(assistantPath(group, id, '/grants'), {
    method: 'POST',
    cookie: group.account.cookie,
    body: { allowedTools, allowedNodeIds: ['text-1'] },
  })
  assert.equal(grant.status, 201, grant.text)
  const grantId = (grant.body as { grant: { id: string } }).grant.id
  const body = runBody(runtime.profileKey, '生成语音', {
    grantId,
    idempotencyKey: 'qa-media-' + allowedTools.length,
  })
  const before = await runtime.summary()
  const start = vendor.calls.length
  vendor.script(toolCallReply('generate_audio', { prompt: '请读末字。', sourceNodeIds: ['text-1'] }, 'audio'))
  const response = await runtime.runAssistant(id, body)
  assert.equal(response.status, 200, response.text)
  assert.match(response.text, /awaiting_confirmation/u)
  assert.deepEqual((await runtime.runAssistant(id, body)).body, response.body)
  assert.equal(vendor.calls.length - start, 1)
  await assertMetering(runtime, before, await runtime.summary(), 1)
  const call = vendor.calls[start]
  expectVendorCall(runtime, call, '混合媒体授权')
  const request = call?.body as { tools: { function: Tool }[]; messages: { content: string }[] }
  const tools = request.tools.map((t) => t.function)
  for (const tool of tools) {
    assert.ok(tool.description.length <= 500)
    assert.doesNotMatch(JSON.stringify(tool.parameters), /"description":/u)
  }
  return { tools, system: request.messages[0]!.content }
}

export async function mixedAudioImage(runtime: QaAiRuntime) {
  const { tools } = await requestProposal(runtime, ['generate_audio', 'generate_image'])
  assert.deepEqual(tools.map((t) => t.name).sort(), ['generate_audio', 'generate_image'])
  const image = tools.find((t) => t.name === 'generate_image')!
  assert.deepEqual(image.parameters.properties.count, { type: 'integer', minimum: 1, maximum: 15 })
  assert.match(image.description, /不得自行拆成多次调用/u)
}

export async function mixedVideo(runtime: QaAiRuntime) {
  const { tools, system } = await requestProposal(runtime, [
    'generate_audio',
    'edit_image',
    'generate_video',
    'popost_render',
    'hypit_media_inspect',
  ])
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    'edit_image',
    'generate_audio',
    'generate_video',
    'hypit_media_inspect',
    'popost_render',
  ])
  const find = (name: string) => tools.find((t) => t.name === name)!
  const video = find('generate_video')
  assert.deepEqual(video.parameters.properties.seconds, { type: 'integer', minimum: -1, maximum: 30 })
  assert.deepEqual(video.parameters.properties.generateAudio, { type: 'boolean' })
  const instructions = video.description + system
  assert.match(instructions, /内部各镜头时长之和须等于本次视频总时长/u)
  assert.match(instructions, /仅在档案明确支持智能时长时使用/u)
  assert.match(instructions, /无背景音乐和无字幕要求写入 prompt/u)
  assert.match(instructions, /实际模型由所选已发布档案及锁定版本决定/u)
  assert.match(find('edit_image').description, /至少包含一张已授权且可用的图片/u)
  assert.match(find('popost_render').description, /按顺序为未指定画面的分镜绑定/u)
  assert.deepEqual(find('hypit_media_inspect').parameters.properties.action, {
    type: 'string',
    enum: ['probe', 'boundaries'],
  })
}
