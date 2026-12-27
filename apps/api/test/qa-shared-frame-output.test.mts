import assert from 'node:assert/strict'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { extractFrameJpeg, generateSyntheticClip } from './support/frame-studio-ffmpeg.mts'

test('并发取帧仅返回各自 JPEG，失败和重试不覆盖同名文件', { timeout: 30000 }, async (t) => {
  const clip = await generateSyntheticClip({ width: 96, height: 64, frameCount: 2 })
  t.after(clip.cleanup)
  const dir = dirname(clip.path)
  const existing = join(dir, 'frame.jpg')
  await writeFile(existing, '保留')
  const before = await readdir(dir)
  const extract = (frameIndex: number) =>
    extractFrameJpeg({ sourcePath: clip.path, frameIndex, width: 96, height: 64, qualityPercent: 88 })
  const [first, second] = await Promise.all([extract(0), extract(1)])
  for (const jpeg of [first, second]) {
    assert.equal(jpeg.readUInt16BE(0), 0xffd8)
    assert.equal(jpeg.readUInt16BE(jpeg.length - 2), 0xffd9)
  }
  assert.notDeepEqual(first, second)
  await assert.rejects(extract(2), /取帧/)
  assert.deepEqual(await extract(0), first)
  assert.equal(await readFile(existing, 'utf8'), '保留')
  assert.deepEqual(await readdir(dir), before)
})
