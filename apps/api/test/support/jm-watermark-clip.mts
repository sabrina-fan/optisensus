import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { syntheticClip, withTempFile } from './jm-014-composition-media.mts'

const ffmpeg = process.env.OPTISENSUS_RENDER_FFMPEG ?? 'ffmpeg'
// 右下角用白色笔画构造 AI 标识，避免测试机依赖字体或 drawtext。
export function markedClip() {
  const mark = [
    [600, 1200, 8, 48],
    [632, 1200, 8, 48],
    [600, 1200, 40, 8],
    [600, 1220, 40, 8],
    [660, 1200, 8, 48],
  ]
  const filter = mark.map((box) => 'drawbox=' + box.join(':') + ':white:fill').join(',')
  return withTempFile(syntheticClip({ color: 'red', seconds: 4 }), (path) =>
    execFileSync(
      ffmpeg,
      [
        '-v',
        'error',
        '-i',
        path,
        '-vf',
        filter,
        '-c:v',
        'libx264',
        '-c:a',
        'copy',
        '-movflags',
        'frag_keyframe+empty_moov',
        '-f',
        'mp4',
        'pipe:1',
      ],
      { timeout: 30000 },
    ),
  )
}

export function assertMark(bytes: Buffer) {
  withTempFile(bytes, (path) => {
    for (const at of ['0.1', '2', '3.9']) {
      const frame = execFileSync(
        ffmpeg,
        [
          '-v',
          'error',
          '-ss',
          at,
          '-i',
          path,
          '-frames:v',
          '1',
          '-vf',
          'crop=80:48:600:1200',
          '-pix_fmt',
          'gray',
          '-f',
          'rawvideo',
          'pipe:1',
        ],
        { timeout: 30000 },
      )
      assert.equal(frame.length, 80 * 48)
      for (const [x, y] of [
        [4, 38],
        [36, 36],
        [20, 4],
        [20, 24],
        [64, 36],
      ] as const)
        assert.ok(frame[y * 80 + x]! > 220, 'AI 笔画缺失 ' + at)
      for (const [x, y] of [
        [20, 14],
        [20, 36],
        [50, 26],
      ] as const)
        assert.ok(frame[y * 80 + x]! < 120, 'AI 标识被遮挡 ' + at)
    }
  })
}
