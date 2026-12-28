import { checkOriginalVision } from './support/edit-revision-original-vision.mts'
import { checkPatchFrames } from './support/edit-revision-frames.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkLongPrompt } from './support/edit-revision-long-prompt.mts'
import { checkPatchSelection } from './support/edit-revision-selection.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { animationContextOf } from './support/animation-http-flow.mts'
import {
  approveStage,
  createEditFixture,
  createLayoutFlow,
  editOf,
} from './support/edit-approval-http-flow.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import { revReq, seedPatchProfiles } from './support/edit-revision-http-flow.mts'
import { createHash } from 'node:crypto'
import type { ModelInvocationInput } from '../src/mp-005-contract.ts'

const system =
  '你是 CY·Studio 结构化改片配方助手。仅允许输出符合 JSON Schema 的声明式补丁（set_title、set_timeline、replace_asset），严禁输出任何 Shell 命令、脚本或文件路径。'

function compareMessages(request: ModelInvocationInput, user: string) {
  assert.equal(request.purpose, 'recipe.patch')
  assert.equal(request.profileKey, 'recipe-patch-default')
  assert.deepEqual(request.parameters, {})
  const format = request.input.responseFormat as { type: string; name: string }
  assert.equal(format.type, 'json_schema')
  assert.equal(format.name, 'cy_recipe_patch')
  const expected = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
  const actual = request.input.messages as typeof expected
  assert.equal(actual.length, 2)
  for (const [i, msg] of expected.entries()) {
    const bytes = Buffer.from(actual[i]!.content)
    const want = Buffer.from(msg.content)
    const digest = createHash('sha256').update(bytes).digest('hex')
    const offset = want.findIndex((byte, index) => bytes[index] !== byte)
    console.info(msg.role, digest)
    assert.ok(bytes.equals(want), `UTF-8 ${msg.role} 首差字节 ${offset < 0 ? want.length : offset}`)
  }
  assert.deepEqual(actual, expected)
}

async function setup(env: ApiHttpTestEnvironment) {
  const ctx = animationContextOf(env)
  const { target, template, snapshot, proposalId } = await createEditFixture(ctx, 'cy007parity')
  const sim = env.modelsSimulator!
  seedPatchProfiles(sim, target.group.namespace)
  const submits = () => sim.requests.filter((r) => r.method === 'POST' && r.path.endsWith('/invocations'))
  const layout = await createLayoutFlow(ctx, target, snapshot.snapshotId, proposalId)
  const req = (path: string, body?: unknown) =>
    revReq(ctx, target, layout.editId, path, body ? { method: 'POST', body } : {})
  const base = {
    templateId: template.templateId,
    templateVersion: template.version,
    profileKey: 'recipe-patch-default',
    parameters: {},
    prompt: '  标题改为“甲”  ',
    annotationIds: [],
    expectedRevision: 1,
  }
  const read = async () => {
    const res = await req('/revisions')
    assert.equal(res.status, 200, res.text)
    return (
      res.body as {
        workspace: {
          currentRevision: { recipe: unknown; renders: { outputVersionId: string; outputSha256: string }[] }
          patches: unknown[]
          revisions: unknown[]
        }
      }
    ).workspace
  }
  const initial = await read()
  const context = {
    currentRevision: 1,
    template: {
      templateId: template.templateId,
      version: template.version,
      snapshotHash: template.snapshotHash,
      name: template.name,
    },
    recipe: initial.currentRevision.recipe,
  }
  return { ctx, target, proposalId, snapshot, submits, layout, req, base, read, initial, context }
}
type Scenario = Awaited<ReturnType<typeof setup>>

async function checkStages(s: Scenario) {
  const { base, req, submits, context, ctx, target, layout } = s
  const body = { ...base, expectedFlowVersion: 1, idempotencyKey: 'parity-layout' }
  const result = await req('/patches/generate', body)
  assert.equal(result.status, 201, result.text)
  compareMessages(
    submits()[0]!.body as ModelInvocationInput,
    '请基于以下版本化模板与当前配方上下文生成结构化补丁。\n修改要求：标题改为“甲”\n上下文：' +
      JSON.stringify({
        ...context,
        edit: { command: 'revise-layout', flowVersion: 1, slot: null, outputVersionId: null },
        annotations: [],
        replacementAsset: null,
      }),
  )

  const sample = editOf(
    await approveStage(ctx, target, layout.editId, { stage: 'screenshots', version: 1, slot: 'B' }),
  )
  const preview = sample.sample!.outputVersionId
  const generate = '/patches/generate'
  const sampleReq = { ...base, expectedFlowVersion: 2, idempotencyKey: 'parity-sample' }
  const sampleRes = await req(generate, sampleReq)
  assert.equal(sampleRes.status, 201, sampleRes.text)
  compareMessages(
    submits()[1]!.body as ModelInvocationInput,
    '请基于以下版本化模板与当前配方上下文生成结构化补丁。\n修改要求：标题改为“甲”\n上下文：' +
      JSON.stringify({
        ...context,
        edit: { command: 'revise-sample', flowVersion: 2, slot: 'B', outputVersionId: preview },
        annotations: [],
        replacementAsset: null,
      }),
  )
  const prior = await annotate(s, 2, '样片阶段批注', preview, '0.5')
  const final = editOf(await approveStage(ctx, target, layout.editId, { stage: 'sample', version: 2 }))
  return { prior, preview, output: final.final!.outputVersionId, sha: final.final!.outputSha256 }
}

async function annotate(
  s: Scenario,
  targetFlowVersion: number,
  text: string,
  sourceVersionId: string,
  seconds: string,
) {
  const image = s.snapshot.input.asset
  const res = await s.req('/annotations', {
    body: text,
    targetRevision: 1,
    targetFlowVersion,
    attachments: [
      {
        id: 'capture-' + seconds,
        kind: 'player_capture',
        assetId: image.assetId,
        versionId: image.versionId,
        sourceVersionId,
        seconds,
        width: 160,
        height: 90,
      },
    ],
  })
  assert.equal(res.status, 201, res.text)
  return (res.body as { annotationId: string }).annotationId
}
async function checkFinal(s: Scenario, preview: string, output: string) {
  const { snapshot, base, req, submits, read, initial, context } = s
  const generate = '/patches/generate'
  const image = snapshot.input.asset
  const older = await annotate(s, 3, '样片 “乙”', preview, '2')
  const newer = await annotate(s, 3, '成片\n甲', output, '1.235')
  const finalReq = {
    ...base,
    expectedFlowVersion: 3,
    idempotencyKey: 'parity-final',
    annotationIds: [newer, older],
  }
  const saved = await req(generate, finalReq)
  assert.equal(saved.status, 201, saved.text)
  const annotations = expectedAttachments({ newer, older, output, preview, version: image.versionId })
  // CY-Studio app/web/task-codex.js:322 and task_codex.py:826, location text is product data.
  const feedback = `标题改为“甲”  \n\n播放器取帧（图片序号、所用版本和播放器时间，仅用于定位）：[{"image": 1, "seconds": 1.235, "version": "${output}"}, {"image": 2, "seconds": 2, "version": "${preview}"}]`
  const expected = {
    ...context,
    edit: { command: 'revise-final', flowVersion: 3, slot: 'B', outputVersionId: output },
    annotations,
    replacementAsset: null,
  }
  compareMessages(
    submits()[2]!.body as ModelInvocationInput,
    `请基于以下版本化模板与当前配方上下文生成结构化补丁。\n修改要求：${feedback}\n上下文：${JSON.stringify(expected)}`,
  )
  const replay = await req(generate, finalReq)
  assert.equal(replay.status, 200, replay.text)
  assert.equal((replay.body as { patchId: string }).patchId, (saved.body as { patchId: string }).patchId)
  assert.equal((await req(generate, { ...finalReq, annotationIds: [older, newer] })).status, 409)
  assert.equal(submits().length, 3)
  const reopened = await read()
  assert.equal(reopened.patches.length, 3)
  assert.equal(reopened.revisions.length, 1)
  assert.deepEqual(reopened.currentRevision.recipe, initial.currentRevision.recipe)
  return { newer, older }
}

function expectedAttachments({
  newer,
  older,
  output,
  preview,
  version,
}: {
  newer: string
  older: string
  output: string
  preview: string
  version: string
}) {
  const currentMarker = `[cy-frame seq=1 seconds=1.235 version=${version}]`
  const priorMarker = `[cy-frame seq=1 seconds=2.000 version=${version}]`
  return [
    {
      id: newer,
      targetRevision: 1,
      historicalOnly: false,
      body: '成片\n甲 ' + currentMarker,
      attachments: [
        {
          sequence: 1,
          image: 1,
          savedSeconds: '1.235',
          versionId: version,
          sourceVersionId: output,
          label: '1.24 秒 · ' + output,
          marker: currentMarker,
          isHistorical: false,
        },
      ],
    },
    {
      id: older,
      targetRevision: 1,
      historicalOnly: true,
      body: '样片 “乙” ' + priorMarker,
      attachments: [
        {
          sequence: 1,
          image: 2,
          savedSeconds: '2.000',
          versionId: version,
          sourceVersionId: preview,
          label: '2.00 秒 · ' + preview,
          marker: priorMarker,
          isHistorical: true,
        },
      ],
    },
  ]
}

async function checkReplacement(s: Scenario, output: string) {
  const { assetId, versionId, fileName } = s.snapshot.input.asset
  const result = await s.req('/patches/generate', {
    ...s.base,
    expectedFlowVersion: 3,
    idempotencyKey: 'replacement-check',
    replacementAsset: { assetId, versionId },
    prompt: '  核对素材\n示例 sk-0000000000000000  ',
  })
  assert.equal(result.status, 201)
  const expected = {
    ...s.context,
    edit: { command: 'revise-final', flowVersion: 3, slot: 'B', outputVersionId: output },
    annotations: [],
    replacementAsset: { assetId, versionId, fileName },
  }
  compareMessages(
    s.submits().at(-1)!.body as ModelInvocationInput,
    '请基于以下版本化模板与当前配方上下文生成结构化补丁。\n修改要求：核对素材\n示例 [已隐藏]\n上下文：' +
      JSON.stringify(expected),
  )
  assert.equal((await s.read()).revisions.length, 1)
}

async function invalidReceipt(
  scenario: Scenario,
  sim: NonNullable<ApiHttpTestEnvironment['modelsSimulator']>,
) {
  const profileKey = 'recipe-patch-invalid'
  seedLProfile(sim, scenario.target.group.namespace, {
    profileKey,
    modelId: 'vendor-structured-badjson',
    purpose: 'recipe.patch',
    parameters: {},
  })
  const res = await scenario.req('/patches/generate', {
    ...scenario.base,
    profileKey,
    expectedFlowVersion: 3,
    idempotencyKey: 'bad-json',
  })
  assert.equal(res.status, 502)
  assert.equal((res.body as { code: string }).code, 'EDIT_REVISION_MODEL_FAILED')
  const workspace = await scenario.read()
  assert.equal(workspace.patches.length, 3)
  assert.equal(workspace.revisions.length, 1)
}

test('CY-007 业务改片出口按审批阶段携带当前版本，预览与重放保留原片', { timeout: 150000 }, async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'cy007parity',
    label: 'CY-007 parity',
    media: true,
    models: true,
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  try {
    const scenario = await setup(env)
    const { prior, preview, output, sha } = await checkStages(scenario)
    env.modelsSimulator!.loseNextResponseAfterCommit()
    const ids = await checkFinal(scenario, preview, output)
    const sim = env.modelsSimulator!
    assert.equal(
      sim.requests.filter((r) => r.method === 'GET' && r.path.endsWith('/invocations/lookup')).length,
      1,
    )
    assert.equal(sim.operations.filter((op) => op.kind === 'submit').length, 3)
    await t.test('网关拒绝非 JSON 回执，保留旧片', async () => {
      await invalidReceipt(scenario, sim)
    })
    await t.test('成片重开后，样片阶段附图只定位，旧片摘要不变', async () => {
      const res = await scenario.req('/patches/generate', {
        ...scenario.base,
        annotationIds: [prior],
        expectedFlowVersion: 3,
        idempotencyKey: 'earlier-stage',
      })
      assert.equal(res.status, 201)
      const packet = scenario.submits().at(-1)!.body as ModelInvocationInput
      const message = (packet.input.messages as { content: string }[])[1]!.content
      assert.ok(message.includes('"historicalOnly":true'))
      assert.ok(message.includes('"isHistorical":true'))
      const current = (await scenario.read()).currentRevision
      assert.equal(current.renders.find((r) => r.outputVersionId === output)?.outputSha256, sha)
    })
    await t.test('替换素材上下文和合成敏感串脱敏', () => checkReplacement(scenario, output))
    await t.test('输入框与消息字节上限', () => checkBoundaries(scenario))
    await t.test('新版说明 14000 字完整送达并可重开，超一字不发单', () => checkLongPrompt(scenario))
    await t.test('改片按台选档案继承参数，单次覆盖与同键重放隔离', () => checkPatchSelection(scenario, sim))
    await t.test('视觉档案仅接收选中的当前画面，历史图只定位，重放不再发单', () =>
      checkPatchFrames(scenario, sim, ids, (seconds) => annotate(scenario, 3, '补充画面', output, seconds)),
    )
    await t.test('原版视觉按勾选顺序发送旧帧、静态图和当前图，重放不重复', () =>
      checkOriginalVision(scenario, env),
    )
  } finally {
    await env.stop()
  }
})

async function checkBoundaries(s: Scenario) {
  const { req, base, submits, read, context } = s
  const generate = '/patches/generate'
  const before = submits().length
  const input = { ...base, expectedFlowVersion: 3, idempotencyKey: 'parity-length' }
  for (const prompt of ['  ', 'x'.repeat(4001), '文'.repeat(14000)]) {
    const invalid = await req(generate, { ...input, prompt })
    assert.equal(invalid.status, 400)
  }
  assert.equal(submits().length, before)
  // The existing project_edit_patches_prompt_check caps the persisted prompt at 4000.
  const prompt = 'x'.repeat(4000)
  const ok = await req(generate, { ...input, prompt })
  assert.equal(ok.status, 201, ok.text)
  const edit = (await read()).currentRevision
  assert.deepEqual(edit.recipe, context.recipe)
  const invocation = submits()[before]!.body as ModelInvocationInput
  const longNote = await req('/annotations', {
    body: '文'.repeat(9000),
    targetRevision: 1,
    targetFlowVersion: 3,
    attachments: [],
  })
  assert.equal(longNote.status, 201)
  const annotationIds = [(longNote.body as { annotationId: string }).annotationId]
  const withNote = { ...input, annotationIds }
  const seed = await req(generate, { ...withNote, prompt: 'x', idempotencyKey: 'measure-envelope' })
  assert.equal(seed.status, 201)
  const overhead =
    Buffer.byteLength(JSON.stringify((submits().at(-1)!.body as ModelInvocationInput).input)) - 1
  for (const size of [32767, 32768, 32769]) {
    const room = size - overhead
    const text = '文'.repeat(Math.floor(room / 3)) + 'x'.repeat(room % 3)
    const result = await req(generate, { ...withNote, prompt: text, idempotencyKey: 'bytes-' + size })
    assert.equal(result.status, size > 32768 ? 400 : 201)
    if (size <= 32768)
      assert.equal(
        Buffer.byteLength(JSON.stringify((submits().at(-1)!.body as ModelInvocationInput).input)),
        size,
      )
  }
  assert.equal(submits().length, before + 4)
  const messages = invocation.input.messages as { content: string }[]
  assert.ok(messages[1]!.content.includes('修改要求：' + prompt + '\n上下文：'))
}
