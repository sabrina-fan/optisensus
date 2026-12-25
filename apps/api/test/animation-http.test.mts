import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import {
  animationContextOf,
  animationTemplateSnapshot,
  assertAnimationError,
  consistencyOf,
  createAnimationTemplate,
  createAnimationTarget,
  createAnimationViewer,
  detailOf,
  requestAnimation,
  retireAnimationTemplate,
  snapshotBody,
  snapshotsOf,
  updateAnimationTemplate,
  uploadAnimationImage,
  verificationOf,
} from './support/animation-http-flow.mts'
import {
  consistencyRequest,
  createAnimationFixture,
  createSnapshotFrom,
  expectSnapshotRejected,
  postSnapshot,
  projectRequest,
  renderSnapshot,
  verifyRequest,
} from './support/animation-http-scenarios.mts'
import { createNamedProject, createSyntheticGroup } from './support/projects-http-flow.mts'
import { uploadNewAsset } from './support/assets-http-flow.mts'
import { createTemplateRecord } from './support/template-http-client.mts'
import { challengePng } from './support/animation-http-fixtures.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'animation',
    label: '代码动画 API',
    readGrantTtlSeconds: 600,
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
})

after(async () => {
  await env?.stop()
})

test('创建快照冻结模板与时间线并拒绝未完成的一致性核对', async () => {
  const ctx = animationContextOf(env)
  const target = await createAnimationTarget(ctx, 'ancreate')
  const asset = await uploadAnimationImage(ctx, target)
  const template = await createAnimationTemplate(ctx, target.group, '旧标题')
  const created = await createSnapshotFrom(ctx, target, asset, template)
  assert.equal(created.title, '旧标题')
  assert.equal(created.template.version, 1)
  assert.match(created.snapshotDigest, /^[a-f0-9]{64}$/u)
  assert.equal(created.input.asset.versionId, asset.version.versionId)
  assert.equal(created.recipe.id, 'card-motion')
  assert.equal(created.renderTemplate.id, 'card')
  assert.deepEqual(
    {
      width: created.timeline.width,
      height: created.timeline.height,
      fps: created.timeline.fps,
      frames: created.timeline.frames,
    },
    { width: 160, height: 90, fps: 2, frames: 2 },
  )
  const before = await consistencyRequest(ctx, target, created.snapshotId)
  assertAnimationError(before, 409, 'ANIMATION_RENDERS_INCOMPLETE')
})

test('同一快照的预览与正式渲染一致并逐项核对通过', async () => {
  const ctx = animationContextOf(env)
  const { target, asset, template } = await createAnimationFixture(ctx, 'anrender')
  const created = await createSnapshotFrom(ctx, target, asset, template)
  const preview = await renderSnapshot(ctx, target, created.snapshotId, 'preview')
  assert.equal(preview.mode, 'preview')
  assert.equal(preview.verification.ok, true)
  assert.deepEqual(preview.verification.failures, [])
  assert.equal(preview.template.version, 1)
  assert.equal(preview.output.width, 160)
  assert.equal(preview.output.height, 90)
  assert.equal(preview.output.audio.codec, 'aac')
  assert.equal(preview.manifest.recipeDigest, preview.recipeDigest)
  assert.ok(preview.playback?.url)
  assert.equal(preview.playback?.versionId, preview.outputVersionId)
  const final = await renderSnapshot(ctx, target, created.snapshotId, 'final')
  assert.equal(final.mode, 'final')
  assert.equal(final.verification.ok, true)
  assert.equal(final.template.version, 1)
  assert.equal(final.outputSha256, preview.outputSha256)
  assert.equal(final.outputBytes, preview.outputBytes)
  const consistency = consistencyOf(await consistencyRequest(ctx, target, created.snapshotId))
  assert.equal(consistency.ok, true)
  assert.deepEqual(consistency.failures, [])
  assert.equal(consistency.snapshotId, created.snapshotId)
  assert.equal(consistency.snapshotDigest, created.snapshotDigest)
  assert.equal(consistency.template.templateId, template.templateId)
  assert.equal(consistency.template.version, 1)
  assert.equal(consistency.template.snapshotHash, template.snapshotHash)
  assert.equal(consistency.preview.outputSha256, consistency.final.outputSha256)
  assert.equal(consistency.effect, 'motion-bar')
  assert.equal(consistency.timeline.frames, 2)
})

test('快照详情、结果重新核对与快照列表返回一致记录', async () => {
  const ctx = animationContextOf(env)
  const { target, asset, template } = await createAnimationFixture(ctx, 'andetail')
  const created = await createSnapshotFrom(ctx, target, asset, template)
  const preview = await renderSnapshot(ctx, target, created.snapshotId, 'preview')
  await renderSnapshot(ctx, target, created.snapshotId, 'final')
  const detail = detailOf(await projectRequest(ctx, target, `/snapshots/${created.snapshotId}`))
  assert.equal(detail.snapshot.title, '合成动画标题')
  assert.equal(detail.snapshot.template.version, 1)
  assert.equal(detail.renders.length, 2)
  assert.ok(detail.renders.every((item) => item.playback?.url))
  const verified = verificationOf(await verifyRequest(ctx, target, preview.renderId))
  assert.equal(verified.ok, true)
  assert.equal(verified.outputSha256, preview.outputSha256)
  assert.equal(verified.outputBytes, preview.outputBytes)
  assert.equal(verified.recipeDigest, preview.recipeDigest)
  const listed = snapshotsOf(await projectRequest(ctx, target, '/snapshots'))
  assert.equal(listed.length, 1)
  assert.equal(listed[0]?.snapshotDigest, created.snapshotDigest)
})

test('模板更新后新快照使用新版本且旧快照结果保持冻结', async () => {
  const ctx = animationContextOf(env)
  const { target, asset, template } = await createAnimationFixture(ctx, 'anupdate', '旧标题')
  const old = await createSnapshotFrom(ctx, target, asset, template)
  const oldPreview = await renderSnapshot(ctx, target, old.snapshotId, 'preview')
  const updated = await updateAnimationTemplate(ctx, target.group, {
    templateId: template.templateId,
    expectedVersion: 1,
    snapshot: animationTemplateSnapshot({ title: '新标题' }),
  })
  assert.equal(updated.version, 2)
  assert.notEqual(updated.snapshotHash, template.snapshotHash)
  const oldFinal = await renderSnapshot(ctx, target, old.snapshotId, 'final')
  assert.equal(oldFinal.template.version, 1)
  assert.equal(oldFinal.outputSha256, oldPreview.outputSha256)
  assert.equal(oldFinal.outputBytes, oldPreview.outputBytes)
  const consistency = consistencyOf(await consistencyRequest(ctx, target, old.snapshotId))
  assert.equal(consistency.ok, true)
  assert.equal(consistency.template.version, 1)
  const newer = await createSnapshotFrom(ctx, target, asset, updated)
  assert.equal(newer.title, '新标题')
  assert.equal(newer.template.version, 2)
  assert.notEqual(newer.snapshotDigest, old.snapshotDigest)
  const newerPreview = await renderSnapshot(ctx, target, newer.snapshotId, 'preview')
  assert.notEqual(newerPreview.outputSha256, oldPreview.outputSha256)
})

test('模板停用后拒绝新快照但仍可按旧快照渲染', async () => {
  const ctx = animationContextOf(env)
  const { target, asset, template } = await createAnimationFixture(ctx, 'anretire')
  const old = await createSnapshotFrom(ctx, target, asset, template)
  const oldPreview = await renderSnapshot(ctx, target, old.snapshotId, 'preview')
  const updated = await updateAnimationTemplate(ctx, target.group, {
    templateId: template.templateId,
    expectedVersion: 1,
    snapshot: animationTemplateSnapshot({ title: '新标题' }),
  })
  await retireAnimationTemplate(ctx, target.group, {
    templateId: template.templateId,
    expectedVersion: 2,
  })
  const retiredCreate = await postSnapshot(ctx, target, snapshotBody(asset, updated))
  assertAnimationError(retiredCreate, 409, 'ANIMATION_TEMPLATE_RETIRED')
  const oldStillRenders = await renderSnapshot(ctx, target, old.snapshotId, 'preview')
  assert.equal(oldStillRenders.verification.ok, true)
  assert.equal(oldStillRenders.outputSha256, oldPreview.outputSha256)
  assert.equal(oldStillRenders.template.version, 1)
})

test('未授权配方不执行且不创建快照或发起平台请求', async () => {
  const ctx = animationContextOf(env)
  const target = await createAnimationTarget(ctx, 'anforbid')
  const asset = await uploadAnimationImage(ctx, target)
  const forbiddenTemplate = await createTemplateRecord(ctx, target.group, {
    kind: 'editing-style',
    name: '未授权配方模板',
    snapshot: animationTemplateSnapshot({ recipe: { id: 'remotion-card', version: 1 } }),
  })
  const requestsBefore = env.platform.requests.length
  await expectSnapshotRejected(
    ctx,
    target,
    { asset, template: forbiddenTemplate },
    { status: 403, code: 'ANIMATION_RECIPE_FORBIDDEN' },
  )
  assert.equal(env.platform.requests.length, requestsBefore)
  const listed = snapshotsOf(await projectRequest(ctx, target, '/snapshots'))
  assert.equal(listed.length, 0)
})

test('动效、字体或音频与白名单不符以及契约不符的模板均被拒绝', async () => {
  const ctx = animationContextOf(env)
  const target = await createAnimationTarget(ctx, 'anmismatch')
  const asset = await uploadAnimationImage(ctx, target)
  const effectTemplate = await createAnimationTemplate(ctx, target.group, '效果不符', {
    effect: 'fast-cut',
  })
  const fontTemplate = await createAnimationTemplate(ctx, target.group, '字体不符', {
    font: { family: 'Arial' },
  })
  const audioTemplate = await createAnimationTemplate(ctx, target.group, '音轨不符', {
    audio: { mode: 'source' },
  })
  const invalidTemplate = await createTemplateRecord(ctx, target.group, {
    kind: 'editing-style',
    name: '动画模板契约不符',
    snapshot: { format: 'optisensus.animation-template@1', title: '缺少字段' },
  })
  for (const template of [effectTemplate, fontTemplate, audioTemplate]) {
    await expectSnapshotRejected(
      ctx,
      target,
      { asset, template },
      { status: 403, code: 'ANIMATION_RECIPE_FORBIDDEN' },
    )
  }
  await expectSnapshotRejected(
    ctx,
    target,
    { asset, template: invalidTemplate },
    { status: 422, code: 'ANIMATION_TEMPLATE_INVALID' },
  )
})

test('模板不存在、时间线越界与非法请求体被拒绝', async () => {
  const ctx = animationContextOf(env)
  const { target, asset, template } = await createAnimationFixture(ctx, 'aninvalid')
  await expectSnapshotRejected(
    ctx,
    target,
    { asset, template: { templateId: 'tpl_missing', version: 1 } },
    { status: 404, code: 'ANIMATION_TEMPLATE_NOT_FOUND' },
  )
  await expectSnapshotRejected(
    ctx,
    target,
    { asset, template, output: { width: 161, height: 90, fps: 2, frames: 2 } },
    { status: 422, code: 'ANIMATION_TIMELINE_INVALID' },
  )
  await expectSnapshotRejected(
    ctx,
    target,
    { asset, template, output: { width: 160, height: 90, fps: 2, frames: 30 } },
    { status: 422, code: 'ANIMATION_TIMELINE_INVALID' },
  )
  const tampered = await postSnapshot(ctx, target, {
    ...snapshotBody(asset, template),
    output: { width: 160, height: 90, fps: 2, frames: 2 },
    workspaceId: target.group.workspaceId,
  })
  assertAnimationError(tampered, 400, 'ANIMATION_INVALID_INPUT')
  const wrongType = await postSnapshot(
    ctx,
    target,
    snapshotBody(asset, template, { width: '160', height: 90, fps: 2, frames: 2 } as never),
  )
  assertAnimationError(wrongType, 400, 'ANIMATION_INVALID_INPUT')
  assert.equal(snapshotsOf(await projectRequest(ctx, target, '/snapshots')).length, 0)
})

test('视频素材与不存在的素材版本被拒绝', async () => {
  const ctx = animationContextOf(env)
  const fixture = await createAnimationFixture(ctx, 'anasset')
  const { target, template } = fixture
  const video = await uploadNewAsset(ctx, target.group, target.project, {
    fileName: 'source.mp4',
    contentType: 'video/mp4',
    bytes: challengePng(),
    name: '视频素材',
    category: 'video',
    purpose: 'source',
  })
  await expectSnapshotRejected(
    ctx,
    target,
    { asset: { asset: video.asset, version: video.version }, template },
    { status: 422, code: 'ANIMATION_ASSET_UNSUPPORTED' },
  )
  const missingVersion = await postSnapshot(ctx, target, {
    template: { templateId: template.templateId, version: template.version },
    asset: { assetId: fixture.asset.asset.id, versionId: 'av_missing' },
    output: { width: 160, height: 90, fps: 2, frames: 2 },
  })
  assertAnimationError(missingVersion, 404, 'ANIMATION_ASSET_VERSION_UNAVAILABLE')
})

test('只读成员与匿名访问受控', async () => {
  const ctx = animationContextOf(env)
  const { target, asset, template } = await createAnimationFixture(ctx, 'anviewer')
  const snapshot = await createSnapshotFrom(ctx, target, asset, template)
  const viewerCookie = await createAnimationViewer(ctx, target)
  assert.equal((await projectRequest(ctx, target, '/recipes', { cookie: viewerCookie })).status, 200)
  assert.equal((await projectRequest(ctx, target, '/snapshots', { cookie: viewerCookie })).status, 200)
  const deniedCreate = await postSnapshot(ctx, target, snapshotBody(asset, template), viewerCookie)
  assertAnimationError(deniedCreate, 403, 'ROLE_FORBIDDEN')
  const deniedPreview = await projectRequest(ctx, target, `/snapshots/${snapshot.snapshotId}/preview`, {
    method: 'POST',
    cookie: viewerCookie,
  })
  assertAnimationError(deniedPreview, 403, 'ROLE_FORBIDDEN')
  const anonymous = await projectRequest(ctx, target, '/recipes', { cookie: null })
  assert.equal(anonymous.status, 401)
})

test('跨工程与跨工作台访问受边界约束', async () => {
  const ctx = animationContextOf(env)
  const { target, asset, template } = await createAnimationFixture(ctx, 'anbounds')
  const snapshot = await createSnapshotFrom(ctx, target, asset, template)
  const otherGroup = await createSyntheticGroup(ctx, 'another', 'cy')
  const otherProject = await createNamedProject(ctx, otherGroup, '其他工程')
  const otherSnapshot = await requestAnimation(
    ctx,
    otherGroup,
    otherProject.id,
    `/snapshots/${snapshot.snapshotId}`,
  )
  assertAnimationError(otherSnapshot, 404, 'ANIMATION_SNAPSHOT_NOT_FOUND')
  const crossProject = await requestAnimation(ctx, otherGroup, target.project.id, '/snapshots')
  assertAnimationError(crossProject, 403, 'PROJECT_FORBIDDEN')
  const icGroup = await createSyntheticGroup(ctx, 'anic', 'ic')
  const icProject = await createNamedProject(ctx, icGroup, 'IC 工程')
  const recipes = await requestAnimation(ctx, icGroup, icProject.id, '/recipes')
  assert.equal(recipes.status, 403)
  const recipesBody = recipes.body as { code?: string; message?: string }
  assert.ok(typeof recipesBody.code === 'string')
  assert.equal(recipesBody.message, '代码动画仅属于 CY 工作台')
})
