import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { connectGeneratedClient } from '@optisensus/database'
import { seedLAsset } from '../../../infrastructure/database/support/mp-005-assets.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import {
  projectModelsPath,
  startModelHarness,
  type ModelHarness,
  type ModelScenario,
} from './support/mp-005-harness.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'

let harness: ModelHarness
let sc: ModelScenario
let owner: string
let other: string
const first = { assetId: 'asset_vision_a', versionId: 'av_vision_a' }
const second = { assetId: 'asset_vision_b', versionId: 'av_vision_b' }
const system = { role: 'system', content: ' 保留\n格式 ' }
const user = { role: 'user', content: ' 对照甲乙\n' }
const request = {
  purpose: 'text.generate',
  profileKey: 'vision',
  idempotencyKey: 'vision-1',
  parameters: {},
  input: { messages: [system, user] },
}
const body = { ...request, references: [second, first] }

before(async () => {
  harness = await startModelHarness()
  sc = await harness.newScenario('ic')
  owner = (await harness.createProject(sc, '合成图片甲')).id
  other = (await harness.createProject(sc, '合成图片乙')).id
  const { account, workspaceId, namespace } = sc.group
  seedLProfile(harness.simulator, namespace, {
    profileKey: 'vision',
    modelId: 'synthetic-vision',
    capabilities: ['text.generate', 'vision.analyze'],
    parameters: {},
  })
  await configureTestModelBudget(harness.base, account, {
    entitlementId: openingIdFor(namespace),
    workspaceId,
    workbench: 'ic',
    operation: 'text.generate',
    model: 'synthetic-vision',
  })
  const db = await connectGeneratedClient(
    'business',
    harness.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!,
  )
  try {
    const base = { projectId: owner, workspaceId, ownerNamespace: namespace }
    await seedLAsset(db, { ...base, ...first, contentType: 'image/png', digest: 'a'.repeat(64) })
    await seedLAsset(db, {
      ...base,
      ...second,
      contentType: 'image/jpeg',
      digest: 'b'.repeat(64),
      reference: { projectId: other, state: 'active' },
    })
    await seedLAsset(db, { ...base, assetId: 'movie', versionId: 'av_video', contentType: 'video/mp4' })
  } finally {
    await db.$disconnect()
  }
})
after(async () => {
  await harness?.close()
})

function post(projectId: string, payload: unknown) {
  return harness.request(projectModelsPath(sc, projectId, '/vision'), {
    method: 'POST',
    body: payload,
    cookie: sc.group.account.cookie,
  })
}

function submissions() {
  return harness.simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
}
test('通用模型与流式入口拒绝绕过项目授权的内部素材和外部地址', async () => {
  const image = {
    type: 'image_asset',
    sample: { assetVersionId: first.versionId, digest: 'a'.repeat(64), mediaType: 'image/png' },
  }
  const start = harness.simulator.requests.length
  for (const stream of [false, true]) {
    for (const input of [
      { messages: [{ role: 'user', content: [{ type: 'text', text: '看图' }, image] }] },
      {
        messages: [
          {
            role: 'user',
            content: [{ type: 'image_url', image_url: { url: 'https://example.invalid/img' } }],
          },
        ],
      },
      { ocr: { sample: image.sample } },
      { generation: { references: [image.sample] } },
      { depth: { sample: image.sample } },
      ...['video-depth', 'separate-voice', 'detect-voice-activity'].map((kind) => ({
        mediaTool: { kind, sample: image.sample },
      })),
      { assetVersionId: first.versionId },
      { audioUrl: 'https://example.invalid/media' },
    ]) {
      const response = await harness.api(sc, stream ? '/invocations/stream' : '/invocations', {
        method: 'POST',
        body: { ...request, input: { ...input, stream } },
      })
      assert.equal(response.status, 400, response.text)
      assert.equal((response.body as { code: string }).code, 'INVALID_INPUT')
    }
  }
  assert.equal(harness.simulator.requests.length, start)
})

test('项目识图在创建调用前拒绝错项目、错误版本、非图片和伪造的平台参数', async () => {
  const start = submissions().length
  assert.equal((await post(other, body)).status, 403)
  assert.equal(
    (await post(owner, { ...body, references: [{ ...first, versionId: second.versionId }] })).status,
    403,
  )
  for (const references of [
    [],
    Array.from({ length: 9 }, () => first),
    [{ ...first, digest: 'a'.repeat(64) }],
    [{ assetId: 'movie', versionId: 'av_video' }],
  ]) {
    assert.equal((await post(owner, { ...body, references })).status, 400)
  }
  assert.equal((await post(owner, { ...body, input: { messages: [user], ocr: {} } })).status, 400)
  assert.equal(submissions().length, start)
})

test('项目识图只传有权版本与摘要，保留图片顺序、原始文本、借用授权和同键重放', async () => {
  const start = submissions().length
  const actual = await post(owner, body)
  assert.equal(actual.status, 202, actual.text)
  assert.equal(submissions().length, start + 1)
  const sent = submissions().at(-1)?.body as { input: unknown }
  assert.deepEqual(sent.input, {
    messages: [
      system,
      {
        role: 'user',
        content: [
          { type: 'text', text: user.content },
          {
            type: 'image_asset',
            sample: { assetVersionId: second.versionId, digest: 'b'.repeat(64), mediaType: 'image/jpeg' },
          },
          {
            type: 'image_asset',
            sample: { assetVersionId: first.versionId, digest: 'a'.repeat(64), mediaType: 'image/png' },
          },
        ],
      },
    ],
  })
  assert.doesNotMatch(actual.text, /av_vision_|asset_vision_|base64,|data:image/u)
  assert.equal((await post(owner, body)).status, 200)
  assert.equal(submissions().length, start + 1, '同一张图原键回读不得再次送单')
  assert.equal((await post(owner, { ...body, references: [first, second] })).status, 409)
  assert.equal((await post(other, { ...body, idempotencyKey: 'borrowed', references: [second] })).status, 202)
})

test('IC-003 看图查询须有本地原单证据，查无、错版、错项目和撤权都不补投', async () => {
  const start = submissions().length
  const order = { ...body, references: [second], idempotencyKey: 'recover-vision-order' }
  const read = (pid = owner, payload: unknown = order) =>
    harness.request(projectModelsPath(sc, pid, '/vision/recover'), {
      method: 'POST',
      body: payload,
      cookie: sc.group.account.cookie,
    })
  assert.equal((await read()).status, 404)
  assert.equal(submissions().length, start)
  const submitted = await post(owner, order)
  assert.equal(submitted.status, 202, submitted.text)
  const id = (submitted.body as { invocation: { invocationId: string } }).invocation.invocationId
  const readback = await read()
  assert.equal(readback.status, 200, readback.text)
  assert.equal((readback.body as { invocation: { invocationId: string } }).invocation.invocationId, id)
  assert.equal((await read(other)).status, 409)
  assert.equal((await read(owner, { ...order, references: [first] })).status, 409)
  harness.simulator.failNextLookup(404, 'MODEL_INVOCATION_NOT_FOUND')
  assert.equal((await post(owner, order)).status, 404)
  await harness.restart()
  assert.equal((await read()).status, 200)
  harness.simulator.setAuthorization(sc.group.namespace, 'vision', 'revoked', null)
  try {
    assert.equal((await read()).status, 403)
  } finally {
    harness.simulator.setAuthorization(sc.group.namespace, 'vision', 'active', null)
  }
  assert.equal(submissions().length, start + 1)
})

test('\u767b\u5f55\u3001\u9879\u76ee\u6743\u9650\u548c\u7eaf\u6587\u672c\u6821\u9a8c\u5148\u4e8e\u8bc6\u56fe\u6388\u6743\uff0c\u9519\u8bef\u8bf7\u6c42\u4e0d\u67e5\u8be2\u5e73\u53f0', async () => {
  const viewer = await harness.addViewer(sc)
  const path = projectModelsPath(sc, owner, '/vision')
  const start = harness.simulator.requests.length
  assert.equal((await harness.request(path, { method: 'POST', body })).status, 401)
  assert.equal((await harness.request(path, { method: 'POST', body, cookie: viewer.cookie })).status, 403)
  for (const messages of [
    [user, system],
    [system],
    [user, user],
    [],
    [{ ...user, content: '\u7a7a\ud800' }],
    [{ ...user, content: '  ' }],
    [{ ...user, content: '\u56fe'.repeat(44_000) }],
    [{ ...user, content: [{ type: 'image_asset', sample: {} }] }],
    [{ ...user, external: true }],
  ]) {
    assert.equal((await post(owner, { ...body, input: { messages } })).status, 400)
  }
  assert.equal(harness.simulator.requests.length, start)
})
