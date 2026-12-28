import { syntheticVideo } from './support/preview-http-flow.mts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { assetsPath, createGroupProject, referenceOf, uploadNewAsset } from './support/assets-http-flow.mts'
import { analysisOf, assertError, createReferenceProposal } from './support/reference-http-asserts.mts'
import {
  createReferenceScenario,
  frameSubmissions,
  referenceContext,
  referenceRequest,
  seedStyleProfile,
} from './support/reference-http-flow.mts'

// QA-AI edittext CY-005 的 10 秒片 [1,6]。仅验证 style.propose 摘要，不能证明原工程图文等价。
const times = ['31/20', '53/20', '19/5', '49/10', '28/5']

const probe = {
  width: 1280,
  height: 720,
  codedWidth: 1280,
  codedHeight: 720,
  firstPts: 0,
  durationPts: 1000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 100,
  frameRateNumerator: 100,
  frameRateDenominator: 1,
  endConfirmed: true,
}

function checkMessages(body: unknown, assetId: string, versionId: string, sha256: string) {
  const request = body as { input: { messages: { role: string; content: string }[] } }
  const brief = {
    reference: {
      assetId,
      versionId,
      fileName: 'qaimport-reference.mp4',
      name: '参考片 qaimport',
      durationSeconds: '10',
      interval: { sampling: 'proposal', startSeconds: 1, endSeconds: 6 },
      width: 1280,
      height: 720,
    },
    frames: times.map((seconds, frameIndex) => ({
      frameIndex,
      fraction: [0.11, 0.33, 0.56, 0.78, 0.92][frameIndex],
      requestedSeconds: seconds,
      actualSeconds: seconds,
      width: 640,
      height: 360,
      sha256,
    })),
  }
  const expected = [
    {
      role: 'system',
      content:
        '你是短视频视觉风格研究助手。根据参考片区间与关键帧摘要，输出可追溯的风格提案。仅在已知目标动画时间轴时可用 frame 指定从 0 开始的展示帧号，不能用参考片引用序号代替。',
    },
    {
      role: 'user',
      content:
        '请基于以下合成参考分析素材生成风格提案，citations 必须引用提供的 frameIndex：\n' +
        JSON.stringify(brief),
    },
  ]
  const messages = request.input.messages
  assert.deepEqual(
    messages.map((m) => m.role),
    ['system', 'user'],
  )
  for (const [index, { role, content }] of expected.entries()) {
    const bytes = Buffer.from(messages[index]!.content)
    const want = Buffer.from(content)
    const diff = want.findIndex((value, i) => bytes[i] !== value)
    console.info('CY-005', role, createHash('sha256').update(bytes).digest('hex'))
    assert.ok(bytes.equals(want), role + ' UTF-8 首差 ' + (diff < 0 ? want.length : diff))
  }
}

test('CY-005 导入项目解除引用后不能再用历史分析提交模型或签发帧预览', { timeout: 90000 }, async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'qacyref',
    label: '参考授权',
    media: true,
    models: true,
    readGrantTtlSeconds: 600,
  })
  t.after(() => env.stop())
  const { ctx, owner, group, asset, imported, cookie, path, ref } = await importVideo(env)
  const input = {
    assetId: asset.asset.id,
    versionId: asset.version.versionId,
    startSeconds: 1,
    endSeconds: 6,
    sampling: 'proposal',
    requestKey: 'imported',
  }
  env.simulator!.setProbe(input.versionId, probe)
  const analyze = () => referenceRequest(ctx, imported, 'POST', '/analyses', input)
  const analysis = analysisOf(await analyze(), 201)
  const detail = '/analyses/' + analysis.analysisId
  const read = () => referenceRequest(ctx, imported, 'GET', detail)
  const frames = analysisOf(await read()).frames
  assert.deepEqual(
    frames.map((f) => f.actualSeconds),
    times,
  )
  assert.equal(new Set(frames.map((f) => f.versionId)).size, 5)
  for (const frame of frames) {
    assert.equal(frame.playback.versionId, frame.versionId)
    assert.equal(frame.playback.purpose, 'preview')
  }
  assert.equal(analysisOf(await analyze()).analysisId, analysis.analysisId)
  seedStyleProfile(env, group, 'style-default', 'vendor-l-style-proposal-v1')
  const params = { profileKey: 'style-default', parameters: {} }
  await createReferenceProposal(ctx, imported, analysis.analysisId, params)
  const submissions = () =>
    env.modelsSimulator!.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
  assert.equal(submissions().length, 1)
  checkMessages(submissions()[0]!.body, input.assetId, input.versionId, owner.frame.sha256)
  assert.equal((await ctx.client.request(path + '/' + ref.id, { method: 'DELETE', cookie })).status, 200)
  const before = env.platform.readGrants.length
  assert.ok(before >= 5)
  const proposal = await referenceRequest(ctx, imported, 'POST', detail + '/proposals', params)
  assert.deepEqual([proposal.status, submissions().length], [404, 1])
  assertError(proposal, 404, 'CY_REFERENCE_ASSET_UNAVAILABLE')
  assertError(await read(), 404, 'CY_REFERENCE_ASSET_UNAVAILABLE')
  assertError(await analyze(), 404, 'CY_REFERENCE_ASSET_UNAVAILABLE')
  assert.equal(env.platform.readGrants.length, before)
  assert.equal(frameSubmissions(env), 5)
  assert.equal(analysisOf(await referenceRequest(ctx, owner, 'POST', '/analyses', input), 201).frameCount, 5)
})

async function importVideo(env: Parameters<typeof referenceContext>[0]) {
  const ctx = referenceContext(env)
  const owner = await createReferenceScenario(env, ctx, 'qaimport')
  const { group, asset } = owner
  const project = await createGroupProject(ctx, group, '导入参考')
  const imported = { ...owner, project }
  const cookie = group.account.cookie
  const path = assetsPath(group, project.id) + '/' + asset.asset.id + '/references'
  const ref = referenceOf(await ctx.client.request(path, { method: 'POST', cookie, body: {} }), 201)
  const next = await uploadNewAsset(ctx, group, owner.project, {
    fileName: 'new.mp4',
    contentType: 'video/mp4',
    bytes: syntheticVideo(7, 72),
    name: '新版本',
    category: 'video',
    purpose: 'source',
    assetId: asset.asset.id,
  })
  const before = env.simulator!.requests.length
  const unauthorized = await referenceRequest(ctx, imported, 'POST', '/analyses', {
    assetId: asset.asset.id,
    versionId: next.version.versionId,
    startSeconds: 0,
    endSeconds: 1,
  })
  assert.equal(unauthorized.status, 404)

  assert.equal(env.simulator!.requests.length, before)
  return { ctx, owner, group, asset, imported, cookie, path, ref }
}
