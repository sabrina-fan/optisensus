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
  assert.equal(
    video.description,
    '创建视频节点和来源连线的提案。sourceNodeIds 只放真实直接来源，独立生成必须传空数组；其中图片、视频、音频分别按各自顺序编号。仅提出请求，须用户单独确认；每轮限一项。' +
      '。prompt：完整视频提示词，可包含多个内部镜头。有已确认定稿且用户未要求修改时，直接完整填入定稿，不得摘要、删减或另写一版；保留镜头顺序、时间区间、对白/旁白全文和资产引用说明。各镜头时长之和须等于本次视频总时长；不能将各镜统一改成默认 videoSeconds，也不因有分镜就强制拆成多个生成任务。' +
      '。sourceNodeIds：按本次实际直接来源的引用顺序传入；文本不占媒体编号，图片、视频、音频分别按各自顺序编号，只放已授权且可用的直接来源；独立生成必须传空数组 []，不得省略' +
      '。seconds：本次视频任务的总时长（秒），不是每个内部镜头的时长。按所选档案的合法范围或离散值填写已确认时长；仅省略时使用档案默认值，不得把默认值当成上限。-1 仅用于支持智能时长的模型。必填且无默认时须提供' +
      '。model：当前视频模型名称，仅用于标注；实际使用所选档案锁定的模型，不覆盖配置',
  )
  assert.ok(
    system
      .split('\n')
      .includes(
        'generate_video.generateAudio：仅在用户明确要求本次启用视频音频或将整个视频静音时传入。其余情况省略，沿用所选档案的默认值。无背景音乐和无字幕要求写入 prompt',
      ),
  )
  assert.match(find('edit_image').description, /至少包含一张已授权且可用的图片/u)
  assert.match(find('popost_render').description, /按顺序为未指定画面的分镜绑定/u)
  assert.deepEqual(find('hypit_media_inspect').parameters.properties.action, {
    type: 'string',
    enum: ['probe', 'boundaries'],
  })
}
