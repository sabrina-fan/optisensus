import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  AnimationApiError,
  animationBasePath,
  animationErrorText,
  animationTemplatesBasePath,
  createCardTemplate,
} from '../lib/animation-client.ts'
import {
  activeAnimationTemplates,
  animationAssetOptions,
  animationModeLabel,
  assetSelectionKey,
  consistencyChecksOf,
  consistencySummary,
  createSnapshotRequest,
  defaultAnimationOutput,
  defaultTemplateId,
  findAnimationAsset,
  formatByteSize,
  formatDuration,
  formatTimestamp,
  latestRenderOf,
  parseAnimationConsistencyPayload,
  parseAnimationRecipes,
  parseAnimationRenderPayload,
  parseAnimationSnapshotDetail,
  parseAnimationSnapshotPayload,
  parseAnimationSnapshots,
  parseAnimationTemplates,
  parseAnimationVerificationPayload,
  passedCheckCount,
  recipeBadge,
  renderResultNotice,
  shortDigest,
  templateBadge,
  verificationChecksOf,
  verificationSummary,
  verifyResultNotice,
} from '../lib/animation-model.ts'
import {
  assets,
  consistency,
  digest,
  recipe,
  render,
  snapshot,
  templateSummary,
  verification,
} from './support/animation-model-fixtures.mts'

test('动画路径、错误类型与错误文案', () => {
  assert.equal(
    animationBasePath('ws 1', 'proj/2'),
    '/api/workbench/workspaces/ws%201/workbenches/cy/projects/proj%2F2/animations',
  )
  assert.equal(
    animationTemplatesBasePath('ws 1'),
    '/api/workbench/workspaces/ws%201/workbenches/cy/templates',
  )
  const error = new AnimationApiError('ANIMATION_RECIPE_FORBIDDEN', '动画配方未获授权', 403)
  assert.equal(error.name, 'AnimationApiError')
  assert.equal(error.code, 'ANIMATION_RECIPE_FORBIDDEN')
  assert.equal(error.status, 403)
  assert.equal(animationErrorText(error, '失败'), '动画配方未获授权（ANIMATION_RECIPE_FORBIDDEN）')
  assert.equal(animationErrorText(new Error('本地错误'), '失败'), '本地错误')
  assert.equal(animationErrorText('未知', '兜底失败'), '兜底失败')
})

test('解析配方、模板与素材选项并校验响应形状', () => {
  assert.deepEqual(parseAnimationRecipes({ status: 'ok', recipes: [recipe] }), [recipe])
  assert.throws(() => parseAnimationRecipes({ status: 'ok', recipes: [{}] }), /响应异常/u)
  assert.throws(() => parseAnimationRecipes({ status: 'no', recipes: [] }), /响应异常/u)
  assert.deepEqual(parseAnimationTemplates({ status: 'ok', templates: [templateSummary] }), [templateSummary])
  assert.throws(
    () => parseAnimationTemplates({ status: 'ok', templates: [{ templateId: 'tpl' }] }),
    /响应异常/u,
  )
  const options = animationAssetOptions(assets)
  assert.deepEqual(
    options.map((entry) => [entry.assetId, entry.versionId, entry.contentType]),
    [['ast_1', 'av_1', 'image/png']],
  )
  const key = assetSelectionKey('ast_1', 'av_1')
  assert.equal(key, 'ast_1:av_1')
  assert.equal(findAnimationAsset(options, key)?.name, '动画合成图')
  assert.equal(findAnimationAsset(options, 'missing:key'), undefined)
  assert.equal(defaultTemplateId([{ ...templateSummary, status: 'retired' }]), '')
  assert.equal(defaultTemplateId([{ ...templateSummary, status: 'retired' }, templateSummary]), 'tpl_1')
  assert.equal(activeAnimationTemplates([{ ...templateSummary, status: 'retired' }]).length, 0)
  assert.equal(defaultAnimationOutput().width, 160)
  assert.deepEqual(defaultAnimationOutput(), { width: 160, height: 90, fps: 2, frames: 2 })
})

test('解析快照、详情、渲染、核对与一致性响应并拒绝畸形载荷', () => {
  assert.deepEqual(parseAnimationSnapshots({ status: 'ok', snapshots: [snapshot] }), [snapshot])
  assert.throws(
    () => parseAnimationSnapshots({ status: 'ok', snapshots: [{ snapshotId: 'x' }] }),
    /响应异常/u,
  )
  assert.equal(parseAnimationSnapshotPayload({ status: 'ok', snapshot }).snapshotId, 'ans_1')
  const detail = parseAnimationSnapshotDetail({
    status: 'ok',
    snapshot,
    renders: [render, { ...render, renderId: 'anr_2', mode: 'final' }],
  })
  assert.equal(detail.renders.length, 2)
  assert.equal(latestRenderOf(detail.renders, 'preview')?.renderId, 'anr_1')
  assert.equal(latestRenderOf(detail.renders, 'final')?.renderId, 'anr_2')
  assert.equal(latestRenderOf(detail.renders, 'final')?.mode, 'final')
  const withoutRenders = parseAnimationSnapshotDetail({ status: 'ok', snapshot, renders: [] })
  assert.equal(latestRenderOf(withoutRenders.renders, 'preview'), undefined)
  assert.throws(() => parseAnimationSnapshotDetail({ status: 'ok', snapshot, renders: [{}] }), /响应异常/u)
  assert.equal(parseAnimationRenderPayload({ status: 'ok', render }).renderId, 'anr_1')
  assert.throws(
    () => parseAnimationRenderPayload({ status: 'ok', render: { ...render, mode: 'draft' } }),
    /响应异常/u,
  )
  assert.equal(parseAnimationVerificationPayload({ status: 'ok', verification }).ok, true)
  assert.throws(
    () =>
      parseAnimationVerificationPayload({
        status: 'ok',
        verification: { ...verification, checks: { snapshotDigest: true } },
      }),
    /核对响应异常/u,
  )
  assert.equal(parseAnimationConsistencyPayload({ status: 'ok', consistency }).ok, true)
  assert.throws(
    () =>
      parseAnimationConsistencyPayload({
        status: 'ok',
        consistency: { ...consistency, preview: { renderId: 'bad' } },
      }),
    /一致性响应异常/u,
  )
})

test('快照请求构造与核对文案、标签和格式化', () => {
  const request = createSnapshotRequest(templateSummary, animationAssetOptions(assets)[0], {
    width: 160,
    height: 90,
    fps: 2,
    frames: 2,
  })
  assert.deepEqual(request, {
    template: { templateId: 'tpl_1', version: 2 },
    asset: { assetId: 'ast_1', versionId: 'av_1' },
    output: { width: 160, height: 90, fps: 2, frames: 2 },
  })
  assert.equal(
    createSnapshotRequest(undefined, animationAssetOptions(assets)[0], defaultAnimationOutput()),
    undefined,
  )
  const verificationViews = verificationChecksOf(verification as never)
  assert.equal(verificationViews.length, 17)
  assert.equal(verificationViews[0]?.label, '快照摘要')
  assert.equal(passedCheckCount(verification.checks), 17)
  assert.equal(verificationSummary(verification as never), '核对通过（17/17 项）')
  assert.equal(
    verificationSummary({ ...verification, ok: false, failures: ['timeline'] } as never),
    '核对未通过：timeline',
  )
  const consistencyViews = consistencyChecksOf(consistency as never)
  assert.equal(consistencyViews.length, 11)
  assert.equal(consistencyViews[0]?.label, '同一快照')
  assert.equal(consistencySummary(consistency as never), '一致性核对通过（11/11 项）')
  assert.equal(
    consistencySummary({ ...consistency, ok: false, failures: ['sameOutput'] } as never),
    '一致性核对未通过：sameOutput',
  )
  assert.equal(renderResultNotice('preview', verification as never), '已生成预览渲染，17/17 项核对通过。')
  assert.equal(verifyResultNotice('final', verification as never), '正式结果核对通过（17/17 项）。')
  assert.equal(
    renderResultNotice('final', { ...verification, ok: false, failures: ['output'] } as never),
    '已生成正式渲染，但核对未通过：output。',
  )
  assert.equal(animationModeLabel('preview'), '预览')
  assert.equal(animationModeLabel('final'), '正式')
  assert.equal(recipeBadge({ id: 'card-motion', version: 1 }), 'card-motion@1')
  assert.equal(templateBadge({ id: 'card', version: 1 }), 'card@1')
  assert.equal(shortDigest(digest), `${'a'.repeat(12)}…`)
  assert.equal(shortDigest('short', 12), 'short')
  assert.equal(formatByteSize(512), '512 B')
  assert.equal(formatByteSize(1562), '1.5 KB')
  assert.equal(formatByteSize(2 * 1024 * 1024), '2.00 MB')
  assert.equal(formatDuration(1), '1s')
  assert.equal(formatDuration(1.23456), '1.235s')
  assert.equal(formatTimestamp('not-a-date'), 'not-a-date')
})

test('CY-003 保存卡片动画模板并取得模板版本', async (t) => {
  let request: { url: string; method?: string; body: unknown } | undefined
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.ok(typeof init.body === 'string')
    request = { url, method: init.method ?? 'GET', body: JSON.parse(init.body) }
    return Response.json({ template: { templateId: 'card', version: 1 } })
  })
  const result = await createCardTemplate('w/1', { key: 'paper', version: 2 }, '读书')
  assert.deepEqual(result, { templateId: 'card', version: 1 })
  assert.equal(request?.url, '/api/workbench/workspaces/w%2F1/workbenches/cy/templates')
  assert.equal(request?.method, 'POST')
  assert.partialDeepStrictEqual(request?.body, {
    kind: 'editing-style',
    snapshot: { title: '读书', effect: 'motion-bar' },
  })
})
