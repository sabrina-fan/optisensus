import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseCreateAnimationSnapshotBody } from '../src/animation/policy.ts'
import { animationRecipesView, findAnimationRecipe } from '../src/animation/recipes.ts'
import {
  buildAnimationSnapshot,
  renderPlanForSnapshot,
  snapshotDigestOf,
  timelineOf,
  validateAnimationSnapshot,
} from '../src/animation/snapshot.ts'
import { parseAnimationTemplateDocument } from '../src/animation/template-contract.ts'
import type { AnimationSnapshotPayload } from '../src/animation/types.ts'
import { sha256Hex, verifyAnimationConsistency, verifyAnimationRender } from '../src/animation/verify.ts'
import {
  ASSET,
  OUTPUT,
  manifestFor,
  renderRecord,
  snapshotPayload,
  templateDocument,
  templateInput,
  throwsAnimation,
} from './support/animation-domain-fixtures.mts'

test('动画配方白名单仅包含已批准配方，模板契约拒绝未授权内容', () => {
  assert.deepEqual(
    animationRecipesView().map((recipe) => `${recipe.id}@${recipe.version}`),
    ['card-motion@1'],
  )
  assert.ok(findAnimationRecipe('card-motion', 1))
  assert.equal(findAnimationRecipe('card-motion', 2), undefined)
  assert.equal(findAnimationRecipe('remotion-card', 1), undefined)

  const parsed = parseAnimationTemplateDocument(templateDocument())
  assert.equal(parsed.document.title, '合成标题')
  assert.equal(parsed.recipe.id, 'card-motion')

  throwsAnimation(
    () => parseAnimationTemplateDocument({ ...templateDocument(), extra: 1 }),
    'ANIMATION_TEMPLATE_INVALID',
  )
  throwsAnimation(
    () => parseAnimationTemplateDocument(templateDocument({ title: '  ' })),
    'ANIMATION_TEMPLATE_INVALID',
  )
  throwsAnimation(
    () => parseAnimationTemplateDocument(templateDocument({ title: '<script>' })),
    'ANIMATION_TEMPLATE_INVALID',
  )
  throwsAnimation(
    () => parseAnimationTemplateDocument(templateDocument({ recipe: { id: 'evil', version: 1 } })),
    'ANIMATION_RECIPE_FORBIDDEN',
  )
  throwsAnimation(
    () => parseAnimationTemplateDocument(templateDocument({ recipe: { id: 'card-motion', version: 2 } })),
    'ANIMATION_RECIPE_FORBIDDEN',
  )
  throwsAnimation(
    () => parseAnimationTemplateDocument(templateDocument({ effect: 'remotion-motion' })),
    'ANIMATION_RECIPE_FORBIDDEN',
  )
  throwsAnimation(
    () => parseAnimationTemplateDocument(templateDocument({ font: { family: 'Arial' } })),
    'ANIMATION_RECIPE_FORBIDDEN',
  )
  throwsAnimation(
    () => parseAnimationTemplateDocument(templateDocument({ audio: { mode: 'source' } })),
    'ANIMATION_RECIPE_FORBIDDEN',
  )
})

test('动画参数快照冻结模板、素材与时间线，并拒绝非法时间线和素材', () => {
  const binding = templateInput()
  const payload = snapshotPayload()
  assert.equal(payload.formatVersion, 1)
  assert.equal(payload.recipe.id, 'card-motion')
  assert.equal(payload.template.version, 1)
  assert.equal(payload.template.snapshotHash, binding.template.snapshotHash)
  assert.equal(payload.input.path, 'input/source.png')
  assert.deepEqual(payload.timeline, { width: 320, height: 180, fps: 10, frames: 5, durationSeconds: 0.5 })
  assert.equal(validateAnimationSnapshot(payload).digest, snapshotDigestOf(payload))

  const second = buildAnimationSnapshot({
    template: binding.template,
    snapshot: binding.snapshot,
    asset: ASSET,
    output: { ...OUTPUT },
  })
  assert.equal(snapshotDigestOf(second), snapshotDigestOf(payload))

  throwsAnimation(
    () => timelineOf({ ...OUTPUT, width: 321 }, findAnimationRecipe('card-motion', 1)!),
    'ANIMATION_TIMELINE_INVALID',
  )
  throwsAnimation(
    () => timelineOf({ ...OUTPUT, width: 63 }, findAnimationRecipe('card-motion', 1)!),
    'ANIMATION_TIMELINE_INVALID',
  )
  throwsAnimation(
    () => timelineOf({ ...OUTPUT, fps: 1, frames: 11 }, findAnimationRecipe('card-motion', 1)!),
    'ANIMATION_TIMELINE_INVALID',
  )
  throwsAnimation(
    () =>
      buildAnimationSnapshot({
        template: binding.template,
        snapshot: binding.snapshot,
        asset: { ...ASSET, contentType: 'image/gif' },
        output: OUTPUT,
      }),
    'ANIMATION_ASSET_UNSUPPORTED',
  )
  throwsAnimation(
    () =>
      buildAnimationSnapshot({
        template: binding.template,
        snapshot: binding.snapshot,
        asset: { ...ASSET, byteSize: 8 * 1024 * 1024 + 1 },
        output: OUTPUT,
      }),
    'ANIMATION_ASSET_TOO_LARGE',
  )

  const jpeg = buildAnimationSnapshot({
    template: binding.template,
    snapshot: binding.snapshot,
    asset: { ...ASSET, contentType: 'image/jpeg', fileName: 'source.jpg' },
    output: OUTPUT,
  })
  assert.equal(jpeg.input.path, 'input/source.jpg')
  assert.equal(jpeg.input.asset.contentType, 'image/jpeg')
})

test('声明式快照派生 MP-007 渲染配方，篡改或未授权配方在渲染前被拒绝', () => {
  const payload = snapshotPayload()
  const plan = renderPlanForSnapshot(payload, snapshotDigestOf(payload))
  assert.equal(plan.recipe.engine, 'chromium-static')
  assert.deepEqual(plan.recipe.template, { id: 'card', version: 1 })
  assert.deepEqual(plan.recipe.output, { width: 320, height: 180, fps: 10, frames: 5 })
  assert.equal(plan.recipe.fragment, undefined)
  assert.equal(plan.recipe.title, '合成标题')
  assert.equal(plan.recipe.font?.family, 'Noto Sans CJK SC')

  const changed = structuredClone(payload)
  changed.title = '被篡改标题'
  throwsAnimation(() => renderPlanForSnapshot(changed, plan.snapshotDigest), 'ANIMATION_SNAPSHOT_INVALID')

  const noDigest = structuredClone(payload)
  noDigest.template.snapshotHash = 'f'.repeat(64)
  throwsAnimation(() => renderPlanForSnapshot(noDigest, undefined), 'ANIMATION_SNAPSHOT_INVALID')

  const forbidden = structuredClone(payload) as AnimationSnapshotPayload
  ;(forbidden as { effect: string }).effect = 'remotion-motion'
  throwsAnimation(() => renderPlanForSnapshot(forbidden, undefined), 'ANIMATION_RECIPE_FORBIDDEN')

  const badRecipe = structuredClone(payload)
  badRecipe.recipe = { id: 'card-motion', version: 2 }
  throwsAnimation(() => renderPlanForSnapshot(badRecipe, undefined), 'ANIMATION_RECIPE_FORBIDDEN')

  const recipeForbiddenPayload = structuredClone(payload)
  recipeForbiddenPayload.template.snapshot = templateDocument({
    recipe: { id: 'card-motion', version: 2 },
  }) as unknown as AnimationSnapshotPayload['template']['snapshot']
  throwsAnimation(
    () => renderPlanForSnapshot(recipeForbiddenPayload, undefined),
    'ANIMATION_RECIPE_FORBIDDEN',
  )

  assert.equal(parseCreateAnimationSnapshotBody({ extra: 1 }).ok, false)
  const parsed = parseCreateAnimationSnapshotBody({
    template: { templateId: 'tpl_1', version: 1 },
    asset: { assetId: 'ast_1', versionId: 'av_1' },
    output: { width: 320, height: 180, fps: 10, frames: 5 },
  })
  assert.equal(parsed.ok, true)
  if (parsed.ok) assert.equal(parsed.value.output.frames, 5)
})

test('结果核对通过并拒绝输出字节、配方摘要与时间线不符', () => {
  const payload = snapshotPayload()
  const plan = renderPlanForSnapshot(payload, snapshotDigestOf(payload))
  const bytes = Buffer.from('synthetic-mp4-bytes')
  const manifest = manifestFor(plan, bytes)
  const ok = verifyAnimationRender({ plan, manifest, outputBytes: bytes })
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.failures, [])
  assert.equal(ok.outputSha256, sha256Hex(bytes))

  const badBytes = verifyAnimationRender({ plan, manifest, outputBytes: Buffer.from('other') })
  assert.equal(badBytes.ok, false)
  assert.ok(badBytes.failures.includes('outputBytes'))

  const badDigest = verifyAnimationRender({
    plan,
    manifest: manifestFor(plan, bytes, (item) => {
      item.recipeDigest = '0'.repeat(64)
    }),
    outputBytes: bytes,
  })
  assert.ok(badDigest.failures.includes('renderRecipeDigest'))

  const badTimeline = verifyAnimationRender({
    plan,
    manifest: manifestFor(plan, bytes, (item) => {
      item.output.frames = 6
    }),
    outputBytes: bytes,
  })
  assert.ok(badTimeline.failures.includes('timeline'))
})

test('结果核对拒绝模板版本、字体、许可、存储记录与清单篡改', () => {
  const payload = snapshotPayload()
  const plan = renderPlanForSnapshot(payload, snapshotDigestOf(payload))
  const bytes = Buffer.from('synthetic-mp4-bytes')
  const manifest = manifestFor(plan, bytes)
  const badTemplate = verifyAnimationRender({
    plan,
    manifest: manifestFor(plan, bytes, (item) => {
      item.versions.template = 'card@2'
    }),
    outputBytes: bytes,
  })
  assert.ok(badTemplate.failures.includes('templateVersion'))

  const badFont = verifyAnimationRender({
    plan,
    manifest: manifestFor(plan, bytes, (item) => {
      item.font!.requested = 'Arial'
    }),
    outputBytes: bytes,
  })
  assert.ok(badFont.failures.includes('font'))

  const badLicense = verifyAnimationRender({
    plan,
    manifest: manifestFor(plan, bytes, (item) => {
      const runtime = item.license.runtime as unknown as { executed: boolean }
      runtime.executed = true
      item.license.license.state = 'blocked'
    }),
    outputBytes: bytes,
  })
  assert.ok(badLicense.failures.includes('license'))

  const badStored = verifyAnimationRender({
    plan,
    manifest,
    outputBytes: bytes,
    storedRecord: {
      snapshotDigest: plan.snapshotDigest,
      recipeDigest: plan.recipeDigest,
      outputSha256: '1'.repeat(64),
      outputBytes: bytes.length,
      verificationOk: true,
    },
  })
  assert.ok(badStored.failures.includes('storedRecord'))

  const tamperedManifest = manifestFor(plan, bytes, (item) => {
    item.checks.versions = false as unknown as true
  })
  const badManifest = verifyAnimationRender({ plan, manifest: tamperedManifest, outputBytes: bytes })
  assert.ok(badManifest.failures.includes('manifest'))
})

test('预览与正式渲染一致时核对时间轴、效果、版本与输出摘要', () => {
  const payload = snapshotPayload()
  const plan = renderPlanForSnapshot(payload, snapshotDigestOf(payload))
  const bytes = Buffer.from('synthetic-mp4-bytes')
  const preview = renderRecord(plan, 'preview', bytes)
  const final = renderRecord(plan, 'final', bytes)

  const consistent = verifyAnimationConsistency({
    snapshotId: 'ans_1',
    plan,
    preview,
    final,
  })
  assert.equal(consistent.ok, true)
  assert.deepEqual(consistent.failures, [])
  assert.equal(consistent.template.snapshotHash, payload.template.snapshotHash)
  assert.equal(consistent.preview.outputSha256, consistent.final.outputSha256)
})

test('预览与正式渲染在输出、模式或模板版本不一致时拒绝', () => {
  const payload = snapshotPayload()
  const plan = renderPlanForSnapshot(payload, snapshotDigestOf(payload))
  const bytes = Buffer.from('synthetic-mp4-bytes')
  const preview = renderRecord(plan, 'preview', bytes)
  const final = renderRecord(plan, 'final', bytes)
  const differentBytes = Buffer.from('different-mp4-bytes')
  const changedFinal = renderRecord(plan, 'final', differentBytes)
  const mismatch = verifyAnimationConsistency({
    snapshotId: 'ans_1',
    plan,
    preview,
    final: changedFinal,
  })
  assert.equal(mismatch.ok, false)
  assert.ok(mismatch.failures.includes('sameOutput'))

  const wrongMode = { ...final, mode: 'preview' as const }
  const badMode = verifyAnimationConsistency({ snapshotId: 'ans_1', plan, preview, final: wrongMode })
  assert.ok(badMode.failures.includes('finalVerified'))

  const staleTemplate = renderRecord(plan, 'final', bytes, (item) => {
    item.template = { id: 'card', version: 2 }
    item.versions.template = 'card@2'
  })
  const badTemplate = verifyAnimationConsistency({
    snapshotId: 'ans_1',
    plan,
    preview,
    final: staleTemplate,
  })
  assert.ok(badTemplate.failures.includes('sameTemplateVersion'))
})
