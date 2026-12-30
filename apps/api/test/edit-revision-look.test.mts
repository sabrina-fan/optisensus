import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  applyOperationsToDraft,
  computeRecipePatchDiff,
  parseRecipePatchOutput,
} from '../src/edit-revision/index.ts'

const base = {
  title: '雨后',
  effect: 'motion-bar',
  fontFamily: 'Noto Sans CJK SC',
  audioMode: 'silent' as const,
  timeline: { width: 160, height: 90, fps: 2, frames: 20, durationSeconds: 10 },
  inputAsset: {
    assetId: 'bg',
    versionId: 'v1',
    fileName: 'bg.png',
    sha256: 'a'.repeat(64),
    byteSize: 100,
    contentType: 'image/png' as const,
  },
}
function parse(...operations: unknown[]) {
  return parseRecipePatchOutput({ summary: '调整画面', operations }).operations
}
test('CY-REVISION-LOOK 样片配色可预览，成片不可改配色', () => {
  for (const value of ['cream', 'white', 'dark']) {
    const ops = parse({ op: 'set_palette', value })
    assert.equal(applyOperationsToDraft(base, ops, undefined, 'sample').look?.palette, value)
    assert.equal(computeRecipePatchDiff(base, ops, undefined, 'sample')[0]?.field, 'look.palette')
    assert.throws(() => applyOperationsToDraft(base, ops, undefined, 'final'), /成片/)
  }
})

const look = {
  subtitles: [{ fromFrame: 2, toFrame: 8, text: '雨停了' }],
  motions: [
    { fromFrame: 0, toFrame: 8 },
    { fromFrame: 9, toFrame: 18 },
  ],
  illustrations: [
    {
      nodeId: 'scene-art',
      instance: 'main',
      fromFrame: 0,
      toFrame: 9,
      assetId: 'art',
      versionId: 'v2',
      sha256: 'b'.repeat(64),
      byteSize: 380,
      contentType: 'image/png' as const,
    },
  ],
}
const source = { ...base, look }
test('字幕只改字号，缺字幕或样片范围外拒绝', () => {
  for (const value of ['larger', 'smaller']) {
    const ops = parse({ op: 'set_captions', value })
    assert.equal(applyOperationsToDraft(source, ops, undefined, 'sample').look?.captions, value)
    assert.throws(() => applyOperationsToDraft(base, ops, undefined, 'final'), /没有可调整的字幕/)
    assert.throws(
      () => applyOperationsToDraft(source, ops, undefined, 'sample', { startFrame: 8, endFrame: 20 }),
      /没有可调整的字幕/,
    )
  }
})
test('动效局部唯一命中，全段调整重置局部，保留时间线', () => {
  const motion = (at: number | null, value = 'faster') =>
    applyOperationsToDraft(source, parse({ op: 'set_motion', value, at }), undefined, 'sample')
  const draft = motion(2)
  assert.deepEqual(
    draft.look?.motions?.map((m) => m.speed),
    ['faster', undefined],
  )
  assert.deepEqual(draft.output, { width: 160, height: 90, fps: 2, frames: 20 })
  assert.deepEqual(
    motion(null, 'slower').look?.motions?.map((m) => m.speed),
    ['slower', 'slower'],
  )
  for (const at of [4.25, 9.9, 10]) assert.throws(() => motion(at), /标记/)
  assert.throws(() => motion(null, '1.5'))
})
test('只隐藏成片既有插画，保留底图，拒绝混合、伪造和错版', () => {
  const hide = {
    op: 'hide_illustration',
    nodeId: 'scene-art',
    instance: 'main',
    fromFrame: 0,
    toFrame: 9,
    versionId: 'v2',
  }
  const apply = (op: unknown) => applyOperationsToDraft(source, parse(op), undefined, 'final')
  assert.equal(apply(hide).look?.illustrations?.[0]?.hidden, true)
  assert.deepEqual(apply(hide).asset, base.inputAsset)
  for (const change of [
    { instance: 'copy-1' },
    { nodeId: 'video-main' },
    { fromFrame: 1 },
    { versionId: 'v1' },
    { path: 'a' },
  ])
    assert.throws(() => apply({ ...hide, ...change }))
  assert.throws(() => parse(hide, { op: 'set_title', value: 'x' }))
  assert.throws(() => applyOperationsToDraft(source, parse(hide), undefined, 'sample'))
})

import { parseCreateAnimationSnapshotBody } from '../src/animation/policy.ts'
import { buildAnimationSnapshot, renderPlanForSnapshot, snapshotDigestOf } from '../src/animation/snapshot.ts'
import { ASSET, templateInput } from './support/animation-domain-fixtures.mts'
test('原声绑定不允许时间线补丁使音轨与画面错位', () => {
  const original = { assetId: 'video', versionId: 'v1', byteSize: 100, sha256: 'a'.repeat(64) }
  const bound = { ...base, look: { ...look, editorRevision: 0, original } }
  assert.throws(() => applyOperationsToDraft(bound, parse({ op: 'set_timeline', fps: 4 })), /原声/)
  assert.equal(
    applyOperationsToDraft(bound, parse({ op: 'set_title', value: '新标题' })).look?.original?.versionId,
    'v1',
  )
})
test('旧稿不改摘要，新快照冻结外观，拒绝客户端指定素材、路径和字节', () => {
  const { template, snapshot } = templateInput()
  const output = { width: 160, height: 90, fps: 2, frames: 20 }
  const input = { template, snapshot, asset: ASSET, output }
  const old = buildAnimationSnapshot(input)
  assert.equal(renderPlanForSnapshot(old).snapshotDigest, snapshotDigestOf(old))
  const next = buildAnimationSnapshot({ ...input, look: { palette: 'cream' } })
  assert.equal(renderPlanForSnapshot(next).recipe.look?.palette, 'cream')
  assert.notEqual(snapshotDigestOf(next), snapshotDigestOf(old))
  assert.throws(() => renderPlanForSnapshot({ ...next, look: { palette: 'red' } }))
  const body = {
    template: { templateId: template.templateId, version: 1 },
    asset: { assetId: ASSET.assetId, versionId: ASSET.versionId },
    output,
  }
  assert.ok(parseCreateAnimationSnapshotBody({ ...body, look: { editorRevision: 1 } }).ok)
  assert.ok(parseCreateAnimationSnapshotBody({ ...body, look: { editorRevision: 0 } }).ok)
  for (const bad of [{ path: 'file' }, { bytes: 'xyz' }, { illustrations: [] }, { editorRevision: -1 }])
    assert.equal(parseCreateAnimationSnapshotBody({ ...body, look: { editorRevision: 1, ...bad } }).ok, false)
})

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderFixedRecipe } from '../src/render/engine.ts'
import { cardRecipe, copyRenderInputs, renderTools, sha256, tempDir } from './support/render-fixtures.mts'
process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
function createSources(work: string, ff: (...args: string[]) => Buffer) {
  const video = join(work, 'voice.mp4')
  ff(
    '-f',
    'lavfi',
    '-i',
    'color=red:s=320x180:r=10:d=1',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=1',
    '-c:v',
    'libx264',
    '-c:a',
    'aac',
    video,
  )
  const voice = readFileSync(video)
  const art = ff(
    '-f',
    'lavfi',
    '-i',
    'color=lime:s=64x64',
    '-frames:v',
    '1',
    '-f',
    'image2pipe',
    '-vcodec',
    'png',
    'pipe:1',
  )
  return { voice, art }
}

async function mediaFixture(t: import('node:test').TestContext) {
  const inputsRoot = await copyRenderInputs(t)
  const work = await tempDir(t)
  const tools = renderTools()
  const ff = (...args: string[]) =>
    execFileSync(tools.ffmpegPath, ['-v', 'error', '-y', ...args], { timeout: 10000 })
  const { voice, art } = createSources(work, ff)
  const original = { assetId: 'source', versionId: 'orig', byteSize: voice.length, sha256: sha256(voice) }
  const slot = { ...look.illustrations[0]!, sha256: sha256(art), byteSize: art.length }
  const media = new Map([
    [original.sha256, voice],
    [slot.sha256, art],
  ])
  async function run(name: string, changes: object) {
    const outputPath = join(work, name + '.mp4')
    const recipe = cardRecipe(inputsRoot, {
      output: { width: 320, height: 180, fps: 10, frames: 10 },
      audio: { mode: 'source' },
      look: {
        editorRevision: 1,
        original,
        illustrations: [slot],
        subtitles: look.subtitles,
        motions: [{ fromFrame: 0, toFrame: 10 }],
        ...changes,
      },
    })
    const manifest = await renderFixedRecipe({
      recipe,
      inputsRoot,
      lookMedia: media,
      tools,
      outputPath,
      scratchRoot: join(work, 'scratch'),
    })
    assert.equal(manifest.output.frames, 10)
    assert.equal(manifest.output.durationSeconds, 1)
    assert.equal(manifest.output.audio.mode, 'source')
    const audio = ff('-i', outputPath, '-map', '0:a', '-f', 's16le', 'pipe:1')
    assert.ok(audio.some((byte) => byte !== 0))
    const pixels = ff(
      '-ss',
      '0.4',
      '-i',
      outputPath,
      '-frames:v',
      '1',
      '-pix_fmt',
      'rgb24',
      '-f',
      'rawvideo',
      'pipe:1',
    )
    return { audio, pixels }
  }
  return { run, slot, media }
}

test('同一原声下解码画面随配色、插画、字幕与动效变化，时钟和音轨保持一致', { timeout: 90000 }, async (t) => {
  const { run, slot, media } = await mediaFixture(t)
  const before = await run('before', {})
  const silent = execFileSync(
    renderTools().ffmpegPath,
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=blue:s=320x180:r=10:d=1',
      '-c:v',
      'libx264',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ],
    { timeout: 10000 },
  )
  media.set(sha256(silent), silent)
  await assert.rejects(
    run('missing-audio', {
      original: {
        assetId: 'silent',
        versionId: 'silent-v1',
        sha256: sha256(silent),
        byteSize: silent.length,
      },
    }),
    /ffmpeg|音轨|编码/u,
  )
  for (const [name, patch] of Object.entries({
    warm: { palette: 'cream' },
    white: { palette: 'white' },
    dark: { palette: 'dark' },
    captions: { captions: 'larger' },
    smaller: { captions: 'smaller' },
    slower: { motions: [{ fromFrame: 0, toFrame: 10, speed: 'slower' }] },
    motion: { motions: [{ fromFrame: 0, toFrame: 10, speed: 'faster' }] },
    hidden: { illustrations: [{ ...slot, hidden: true }] },
  })) {
    const after = await run(name, patch)
    assert.ok(!before.pixels.equals(after.pixels), name)
    assert.ok(before.audio.equals(after.audio), name)
  }
})
