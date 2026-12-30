import { buildProjectPackage } from '../../src/editor-delivery/package.ts'
import { readProjectZip } from '../../src/editor-delivery/zip.ts'
import { editorAssetKey } from '../../src/editor/timeline.ts'
import type { TestContext } from 'node:test'
import type { EditorSnapshot } from '../../src/editor/types.ts'
import { editorLayerCatalog } from '../../src/editor/layers.ts'
import { buildRenderArgs } from '../../src/editor-delivery/render-plan.ts'
import { rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveTools } from '../../src/render/engine-support.ts'
import assert from 'node:assert/strict'
function prepareLayerVideo() {
  const dir = mkdtempSync(join(tmpdir(), 'editor-layers-'))

  const sourcePath = join(dir, 'source.mp4'),
    imagePath = join(dir, 'split.png'),
    videoPath = join(dir, 'pulse.mp4'),
    outputPath = join(dir, 'result.mp4')
  const ff = (...args: string[]) =>
    execFileSync(resolveTools(undefined).ffmpegPath, ['-v', 'error', ...args], { timeout: 20000 })
  ff(
    '-f',
    'lavfi',
    '-i',
    'color=black:s=100x100:r=10:d=2',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=2',
    sourcePath,
  )
  ff(
    '-f',
    'lavfi',
    '-i',
    'color=blue:s=200x100,drawbox=x=100:w=100:h=100:c=red:t=fill',
    '-frames:v',
    '1',
    imagePath,
  )
  ff(
    '-f',
    'lavfi',
    '-i',
    "color=black:s=100x100:r=10:d=1,drawbox=w=100:h=100:c=white:t=fill:enable='eq(n,2)'",
    videoPath,
  )
  return { dir, sourcePath, imagePath, videoPath, outputPath, ff }
}
function assertLayerPixels(rgb: Buffer, endMode: 'loop' | 'hold') {
  const restored = endMode === 'hold'
  assert.equal(rgb.length, 600000)
  for (let n = 0; n < 20; n++) {
    const sample = (x: number, y: number, channel: number) => rgb[(n * 10000 + y * 100 + x) * 3 + channel]!
    const active = n >= 3 && n < 14
    assert.equal(sample(50, 75, 2) > 180, active, '底层 ' + n)
    assert.equal(sample(25, 25, 0) > 180, active && !restored, '插画 ' + n)
    assert.equal(sample(25, 25, 2) > 180, active && restored, '还原 ' + n)
    assert.equal(
      sample(75, 25, 1) > 180,
      active && (n === 3 || (!restored && n % 2 === 1)),
      endMode + ' ' + n,
    )
  }
}

export function verifyLayerVideo(t: TestContext, base: EditorSnapshot) {
  const { dir, sourcePath, imagePath, videoPath, outputPath, ff } = prepareLayerVideo()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const video = base.source.asset
  const main = { ...base.replacements[0]!, fromFrame: 3, toFrame: 14, x: 0 }
  const art = { ...main, nodeId: 'scene-art', x: 100 }
  for (const endMode of ['loop', 'hold'] as const) {
    const copy = { ...main, instance: 'copy-1', asset: video, sourceIn: 2, sourceFrames: 4, endMode }
    const restored = endMode === 'hold'
    const snapshot = {
      ...base,
      source: { ...base.source, width: 100, height: 100, fps: 10, frameCount: 20 },
      replacements: restored ? [main, copy] : [main, art, copy],
    }
    const replacementPaths = restored ? [imagePath, videoPath] : [imagePath, imagePath, videoPath]
    ff(...buildRenderArgs({ snapshot, sourcePath, replacementPaths, hasAudio: true, outputPath }))
    const rgb = ff('-i', outputPath, '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1')
    assertLayerPixels(rgb, endMode)
    const audio = ff('-i', outputPath, '-map', '0:a:0', '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1')
    let cycles = 0
    for (let i = 2; i < 16000; i += 2) if (audio.readInt16LE(i - 2) < 0 && audio.readInt16LE(i) >= 0) cycles++
    assert.ok(Math.abs(cycles - 440) < 5, '原声频率 ' + cycles)
  }
}
export function verifyLayerPackage(base: EditorSnapshot, sourceBytes: Buffer, imageBytes: Buffer) {
  const layers = editorLayerCatalog(base.source)
  const replacements = layers.map(({ nodeId, instance }, index) => ({
    ...base.replacements[0]!,
    nodeId,
    instance,
    x: index * 50,
    y: 25,
  }))
  const snapshot = { ...base, layers, replacements }
  const members = readProjectZip(
    buildProjectPackage({
      snapshot,
      assets: new Map([
        [editorAssetKey(base.source.asset.assetId, base.source.asset.versionId), sourceBytes],
        [editorAssetKey(replacements[0]!.asset.assetId, replacements[0]!.asset.versionId), imageBytes],
      ]),
      metadata: { revision: 3, exportId: 'layer-test', exportedAt: '2026-12-24T00:00:00.000Z' },
    }),
  )
  const data = JSON.parse(members.get('project/project.json')!.toString()) as { snapshot: EditorSnapshot }
  assert.deepEqual(data.snapshot.layers, layers)
  assert.deepEqual(
    data.snapshot.replacements.map(({ asset, ...entry }) => ({ ...entry, asset: asset.versionId })),
    replacements.map(({ asset, ...entry }) => ({ ...entry, asset: asset.versionId })),
  )
}
