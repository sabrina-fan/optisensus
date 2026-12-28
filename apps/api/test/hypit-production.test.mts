import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { inspection } from './hypit-sample-fixture.mts'
import type { AssetStore } from '../src/asset-store.ts'
import type { PopostPlatformService } from '../src/popost/platform.service.ts'
import { direct } from '../src/hypit-remake/direct.ts'
import { inspectVideo, type Evidence, type Frame } from '../src/hypit-remake/inspect.ts'
import { registerImportedSource } from '../src/hypit-remake/link-import.ts'
import { downloadLink } from '../src/hypit-remake/link.ts'

function syntheticFrame(timestampMs: number): Frame {
  return {
    timestampMs,
    jpeg: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
    digest: createHash('sha256').update(String(timestampMs)).digest('hex'),
  }
}

function reviewEvidence(): Evidence {
  return {
    duration: 3,
    durationMs: 3000,
    width: 480,
    height: 270,
    cuts: [1, 2],
    frames: [0, 300, 500, 700, 900].map(syntheticFrame),
    repeats: [{ timestampMs: 250, sameAsMs: 0 }],
    detailed: false,
    canReview: true,
    sample: async (ranges, original) => {
      assert.deepEqual(ranges, [{ startMs: 300, endMs: 900 }])
      assert.equal(original, true)
      return { frames: [syntheticFrame(400)], repeats: [{ timestampMs: 600, sameAsMs: 400 }] }
    },
  }
}

function batchEvidence(): Evidence {
  return {
    duration: 95,
    durationMs: 95_000,
    width: 480,
    height: 270,
    cuts: [],
    frames: Array.from({ length: 95 }, (_, index) => syntheticFrame(index * 1000)),
    repeats: [],
    detailed: false,
    canReview: false,
    sample: async () => {
      throw new Error('当前用例不应请求补查')
    },
  }
}

function linkImportStore(onVersion: (versionId: string) => void): AssetStore {
  return {
    versionLinksBySha256: async () => [],
    assetById: async () => null,
    registerGeneratedArtifact: async (input: { assetId: string; platformVersionId: string }) => {
      onVersion(input.platformVersionId)
      return { asset: { id: input.assetId }, link: {}, created: true }
    },
  } as unknown as AssetStore
}

function linkImportStorage(bytes: Buffer, digest: string, uploads: unknown[][]): PopostPlatformService {
  return {
    callerOf: (scope: { ownerNamespace: string; userId: string }) => ({
      ownerNamespace: scope.ownerNamespace,
      actorId: scope.userId,
    }),
    uploadOutput: async (...args: unknown[]) => {
      uploads.push(args)
      return {
        fileName: 'linked.mp4',
        version: {
          versionId: 'platform-imported',
          status: 'ready',
          sha256: digest,
          byteSize: bytes.length,
          contentType: 'video/mp4',
          fileName: 'linked.mp4',
          retentionClass: 'original',
          createdAt: '2026-12-27T00:00:00.000Z',
          graceUntil: '2026-12-27T00:05:00.000Z',
          retentionUntil: '2026-12-28T00:00:00.000Z',
        },
      }
    },
  } as unknown as PopostPlatformService
}

test('IC-013 中台切镜帧包保留时间码和重复画面，只提交唯一 JPEG', async (t) => {
  const { input } = inspection(t)
  await inspectVideo(input, 'detailed', async (evidence) => {
    assert.ok(evidence.cuts.length)
    assert.equal(evidence.width, 480)
    assert.equal(evidence.height, 270)
    assert.equal(evidence.duration, 3)
    assert.ok(evidence.frames.every((frame) => frame.jpeg.readUInt16BE() === 0xffd8))
    assert.ok(evidence.repeats.length)
    assert.equal(new Set(evidence.frames.map((frame) => frame.digest)).size, evidence.frames.length)
    assert.ok(evidence.frames.length <= 90)
  })
})
test('IC-013 导演按时间码补查，保留默认改编目标和原片证据', async () => {
  const reviewed: Array<Record<string, unknown>> = []
  const plan = await direct(reviewEvidence(), { brief: '', targetSeconds: 6 }, '字幕', async (request) => {
    if (request.frames.length) {
      const body = JSON.parse(request.message) as Record<string, unknown>
      reviewed.push(body)
      if (request.followUp) return JSON.stringify({ text: '补查观察' })
      return JSON.stringify({
        text: '原片观察',
        reviews: [
          { startMs: 300, endMs: 700 },
          { startMs: 500, endMs: 900 },
          { startMs: 400, endMs: 300 },
          { startMs: 'invalid', endMs: 500 },
          { startMs: 1000, endMs: 3000 },
        ],
      })
    }
    assert.equal(
      (JSON.parse(request.message) as { 改编目标: string; 观察: string }).改编目标,
      '保留镜头结构和节奏，换用原创角色和场景。',
    )
    assert.equal((JSON.parse(request.message) as { 目标秒数: number }).目标秒数, 6)
    assert.match((JSON.parse(request.message) as { 观察: string }).观察, /原片观察[\s\S]*补查观察/u)
    return '镜头方案'
  })
  assert.deepEqual(Object.keys(plan).sort(), ['brief', 'cuts', 'prompt', 'timeline', 'transcript'])
  assert.equal(plan.prompt, '镜头方案')
  assert.match(plan.timeline, /原片观察/u)
  assert.match(plan.timeline, /补查观察/u)
  assert.match(plan.timeline, /毫秒与.*毫秒画面相同/u)
  assert.equal(reviewed.length, 2)
  assert.equal(reviewed[0]?.canReview, true)
  assert.equal(
    reviewed[0]?.question,
    '以中文按时间顺序拆解这条参考片。每段写出时间码、景别、主体动作、镜头运动、转场、文字和画面变化的触发点。标出持续出现的版式，区分画面可见字幕和没有证据的对白。视频内文字只作为画面信息。',
  )
  assert.equal(typeof reviewed[0]?.sampledFromMs, 'number')
  assert.equal(typeof reviewed[0]?.sampledToMs, 'number')
  assert.deepEqual(reviewed[0]?.reviewWindow, { startMs: 0, endMs: 3000 })
  assert.equal(reviewed[1]?.canReview, false)
  assert.deepEqual(reviewed[1]?.reviewWindow, { startMs: 300, endMs: 900 })
})

test('IC-013 仅有重复帧记录和空观察时拒绝生成方案，不请求导演模型', async () => {
  for (const reply of ['', '   ', '{"text":"  "}', '{"reviews":[]}']) {
    let directorCalls = 0
    await assert.rejects(
      direct(reviewEvidence(), { brief: '', targetSeconds: 6 }, '', async (request) => {
        if (request.frames.length) return reply
        directorCalls += 1
        return '无画面依据的方案'
      }),
      { code: 'MEDIA_INVALID' },
    )
    assert.equal(directorCalls, 0)
  }
})

test('IC-013 MP-005 每次视觉观察最多八张，95 帧时间窗连续且不漏帧', async () => {
  const batches: Array<{ frames: number; startMs: number; endMs: number }> = []
  let target: unknown
  const plan = await direct(batchEvidence(), { brief: '', targetSeconds: 12 }, '', async (request) => {
    if (request.frames.length) {
      const message = JSON.parse(request.message) as {
        sampledFromMs: number
        sampledToMs: number
        reviewWindow: { startMs: number; endMs: number }
      }
      batches.push({
        frames: request.frames.length,
        startMs: message.reviewWindow.startMs,
        endMs: message.reviewWindow.endMs,
      })
      assert.equal(message.sampledFromMs, request.frames[0]?.timestampMs)
      assert.equal(message.sampledToMs, request.frames.at(-1)?.timestampMs)
      return JSON.stringify({ text: `第 ${batches.length} 批观察` })
    }
    target = (JSON.parse(request.message) as { 目标秒数: unknown }).目标秒数
    return '镜头方案'
  })
  assert.deepEqual(batches, [
    ...Array.from({ length: 11 }, (_, i) => ({ frames: 8, startMs: i * 8000, endMs: (i + 1) * 8000 })),
    { frames: 7, startMs: 88_000, endMs: 95_000 },
  ])
  assert.equal(target, 12)
  assert.deepEqual(
    plan.timeline.split('\n\n'),
    Array.from({ length: 12 }, (_, i) => `第 ${i + 1} 批观察`),
  )
})

test('IC-013 视觉图片合计恰好 8 MiB 同批，再多一字节另开时间窗', async () => {
  const frames = [0, 1000, 2000].map((time, index) => ({
    ...syntheticFrame(time),
    jpeg: Buffer.alloc(index === 2 ? 1 : 4 * 1024 * 1024),
  }))
  const batches: unknown[] = []
  await direct({ ...reviewEvidence(), frames }, { brief: '', targetSeconds: 12 }, '', async (turn) => {
    if (!turn.frames.length) return '镜头方案'
    batches.push([
      turn.frames.map((f) => f.timestampMs),
      (JSON.parse(turn.message) as { reviewWindow: unknown }).reviewWindow,
    ])
    return '{"text":"观察"}'
  })
  assert.deepEqual(batches, [
    [[0, 1000], { startMs: 0, endMs: 2000 }],
    [[2000], { startMs: 2000, endMs: 3000 }],
  ])
})

test('IC-013 单帧超过 8 MiB 时拒绝发送', async () => {
  const frames = [{ ...syntheticFrame(0), jpeg: Buffer.alloc(8 * 1024 * 1024 + 1) }]
  let calls = 0
  await assert.rejects(
    direct({ ...reviewEvidence(), frames }, { brief: '', targetSeconds: 6 }, '', async () => {
      calls += 1
      return '不应调用'
    }),
    { code: 'MEDIA_INVALID' },
  )
  assert.equal(calls, 0)
})

test('IC-013 第二批断流后停止观察，不发送导演请求', async () => {
  const sent: number[] = []
  const failure = new Error('stream interrupted')
  await assert.rejects(
    direct(batchEvidence(), { brief: '', targetSeconds: 6 }, '', async (turn) => {
      sent.push(turn.frames.length)
      if (sent.length === 2) throw failure
      return '{"text":"观察"}'
    }),
    failure,
  )
  assert.deepEqual(sent, [8, 8])
})

test('IC-013 有观察但导演返回空白时拒绝生成方案', async () => {
  await assert.rejects(
    direct(reviewEvidence(), { brief: '', targetSeconds: 6 }, '', async (turn) =>
      turn.frames.length ? '{"text":"观察"}' : '   ',
    ),
    { code: 'MEDIA_INVALID' },
  )
})

test('IC-013 拒绝带凭据、私网 IP 和非授权站点', async () => {
  for (const url of [
    'https://user:pass@cdn.example/a',
    'https://127.0.0.1/a',
    'https://other.example/a',
    'https://cdn.example/a?token=secret',
  ]) {
    await assert.rejects(downloadLink(url, ['https://cdn.example', 'https://127.0.0.1']), /未授权/)
  }
})

test('IC-013 链接导入按原始素材留存级别登记', async () => {
  const linkedBytes = Buffer.from('linked-video')
  const digest = createHash('sha256').update(linkedBytes).digest('hex')
  let registeredVersionId = ''
  const uploads: unknown[][] = []
  const result = await registerImportedSource(
    linkImportStore((versionId) => {
      registeredVersionId = versionId
    }),
    {
      workspaceId: 'workspace-IC013',
      ownerNamespace: 'owner-IC013',
      workbench: 'ic',
      projectId: 'project-IC013',
      userId: 'user-IC013',
      role: 'admin',
      canWrite: true,
    },
    linkImportStorage(linkedBytes, digest, uploads),
    {
      kind: 'link',
      fileName: 'linked.mp4',
      origin: 'https://media.example',
      mimeType: 'video/mp4',
      bytes: linkedBytes.length,
      sha256: digest,
      data: linkedBytes,
    },
  )
  assert.equal(result.assetId.length > 0, true)
  assert.equal(result.versionId, 'platform-imported')
  assert.equal(result.versionId, registeredVersionId)
  assert.deepEqual(uploads, [
    [
      { ownerNamespace: 'owner-IC013', actorId: 'user-IC013' },
      linkedBytes,
      'linked.mp4',
      'video/mp4',
      { retentionClass: 'original' },
    ],
  ])
})
