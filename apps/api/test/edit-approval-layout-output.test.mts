import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { test } from 'node:test'
import { renderPlanForSnapshot } from '../src/animation/snapshot.ts'
import { verifyAnimationRender } from '../src/animation/verify.ts'
import { parseRecipe } from '../src/render/recipe.ts'
import { manifestFor, snapshotPayload } from './support/animation-domain-fixtures.mts'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { consistencyOf, detailOf, verificationOf, renderOf } from './support/animation-http-flow.mts'
import {
  renderSnapshot,
  verifyRequest,
  projectRequest,
  consistencyRequest,
} from './support/animation-http-scenarios.mts'
import {
  assertEditError,
  approveStage,
  createEditFixture,
  createLayoutFlow,
  editOf,
  editRequest,
  type EditArtifactView,
} from './support/edit-approval-http-flow.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import { referenceContext } from './support/reference-http-flow.mts'

const dir = new URL('../../../.cache/cy-approval-layout/', import.meta.url)
async function decode(name: string, artifact: Pick<EditArtifactView, 'playback' | 'outputSha256'>) {
  assert.ok(artifact.playback)
  const url = new URL(artifact.playback.url)
  assert.equal(url.hostname, '127.0.0.1')
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) })
  assert.ok(response.ok)
  const bytes = Buffer.from(await response.arrayBuffer())
  assert.equal(createHash('sha256').update(bytes).digest('hex'), artifact.outputSha256)
  await writeFile(new URL(name + '.mp4', dir), bytes)
  const frame = execFileSync(
    ffmpegPathForTests(),
    ['-loglevel', 'error', '-i', 'pipe:0', '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'],
    { input: bytes, timeout: 10000 },
  )
  assert.equal(frame.length, 160 * 90 * 3)
  console.log(name, createHash('sha256').update(frame).digest('hex'))
  return frame
}

function blueCenter(frame: Buffer) {
  let count = 0,
    x = 0,
    y = 0
  for (let i = 0; i < 160 * 90; i++) {
    if (frame.readUInt8(i * 3 + 2) < 190 || frame.readUInt8(i * 3) > 100) continue
    count++
    x += i % 160
    y += Math.floor(i / 160)
  }
  assert.ok(count > 300)
  return { x: x / count, y: y / count }
}

async function checkApproval(
  ctx: ReturnType<typeof referenceContext>,
  fixture: Awaited<ReturnType<typeof createEditFixture>>,
  editId: string,
  version: number,
  slot: string,
) {
  const { target, snapshot } = fixture
  const locked = editOf(await approveStage(ctx, target, editId, { stage: 'screenshots', version, slot }))
  assert.equal(locked.screenshotSnapshot?.layout?.slot, slot)
  const detail = editOf(await editRequest(ctx, target, '/' + editId))
  assert.deepEqual(detail.screenshotSnapshot, locked.screenshotSnapshot)
  assert.ok(detail.sample)
  const sample = await decode(slot, detail.sample)
  const approved = editOf(
    await approveStage(ctx, target, editId, { stage: 'sample', version: detail.version }),
  )
  assert.ok(approved.final)
  assert.equal(approved.final.approvalId, approved.approvals.at(-1)?.id)
  const final = await decode(slot + '-final', approved.final)
  assert.ok(sample.equals(final))
  assert.equal(detail.sample.outputSha256, approved.final.outputSha256)
  const chosen = locked.screenshotSnapshot?.layout
  assert.ok(chosen)
  const recipes = new Set<string>()
  for (const output of [detail.sample, approved.final]) {
    assert.equal(output.screenshotSnapshotDigest, locked.screenshotSnapshot?.digest)
    const render = renderOf(await projectRequest(ctx, target, '/renders/' + output.renderId), 200)
    assert.deepEqual(render.manifest.layout, {
      layoutKey: chosen.layoutKey,
      variant: chosen.variant,
      palette: chosen.palette,
      screenshotDigest: locked.screenshotSnapshot?.digest,
    })
    const verified = verificationOf(await verifyRequest(ctx, target, output.renderId))
    assert.equal(verified.snapshotDigest, snapshot.snapshotDigest)
    assert.equal(verified.outputSha256, output.outputSha256)
    assert.equal(verified.ok, true)
    assert.equal(Object.keys(verified.checks).length, 17)
    recipes.add(verified.recipeDigest)
  }
  assert.equal(recipes.size, 1)
  return { sample, recipe: [...recipes][0] }
}

test('同一快照选择不同排版时，视频中的合成蓝框随候选移动', async () => {
  await mkdir(dir, { recursive: true })
  const env = await startApiHttpTestEnvironment({
    batch: 'cylayout',
    label: '合成排版',
    media: true,
    models: true,
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  try {
    const ctx = referenceContext(env)

    const fixture = await createEditFixture(ctx, 'cylayout')
    const { target, snapshot, proposalId } = fixture
    const id = snapshot.snapshotId
    const normal = await renderSnapshot(ctx, target, id, 'preview')
    const { editId } = await createLayoutFlow(ctx, target, id, proposalId)
    const a = await checkApproval(ctx, fixture, editId, 1, 'A')
    const revoked = editOf(
      await editRequest(ctx, target, '/' + editId + '/revoke', {
        method: 'POST',
        body: { version: 3, reason: '重新选择' },
      }),
    )
    assert.equal(revoked.sample, null)
    assertEditError(
      await approveStage(ctx, target, editId, { stage: 'sample', version: 2 }),
      409,
      'EDIT_APPROVAL_VERSION_MISMATCH',
    )
    const b = await checkApproval(ctx, fixture, editId, 4, 'B')
    const other = await createLayoutFlow(ctx, target, id, proposalId)
    const c = await checkApproval(ctx, fixture, other.editId, 1, 'C')
    assert.equal(new Set([a.recipe, b.recipe, c.recipe, normal.recipeDigest]).size, 4)
    assert.equal(new Set([a, b, c].map(({ sample }) => sample.toString('base64'))).size, 3)
    const left = blueCenter(a.sample)
    const top = blueCenter(b.sample)
    assert.ok(left.x < 50 && left.y > 35)
    assert.ok(top.x > 70 && top.x < 90 && top.y < 35)
    assert.ok(Math.abs(a.sample.readUInt8(2) - 74) < 10)
    assert.ok(Math.abs(b.sample.readUInt8(2) - 95) < 10)
    const final = await renderSnapshot(ctx, target, id, 'final')
    assert.equal(final.outputSha256, normal.outputSha256)
    assert.ok((await decode('ordinary', normal)).equals(await decode('ordinary-final', final)))
    assert.equal(consistencyOf(await consistencyRequest(ctx, target, id)).ok, true)
    const detail = detailOf(await projectRequest(ctx, target, '/snapshots/' + id))
    assert.equal(detail.snapshot.snapshotDigest, snapshot.snapshotDigest)
    assert.deepEqual(
      detail.renders.map((r) => r.renderId),
      [normal.renderId, final.renderId],
    )
  } finally {
    await env.stop()
  }
})

test('受限配方拒绝非法排版，渲染清单不能替换已确认色板或摘要', () => {
  const layout = {
    layoutKey: 'atlas-route',
    variant: 0,
    palette: ['#112233', '#ffffff'],
    screenshotDigest: 'a'.repeat(64),
  } as const
  const plan = renderPlanForSnapshot(snapshotPayload(), undefined, {
    ...layout,
    palette: [...layout.palette],
  })
  for (const change of [
    { palette: ['#112233', 'url(x)'] },
    { style: 'absolute' },
    { layoutKey: 'custom' },
    { variant: 3 },
    { screenshotDigest: 'bad' },
  ]) {
    assert.throws(() => parseRecipe({ ...plan.recipe, layout: { ...layout, ...change } }), {
      code: 'RENDER_RECIPE_INVALID',
    })
  }
  const outputBytes = Buffer.from('synthetic')
  const manifest = manifestFor(plan, outputBytes)
  manifest.layout = { ...layout, palette: [...layout.palette] }
  assert.equal(verifyAnimationRender({ plan, manifest, outputBytes }).ok, true)
  for (const change of [{ palette: ['#332211', '#ffffff'] }, { screenshotDigest: 'b'.repeat(64) }]) {
    const changed: typeof manifest = { ...manifest, layout: { ...manifest.layout, ...change } }
    assert.deepEqual(verifyAnimationRender({ plan, manifest: changed, outputBytes }).failures, [
      'renderRecipeDigest',
    ])
  }
})

import { displayFrame } from '../src/edit-approval/display.ts'
test('CY-LAYOUT-FRAME 转场和字幕未就位时跳过中点，指定帧与手选优先', () => {
  const span = { start: 10, end: 90 }
  const timed = {
    ...span,
    stable: [
      { start: 22, end: 33 },
      { start: 60, end: 86 },
    ],
  }
  assert.equal(displayFrame(span).frame, 50)
  assert.equal(displayFrame(timed).frame, 73)
  assert.equal(displayFrame({ ...timed, proposal: 90 }).frame, 73)
  assert.equal(displayFrame({ ...timed, proposal: 15 }).frame, 15)
  assert.equal(displayFrame({ ...timed, proposal: 15, manual: 89 }).frame, 89)
  assert.throws(() => displayFrame({ ...span, manual: 90 }), /重新选择/u)
})
