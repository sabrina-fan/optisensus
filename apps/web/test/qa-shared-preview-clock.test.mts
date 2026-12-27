import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { generatePreviewProxy } from './support/preview-web-services.mts'

test('共享预览的 MP4 实帧、逐帧时钟与 MP-003 回执一致', { timeout: 30000 }, async () => {
  const fixture = await generatePreviewProxy()
  const output = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height,time_base,duration_ts,avg_frame_rate:frame=pts',
      '-of',
      'json',
      'pipe:0',
    ],
    { input: fixture.bytes, encoding: 'utf8', timeout: 10000 },
  )
  const media: unknown = JSON.parse(output)
  assert.equal(fixture.durationPts, 30000)
  assert.equal(fixture.timeBaseNumerator, 1)
  assert.equal(fixture.timeBaseDenominator, 30000)
  assert.ok(media && typeof media === 'object' && 'frames' in media && Array.isArray(media.frames))
  assert.equal(media.frames.length, 30)
  assert.partialDeepStrictEqual(media, {
    streams: [
      {
        width: 404,
        height: 720,
        avg_frame_rate: '30/1',
        time_base: '1/30000',
        duration_ts: 30000,
      },
    ],
    frames: Array.from({ length: 30 }, (_, index) => ({ pts: index * 1000 })),
  })
})
