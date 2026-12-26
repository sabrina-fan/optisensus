import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildRenderArgs } from '../src/editor-delivery/render-plan.ts'
import { test } from 'node:test'
import { pauseTrimStateOf } from '../src/editor/pause-state.ts'
import { outputTimelineOf } from '../src/editor/pause-timeline.ts'
import { analysisRecord, initialSnapshot, speechEvidence } from './support/editor-pause-domain-fixtures.mts'
import { ffmpegPathForTests } from './support/hypit-fixtures.mts'

function silenceEdges() {
  // 仅生成本机合成声音。检测值以毫秒注入，模拟两路人声区间。
  const report = execFileSync(
    ffmpegPathForTests(),
    [
      '-nostdin',
      '-hide_banner',
      '-f',
      'lavfi',
      '-i',
      "aevalsrc=exprs='if(between(t,1,2)+between(t,3,5),0,0.5*sin(2*PI*440*t))':s=16000:d=6",
      '-af',
      'silencedetect=noise=-45dB:d=0.62,ametadata=print:file=-',
      '-f',
      'null',
      '-',
    ],
    { encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  return [...report.matchAll(/lavfi\.silence_(?:start|end)=([0-9.]+)/gu)].map((m) =>
    Math.round(Number(m[1]) * 1000),
  )
}

test('CY-001 两段静音各保留两侧 200ms，人工确认后六秒保留 3.8 秒', () => {
  const edges = silenceEdges()
  assert.deepEqual(edges, [1000, 2000, 3000, 5000])
  const voice = {
    intervals: [
      { beginMs: 0, endMs: 1000 },
      { beginMs: 2000, endMs: 3000 },
      { beginMs: 5000, endMs: 6000 },
    ],
    totalMs: 3000,
  }
  const analysis = analysisRecord(
    speechEvidence({
      silence: {
        noiseDb: -45,
        minDurationMs: 620,
        intervals: [
          { beginMs: edges[0]!, endMs: edges[1]! },
          { beginMs: edges[2]!, endMs: edges[3]! },
        ],
        totalMs: 3000,
      },
      voice,
      localVoice: voice,
      voiceComparison: { overlapMs: 3000, cloudVoiceMs: 3000, localVoiceMs: 3000, consistent: true },
    }),
  )
  const snapshot = { ...initialSnapshot(), subtitles: [] }
  const pauseTrim = pauseTrimStateOf({
    snapshot,
    analysis,
    request: {
      enabled: true,
      analysisId: analysis.id,
      confirmedCutPointIds: analysis.cutPoints.map((p) => p.id),
    },
  })
  assert.ok(pauseTrim)
  const result = outputTimelineOf({ ...snapshot, pauseTrim })
  assert.deepEqual(result.keepSegments, [
    { fromFrame: 0, toFrame: 36 },
    { fromFrame: 54, toFrame: 96 },
    { fromFrame: 144, toFrame: 180 },
  ])
  assert.equal(result.outputDurationSeconds, 3.8)
  assert.equal(outputTimelineOf(snapshot).outputFrameCount, 180)
})

test('CY-001 原始静音时间不变，按秒留白后半帧取偶，确认才裁掉对应帧', () => {
  for (const [beginMs, endMs, start, end] of [
    [1549, 3949, 52, 112],
    [1550, 3950, 52, 112],
    [1551, 3951, 53, 113],
    [1250, 3850, 44, 110],
    [1650, 4050, 55, 115],
  ] as const) {
    const analysis = analysisRecord(
      speechEvidence({
        silence: { intervals: [{ beginMs, endMs }], totalMs: endMs - beginMs },
        voice: { intervals: [{ beginMs: 0, endMs: 1000 }], totalMs: 1000 },
        localVoice: { intervals: [{ beginMs: 0, endMs: 1000 }], totalMs: 1000 },
        voiceComparison: { consistent: true, overlapMs: 1000, localVoiceMs: 1000, cloudVoiceMs: 1000 },
      }),
    )
    const point = analysis.cutPoints[0]!
    assert.deepEqual(
      [point.silenceStartMs, point.silenceEndMs, point.fromFrame, point.toFrame],
      [beginMs, endMs, start, end],
    )
    const snapshot = initialSnapshot()
    const pauseTrim = pauseTrimStateOf({
      snapshot,
      analysis,
      request: { enabled: true, analysisId: analysis.id, confirmedCutPointIds: [point.id] },
    })
    assert.ok(pauseTrim)
    const timeline = outputTimelineOf({ ...snapshot, pauseTrim })
    assert.deepEqual(timeline.keepSegments, [
      { fromFrame: 0, toFrame: start },
      { fromFrame: end, toFrame: 180 },
    ])
    assert.equal(timeline.outputFrameCount, 180 - end + start)
  }
})

test('CY-001 半帧剪点实出片只保留原第 0～51 和 114～179 帧', { timeout: 30000 }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cy001-cut-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const sourcePath = join(dir, 'source.mp4')
  const outputPath = join(dir, 'out.mp4')
  const ffmpeg = (args: string[]) =>
    execFileSync(ffmpegPathForTests(), ['-nostdin', '-v', 'error', ...args], { timeout: 8000 })
  // 被裁区间涂白，后段涂蓝。多留一帧或提前一帧都会改变解码后的色序。
  ffmpeg([
    '-f',
    'lavfi',
    '-i',
    "color=red:s=360x640:r=30:d=6,drawbox=color=white:t=fill:enable='between(n,52,113)',drawbox=color=blue:t=fill:enable='gte(n,114)'",
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=6:sample_rate=48000',
    '-c:v',
    'libx264',
    '-threads',
    '1',
    '-c:a',
    'aac',
    sourcePath,
  ])
  const analysis = analysisRecord(
    speechEvidence({ silence: { intervals: [{ beginMs: 1550, endMs: 4000 }], totalMs: 2450 } }),
  )
  const snapshot = initialSnapshot()
  const pauseTrim = pauseTrimStateOf({
    snapshot,
    analysis,
    request: { enabled: true, analysisId: analysis.id, confirmedCutPointIds: [analysis.cutPoints[0]!.id] },
  })
  assert.ok(pauseTrim)
  ffmpeg(
    buildRenderArgs({
      snapshot: { ...snapshot, pauseTrim },
      sourcePath,
      outputPath,
      hasAudio: true,
      replacementPaths: [],
    }),
  )
  const rgb = ffmpeg(['-i', outputPath, '-vf', 'scale=1:1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'])
  assert.equal(rgb.length, 118 * 3)
  for (let i = 0; i < 118; i++) {
    const [red, green, blue] = rgb.subarray(i * 3, i * 3 + 3)
    assert.ok(green! < 20 && (i < 52 ? red! > 220 && blue! < 20 : blue! > 220 && red! < 20), '输出帧 ' + i)
  }
})
