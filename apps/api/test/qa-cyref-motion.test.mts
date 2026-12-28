import './support/cy-vision-stage.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const { ReferenceModelService } = (await import(
  new URL('../dist/reference-model.service.js', import.meta.url).href
)) as {
  ReferenceModelService: new (gateway: unknown) => {
    vision(
      actor: unknown,
      input: unknown,
      frames: unknown,
    ): Promise<{ status: number; body: { analysis: unknown } }>
  }
}

const actor = { workspaceId: 'w', projectId: 'p', ownerNamespace: 'n', workbench: 'cy', userId: 'u' }
const request = { profileKey: 'vision', idempotencyKey: 'key', reference: { startSeconds: 1, endSeconds: 6 } }
const motion = { path: '由左至右', easing: '渐慢停留', transition: '渐隐淡出', adaptation: '对应公园段' }
const analysis = {
  composition: '居中半身',
  typography: '粗黑标题',
  palette: '黑白配色',
  material: '纸张纹理',
  motions: [
    { from: 1, to: 1.2, ...motion },
    { from: 3, to: 3.4, ...motion },
  ],
}
const first = [1, 1.2, 1.4],
  second = [3, 3.2, 3.4]
function tool(seconds: number[], asset = 'reference') {
  return {
    text: '',
    toolCalls: [{ id: 'call-' + seconds[0], name: 'shotcraft_video_frames', arguments: { asset, seconds } }],
  }
}

type Part = { type: 'image_asset'; sample: { assetVersionId: string } } | { type: 'text'; text: string }

function run(outputs: unknown[]) {
  const calls: {
    input: { messages: { role: string; content: string | Part[] }[] }
    idempotencyKey: string
  }[] = []
  const client = {
    async listCapabilities() {
      return [{ profileKey: 'vision', available: true, capabilities: ['text.generate', 'vision.analyze'] }]
    },
    async submitInvocation(_caller: unknown, body: (typeof calls)[number]) {
      calls.push(body)
      return {
        replayed: false,
        invocation: { invocationId: 'test-' + calls.length, status: 'succeeded', output: outputs.shift() },
      }
    },
  }
  const frames = {
    video: [1.5, 5.7, 8.3],
    reference: [1.55, 2.65, 3.8, 4.9, 5.6],
    prompt: '甲\n乙 ',
    aliases: [],
    async preflight() {},
    async recheck() {},
    async extract(role: string, times: number[]) {
      return times.map((t) => ({
        actual: Math.round(t * 100) / 100,
        image: {
          type: 'image_asset',
          sample: {
            assetVersionId: 'av_' + role + Math.round(t * 100),
            digest: 'a'.repeat(64),
            mediaType: 'image/jpeg',
          },
        },
      }))
    },
  }
  const result = new ReferenceModelService({ forModel: () => client }).vision(actor, request, frames)
  return { calls, result }
}

test('CY-005 运动分析须由模型实际查看六个不同参考时刻并给出两组可核验的相邻运动', async () => {
  const { calls, result } = run([tool(first), tool(second), { text: JSON.stringify(analysis) }])
  const response = await result
  assert.equal(response.status, 200)
  assert.deepEqual(response.body.analysis, analysis)
  assert.equal(new Set(calls.map((c) => c.idempotencyKey)).size, 3)
  const images = calls[2]!.input.messages
    .flatMap((m) => (typeof m.content === 'string' ? [] : m.content))
    .filter((part) => part.type === 'image_asset')
  assert.deepEqual(
    images.map((part) => part.sample.assetVersionId),
    [
      'av_reference100',
      'av_reference120',
      'av_reference140',
      'av_reference300',
      'av_reference320',
      'av_reference340',
    ],
  )
  assert.ok(
    JSON.stringify(calls[2]!.input.messages).includes(
      '当前任务画面 reference，依次为 3.000 秒, 3.200 秒, 3.400 秒',
    ),
  )
})

test('CY-005 拒绝越界、未知源、四帧工具、重复时刻、冒用原片和虚构运动', async () => {
  const final = { structured: analysis }
  for (const outputs of [
    [tool([0.2]), final],
    [tool([6]), final],
    [tool(first, 'external'), final],
    [tool([...first, 2]), final],
    [tool(first), tool(first), final],
    [tool(first, 'video'), tool(second), final],
    [tool(first), tool(second), { structured: { ...analysis, material: '' } }],
    [
      tool(first),
      tool(second),
      { structured: { ...analysis, motions: [analysis.motions[0], analysis.motions[0]] } },
    ],
    [
      tool(first),
      tool(second),
      { structured: { ...analysis, motions: [analysis.motions[0], { ...motion, from: 3, to: 3.42 }] } },
    ],
    [tool([1, 1.2, 1.2001]), tool([3, 3.4, 3.4001]), final],
  ]) {
    await assert.rejects(run(outputs).result, { code: 'CY_REFERENCE_MODEL_OUTPUT_INVALID' })
  }
})

test('CY-005 空白风格字段不能作为成功结果进入研究历史', async () => {
  const output = { structured: { ...analysis, composition: '   ' } }
  await assert.rejects(run([tool(first), tool(second), output]).result, {
    code: 'CY_REFERENCE_MODEL_OUTPUT_INVALID',
  })
})

test('SH-AI-MODE 兼容取帧按原范围校验，拒绝混合协议和虚构回执', async () => {
  const frameCalls = [first, second].map((seconds) => ({
    name: 'shotcraft_video_frames',
    arguments: { asset: 'reference', seconds },
  }))
  const start = { frameCalls }
  const finish = { frameCalls: [], report: analysis }
  const output = (structured: unknown) => ({ structured, text: JSON.stringify(structured) })
  const { result, calls } = run([output(start), output(finish)])
  assert.deepEqual((await result).body.analysis, analysis)
  assert.equal(calls.length, 2)
  for (const bad of [
    { ...output(start), text: '{}' },
    { ...output(start), ...tool(first) },
    output({ ...start, report: analysis }),
    output({
      frameCalls: [{ name: 'shotcraft_video_frames', arguments: { asset: 'reference', seconds: [7] } }],
    }),
  ]) {
    await assert.rejects(run([bad, output(finish)]).result, { code: 'CY_REFERENCE_MODEL_OUTPUT_INVALID' })
  }
})

for (const [from, to, accepted] of [
  [1, 1.05, true],
  [1.1, 1.149999, false],
  [1.1, 1.15, true],
  [1.1, 1.150001, true],
  [1.1, 1.16, true],
  [1.1, 2.599999, true],
  [1.1, 2.6, true],
  [1.1, 2.600001, false],
  [1.22, 2.72, true],
] as const) {
  test(`CY-005 参考运动 ${from} → ${to} 秒${accepted ? '保留原时刻' : '越界拒绝'}`, async () => {
    const report = { ...analysis, motions: [{ ...motion, from, to }, analysis.motions[1]!] }
    const { result } = run([tool([from, to, 2.8]), tool(second), { structured: report }])
    if (!accepted) return assert.rejects(result, { code: 'CY_REFERENCE_MODEL_OUTPUT_INVALID' })
    const response = await result
    assert.equal(response.status, 200)
    assert.deepEqual(response.body.analysis, report)
  })
}

test('CY-005 两组运动起点至少相隔一秒，报时与实际帧偏差严格小于十五毫秒', async () => {
  for (const [start, end, accepted] of [
    [2.009999, 1.2, false],
    [2.01, 1.2, true],
    [2.010001, 1.2, true],
    [2.02, 1.185001, true],
    [2.02, 1.185, false],
    [2.02, 1.184999, false],
    [2.02, 1.214999, true],
    [2.02, 1.215, false],
    [2.02, 1.215001, false],
  ] as const) {
    const report = {
      ...analysis,
      motions: [
        { ...motion, from: 1.01, to: end },
        { ...motion, from: start, to: 2.4 },
      ],
    }
    const { result } = run([tool([1.01, 1.2, 1.4]), tool([start, 2.2, 2.4]), { structured: report }])
    if (accepted) assert.deepEqual((await result).body.analysis, report)
    else await assert.rejects(result, { code: 'CY_REFERENCE_MODEL_OUTPUT_INVALID' })
  }
})
