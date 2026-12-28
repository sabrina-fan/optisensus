import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import type { ModelInvocationInput } from '../src/mp-005-contract.ts'

type Gateway = ReturnType<typeof capture>
type Service = new (gateway: Gateway) => {
  propose(input: unknown): Promise<{ content: unknown }>
}
const { ReferenceModelService } = (await import(
  new URL('../dist/reference-model.service.js', import.meta.url).href
)) as { ReferenceModelService: Service }

const common = {
  scope: { workspaceId: 'w', ownerNamespace: 'n', projectId: 'p', workbench: 'cy' },
  userId: 'u',
  requestKey: 'fixed',
  parameters: {},
  profileKey: 'style-default',
}

function capture(output: unknown, status = 'succeeded') {
  const calls: ModelInvocationInput[] = []
  return {
    calls,
    forModel: () => ({
      async submitInvocation(caller: unknown, request: ModelInvocationInput) {
        assert.deepEqual(caller, { ownerNamespace: 'n', actorId: 'u' })
        calls.push(request)
        return { replayed: false, invocation: { status, output } }
      },
    }),
  }
}

// 新协议独立手写期望。原工程按 developerInstructions、turn 输入和图片分别对照。
function check(request: ModelInvocationInput, purpose: string, name: string, system: string, user: string) {
  assert.equal(request.purpose, purpose)
  const expected = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
  const actual = request.input.messages as typeof expected
  for (const [i, msg] of expected.entries()) {
    const bytes = Buffer.from(actual[i]!.content)
    const want = Buffer.from(msg.content)
    const index = want.findIndex((b, j) => bytes[j] !== b)
    assert.ok(bytes.equals(want), msg.role + ' UTF-8 首差 ' + (index < 0 ? want.length : index))
    console.info(purpose, msg.role, createHash('sha256').update(want).digest('hex'))
  }
  assert.deepEqual(actual, expected)
  const format = request.input.responseFormat as { type: string; name: string }
  assert.equal(format.type, 'json_schema')
  assert.equal(format.name, name)
}

const interval = { startSeconds: 1, endSeconds: 6, sampling: 'proposal' }
const source = { assetId: 'a', versionId: 'v', fileName: '繁"體.mp4', name: '甲\n乙 ', durationSeconds: 10 }
const times = ['31/20', '53/20', '19/5', '49/10', '28/5']
const frames = [0.11, 0.33, 0.56, 0.78, 0.92].map((fraction, index) => ({
  index,
  fraction,
  requestedSeconds: times[index],
  actualSeconds: times[index],
  output: { width: 320, height: 180, sha256: String(index).repeat(64) },
}))
const analysis = { source, interval, probe: { width: 640, height: 360 }, frames }
const style = {
  title: '园',
  summary: '片尾',
  layoutKey: 'stage-dark',
  palette: ['#123456', '#ffffff'],
  typography: '黑体',
  motionNotes: ['推近'],
  citations: [{ frameIndex: 4, note: '末帧' }],
}

test('CY-005 五帧出站保留引号、换行与尾空格，能解析第五帧引用', async () => {
  const gateway = capture({ text: JSON.stringify(style) })
  const response = await new ReferenceModelService(gateway).propose({
    ...common,
    analysis,
    parameters: { tone: 'clean' },
  })
  assert.deepEqual(response.content, style)
  assert.equal(gateway.calls.length, 1)
  const call = gateway.calls[0]!
  assert.equal(call.profileKey, 'style-default')
  assert.deepEqual(call.parameters, { tone: 'clean' })
  const brief = {
    reference: {
      assetId: 'a',
      versionId: 'v',
      fileName: '繁"體.mp4',
      name: '甲\n乙 ',
      durationSeconds: 10,
      interval: { startSeconds: 1, endSeconds: 6, sampling: 'proposal' },
      width: 640,
      height: 360,
    },
    frames: times.map((time, frameIndex) => ({
      frameIndex,
      fraction: [0.11, 0.33, 0.56, 0.78, 0.92][frameIndex],
      requestedSeconds: time,
      actualSeconds: time,
      width: 320,
      height: 180,
      sha256: String(frameIndex).repeat(64),
    })),
  }
  check(
    call,
    'style.propose',
    'cy_style_proposal',
    '你是短视频视觉风格研究助手。根据参考片区间与关键帧摘要，输出可追溯的风格提案。仅在已知目标动画时间轴时可用 frame 指定从 0 开始的展示帧号，不能用参考片引用序号代替。',
    '请基于以下合成参考分析素材生成风格提案，citations 必须引用提供的 frameIndex：\n' + JSON.stringify(brief),
  )
})

test('CY-005 空结果、重复引用和四帧越界不采纳，取消不重发', async () => {
  for (const [status, output] of [
    ['succeeded', { text: '' }],
    ['succeeded', { structured: style, text: '{}' }],
    ['succeeded', { structured: { ...style, citations: Array(2).fill({ frameIndex: 0, note: '重复' }) } }],
    ['cancelled', { structured: style }],
  ] as const) {
    const gateway = capture(output, status)
    await assert.rejects(
      new ReferenceModelService(gateway).propose({
        ...common,
        analysis: { ...analysis, frames: frames.slice(0, 4) },
      }),
      { code: status === 'cancelled' ? 'CY_REFERENCE_MODEL_FAILED' : 'CY_REFERENCE_MODEL_OUTPUT_INVALID' },
    )
    assert.equal(gateway.calls.length, 1)
  }
})

type PatchService = new (gateway: Gateway) => { generatePatch(input: unknown): Promise<{ patch: unknown }> }
const { EditRevisionModelService } = (await import(
  new URL('../dist/edit-revision-model.service.js', import.meta.url).href
)) as { EditRevisionModelService: PatchService }
const replacementAsset = { assetId: 'next', versionId: 'new', fileName: '替換"甲.png' }
const template = { templateId: 't', version: 1, snapshotHash: 'e'.repeat(64), name: '甲' }
const edit = { command: 'revise-final', flowVersion: 3, slot: 'B', outputVersionId: 'out' }
const patch = { summary: '换图', operations: [{ op: 'replace_asset', assetId: 'next', versionId: 'new' }] }
const base = {
  ...common,
  profileKey: 'recipe-patch-default',
  editFlowId: 'flow',
  edit,
  template,
  replacementAsset,
  revision: { revision: 2, recipe: { title: '原片' } },
  prompt: '标题改为“甲”  ',
  annotations: [],
}

function historicalPatch(gateway: Gateway) {
  return new EditRevisionModelService(gateway).generatePatch({
    ...base,
    annotations: [
      {
        id: 'n',
        body: '繁體\n"乙"',
        targetRevision: 1,
        targetFlowVersion: 2,
        historicalOnly: false,
        attachments: [
          {
            sequence: 1,
            kind: 'player_capture',
            versionId: 'img',
            sourceVersionId: 'old',
            savedSeconds: '1.235',
            marker: 'm',
            isHistorical: false,
          },
        ],
      },
    ],
  })
}

test('CY-007 再次换图按原播放器序号定位，保留帧前空格与历史版本', async () => {
  const gateway = capture({ structured: patch })
  const result = await historicalPatch(gateway)
  assert.deepEqual(result.patch, patch)
  assert.equal(gateway.calls.length, 1)
  const call = gateway.calls[0]!
  assert.equal(call.profileKey, 'recipe-patch-default')
  assert.deepEqual(call.parameters, {})
  const messages = call.input.messages as { content: string }[]
  const body = messages[1]!.content.split('修改要求：')[1]!.split('\n上下文：')[0]!
  assert.equal(
    createHash('sha256').update(body).digest('hex'),
    '06740e8b976ac38692bc496538460131d4ad6dfa20d76a4bf0b1cf51d9949ba1',
  )
  // task_codex.py:825–841 的播放器定位文案是保留的行为数据。
  const feedback =
    '标题改为“甲”  \n\n播放器取帧（图片序号、所用版本和播放器时间，仅用于定位）：[{"image": 1, "seconds": 1.235, "version": "old"}]'
  const context = {
    currentRevision: 2,
    template,
    recipe: { title: '原片' },
    edit,
    annotations: [
      {
        id: 'n',
        targetRevision: 1,
        historicalOnly: true,
        body: '繁體\n"乙"',
        attachments: [
          {
            sequence: 1,
            image: 1,
            savedSeconds: '1.235',
            versionId: 'img',
            sourceVersionId: 'old',
            label: '1.24 秒 · old',
            marker: 'm',
            isHistorical: true,
          },
        ],
      },
    ],
    replacementAsset,
  }
  check(
    call,
    'recipe.patch',
    'cy_recipe_patch',
    '你是 CY·Studio 结构化改片配方助手。仅允许输出符合 JSON Schema 的声明式补丁（set_title、set_timeline、replace_asset），严禁输出任何 Shell 命令、脚本或文件路径。',
    '请基于以下版本化模板与当前配方上下文生成结构化补丁。\n修改要求：' +
      feedback +
      '\n上下文：' +
      JSON.stringify(context),
  )
})

test('CY-007 网关按 UTF-8 计 32 KiB，超出一字节不出站', async () => {
  const gateway = capture(patch)
  const service = new EditRevisionModelService(gateway)
  const send = (body: string) =>
    service.generatePatch({
      ...base,
      annotations: [{ id: 'a', body, targetFlowVersion: 3, attachments: [] }],
    })
  await send('')
  const overhead = Buffer.byteLength(JSON.stringify(gateway.calls[0]!.input))
  for (const size of [32767, 32768, 32769]) {
    const n = size - overhead
    const result = send('字'.repeat(Math.floor(n / 3)) + 'a'.repeat(n % 3))
    if (size > 32768) await assert.rejects(result, { code: 'EDIT_REVISION_INVALID_INPUT' })
    else await result
  }
  assert.deepEqual(
    gateway.calls.slice(1).map((c) => Buffer.byteLength(JSON.stringify(c.input))),
    [32767, 32768],
  )
})

test('CY-007 无附图的三阶段请求分别带当前目标，空回执不能生成补丁', async () => {
  const stages = [
    { command: 'revise-layout', flowVersion: 1, slot: null, outputVersionId: null },
    { command: 'revise-sample', flowVersion: 2, slot: 'B', outputVersionId: 's' },
    { command: 'revise-final', flowVersion: 3, slot: 'B', outputVersionId: 'f' },
  ]
  for (const stage of stages) {
    const gateway = capture({})
    const service = new EditRevisionModelService(gateway)
    await assert.rejects(service.generatePatch({ ...base, edit: stage, replacementAsset: null }), {
      code: 'EDIT_REVISION_PATCH_INVALID',
    })
    assert.equal(gateway.calls.length, 1)
    const context = {
      currentRevision: 2,
      template,
      recipe: { title: '原片' },
      edit: stage,
      annotations: [],
      replacementAsset: null,
    }
    check(
      gateway.calls[0]!,
      'recipe.patch',
      'cy_recipe_patch',
      '你是 CY·Studio 结构化改片配方助手。仅允许输出符合 JSON Schema 的声明式补丁（set_title、set_timeline、replace_asset），严禁输出任何 Shell 命令、脚本或文件路径。',
      '请基于以下版本化模板与当前配方上下文生成结构化补丁。\n修改要求：标题改为“甲”\n上下文：' +
        JSON.stringify(context),
    )
  }
})
