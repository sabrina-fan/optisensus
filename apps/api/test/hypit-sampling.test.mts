import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { inspectVideo } from '../src/hypit-remake/inspect.ts'
import { inspection } from './hypit-sample-fixture.mts'

test('IC-013 三档中台采样保留窗口、选帧与切点参数', async (t) => {
  const { input, jobs } = inspection(t)
  for (const mode of ['normal', 'detailed', 'original'] as const) {
    await inspectVideo(input, mode, async (evidence) => {
      const times = [...evidence.frames, ...evidence.repeats].map((frame) => frame.timestampMs)
      assert.deepEqual(
        times.filter((time) => time < 1200).sort((a, b) => a - b),
        {
          normal: [0, 1000],
          detailed: [0, 520, 1040],
          original: [0, 280, 560, 840, 1120],
        }[mode],
      )
      assert.equal(evidence.canReview, mode !== 'original')
      assert.deepEqual(evidence.cuts, [1, 2])
    })
  }
  assert.deepEqual(
    jobs.map(({ output }) => [output.windowMs, output.minIntervalMs]),
    [
      [4000, 1000],
      [4000, 500],
      [250, 250],
    ],
  )
  for (const job of jobs) {
    assert.equal(job.operation, 'media.frame-sample')
    assert.equal(job.contractVersion, '0.3.1')
    assert.equal(job.output.maxEdge, 640)
    assert.equal(job.output.quality, 90)
    assert.deepEqual(job.output.cutDetection, { rate: 5, size: 32, threshold: 0.22 })
    assert.equal(job.transfer.writeGrant.contentType, 'application/octet-stream')
  }
})

test('IC-013 补查分别提交不连续区间，跳过已访问帧并保留同摘要时间码', async (t) => {
  const { input, jobs } = inspection(t)
  await inspectVideo(input, 'normal', async (evidence) => {
    const ranges = [
      { startMs: 0, endMs: 1000 },
      { startMs: 2000, endMs: 2500 },
    ]
    const extra = await evidence.sample(ranges, true)
    assert.deepEqual(extra.frames, [])
    assert.deepEqual(extra.repeats, [
      { timestampMs: 280, sameAsMs: 0 },
      { timestampMs: 560, sameAsMs: 0 },
      { timestampMs: 840, sameAsMs: 0 },
      { timestampMs: 2280, sameAsMs: 2000 },
    ])
    assert.deepEqual(
      jobs.slice(1).map(({ output: { startMs, endMs } }) => ({ startMs, endMs })),
      ranges,
    )
    assert.ok(jobs.slice(1).every(({ output }) => !output.cutDetection && output.minIntervalMs === 250))
    assert.deepEqual(await evidence.sample(ranges, true), { frames: [], repeats: [] })
    assert.equal(jobs.length, 3)
  })
})

test('IC-013 非零首帧按源时钟采样，导演与补查使用相对时间', async (t) => {
  const { input, jobs } = inspection(t, '', 4000)
  await inspectVideo(input, 'normal', async (evidence) => {
    assert.deepEqual(
      evidence.frames.map((frame) => frame.timestampMs),
      [0, 1000, 2000],
    )
    await evidence.sample([{ startMs: 400, endMs: 800 }], true)
    assert.deepEqual(
      jobs.map(({ output }) => [output.startMs, output.endMs]),
      [
        [4000, 7000],
        [4400, 4800],
      ],
    )
  })
})

test('IC-013 视觉分析后原授权过期，补查使用新授权', async (t) => {
  const { input, jobs } = inspection(t)
  const issue = input.assets.issueReadGrant
  let issued = 0
  input.assets.issueReadGrant = async (caller, id, purpose) => {
    const grant = await issue(caller, id, purpose)
    if (id !== 'source') return grant
    issued += 1
    return { ...grant, url: grant.url + issued, expiresAt: new Date(Date.now() + 30_000).toISOString() }
  }
  await inspectVideo(input, 'normal', async (evidence) => {
    const later = Date.now() + 40_000
    t.mock.method(Date, 'now', () => later)
    await evidence.sample([{ startMs: 0, endMs: 800 }], true)
    assert.notEqual(jobs[0]?.transfer.readGrants[0].url, jobs[1]?.transfer.readGrants[0].url)
  })
})

test('IC-013 原片续签被拒后阻断补查，不能沿用旧授权提交', async (t) => {
  const { input, jobs } = inspection(t)
  await inspectVideo(input, 'normal', async (evidence) => {
    const later = Date.now() + 301_000
    t.mock.method(Date, 'now', () => later)
    input.assets.issueReadGrant = async () => {
      throw { status: 403, retryable: false }
    }
    await assert.rejects(evidence.sample([{ startMs: 0, endMs: 800 }], true), { code: 'MEDIA_INVALID' })
    assert.equal(jobs.length, 1)
  })
})

test('IC-013 同一运行恢复时帧包撤权阻断视觉分析，恢复授权后仍复用原任务', async (t) => {
  const { input, jobs } = inspection(t)
  input.reuse = { run: 'run-1', projectId: 'project-1', samples: new Map() }
  const issue = input.assets.issueReadGrant
  const inspect = () => inspectVideo(input, 'normal', async (evidence) => evidence.frames.length)
  assert.equal(await inspect(), 3)
  input.assets.issueReadGrant = async (caller, id, purpose) => {
    if (id === 'sample') throw { status: 403, retryable: false }
    return issue(caller, id, purpose)
  }
  await assert.rejects(inspect(), { code: 'MEDIA_INVALID' })
  input.assets.issueReadGrant = issue
  assert.equal(await inspect(), 3)
  assert.equal(jobs.length, 1)
})

function inspectionWithLostReceipt(t: TestContext) {
  const { input, jobs } = inspection(t)
  const submit = input.media.submitJobFrameSample
  input.media.submitJobFrameSample = async (job) => {
    await submit(job)
    return { kind: 'ambiguous', reason: 'timeout' }
  }
  return { input, jobs }
}

test('IC-013 采样受理回执丢失时按原键查回任务，避免重复提交', async (t) => {
  const { input, jobs } = inspectionWithLostReceipt(t)
  input.media.lookupJobFrameSample = async (lookup) => {
    assert.equal(lookup.idempotencyKey, jobs[0]?.idempotencyKey)
    return {
      kind: 'found',
      execution: {
        executionId: 'exec',
        usageId: 'usage',
        assetVersionId: 'source',
        status: 'running',
        progress: 30,
      },
    }
  }
  const count = await inspectVideo(input, 'normal', async (evidence) => evidence.frames.length)
  assert.equal(count, 3)
  assert.equal(jobs.length, 1)
})

test('IC-013 采样回执丢失且查单未知时，本次分析停止且不自动补交', async (t) => {
  const { input, jobs } = inspectionWithLostReceipt(t)
  const lookups: string[] = []
  input.media.lookupJobFrameSample = async (lookup) => {
    lookups.push(lookup.idempotencyKey)
    return { kind: 'unknown', mayAutoResubmit: false }
  }
  await assert.rejects(
    inspectVideo(input, 'normal', async () => assert.fail('未确认受理就进入视觉分析')),
    { code: 'MEDIA_TIMEOUT' },
  )
  assert.equal(jobs.length, 1)
  assert.deepEqual(lookups, [jobs[0]?.idempotencyKey])
})

test('IC-013 原采样查单未知时只等待，刷新和清空缓存后仍找回原执行及写授权', async (t) => {
  const { input, jobs } = inspectionWithLostReceipt(t)
  input.reuse = { run: 'retry', projectId: 'project', samples: new Map() }
  const create = input.assets.createWriteGrant
  const complete = input.assets.completeWrite
  const writes: string[] = []
  let issued = 0
  input.assets.createWriteGrant = async (...args) => ({
    ...(await create(...args)),
    writeId: 'write-' + ++issued,
  })
  input.assets.completeWrite = async (caller, id, body) => {
    writes.push(id)
    return complete(caller, id, body)
  }
  let found = false
  input.media.lookupJobFrameSample = async (lookup) => {
    if (!jobs.length) return { kind: 'authoritative-not-accepted', status: 204, mayAutoResubmit: true }
    assert.equal(lookup.idempotencyKey, jobs[0]!.idempotencyKey)
    if (!found) return { kind: 'unknown', mayAutoResubmit: false }
    return {
      kind: 'found',
      execution: {
        executionId: 'exec',
        assetVersionId: 'source',
        usageId: 'usage',
        status: 'running',
        progress: 25,
      },
    }
  }
  const get = input.media.getExecutionV31
  input.media.getExecutionV31 = async (...args) => {
    const result = await get(...args)
    if (result.kind !== 'found' || !result.execution.output) return result
    return {
      ...result,
      execution: { ...result.execution, output: { ...result.execution.output, objectVersion: 'write-1' } },
    }
  }
  const inspect = () => inspectVideo(input, 'normal', async (evidence) => evidence.frames.length)
  await assert.rejects(inspect(), { code: 'MEDIA_TIMEOUT' })
  await assert.rejects(inspect(), { code: 'MEDIA_TIMEOUT' })
  assert.equal(jobs.length, 1)
  assert.equal(issued, 1)
  found = true
  input.reuse.samples.clear()
  input.context = { ...input.context, traceId: 'refreshed' }
  assert.equal(await inspect(), 3)
  assert.deepEqual(writes, ['write-1'])
  assert.equal(jobs.length, 1)
  assert.equal(issued, 1)
})

test('IC-013 已受理后执行暂不可查，保留运行等待原单', async (t) => {
  const { input } = inspection(t)
  input.reuse = { run: 'accepted', projectId: 'project', samples: new Map() }
  input.media.getExecutionV31 = async () => ({ kind: 'not_found' })
  await assert.rejects(
    inspectVideo(input, 'normal', async () => assert.fail()),
    { code: 'MEDIA_TIMEOUT' },
  )
})

test('IC-013 仅权威未受理可补交，换写授权沿用同一个键', async (t) => {
  const { input, jobs } = inspectionWithLostReceipt(t)
  input.reuse = { run: 'retry', projectId: 'project', samples: new Map() }
  const create = input.assets.createWriteGrant
  let issued = 0
  input.assets.createWriteGrant = async (...args) => ({
    ...(await create(...args)),
    writeId: 'write-' + ++issued,
  })
  let allowed = true
  input.media.lookupJobFrameSample = async () =>
    allowed
      ? { kind: 'authoritative-not-accepted', status: 204, mayAutoResubmit: true }
      : { kind: 'not-found', status: 404, mayAutoResubmit: false }
  const inspect = () => inspectVideo(input, 'normal', async () => assert.fail())
  await assert.rejects(inspect(), { code: 'MEDIA_TIMEOUT' })
  allowed = false
  await assert.rejects(inspect(), { code: 'MEDIA_TIMEOUT' })
  assert.equal(jobs.length, 1)
  allowed = true
  await assert.rejects(inspect(), { code: 'MEDIA_TIMEOUT' })
  assert.equal(jobs.length, 2)
  assert.equal(jobs[0]!.idempotencyKey, jobs[1]!.idempotencyKey)
})

for (const fault of [
  'header',
  'schema',
  'offset',
  'length',
  'digest',
  'jpeg',
  'trailing',
  'size',
  'sha',
  'source',
  'clock',
]) {
  test('IC-013 拒绝异常帧包 ' + fault, async (t) => {
    const { input } = inspection(t, fault)
    await assert.rejects(
      inspectVideo(input, 'normal', async () => assert.fail('异常帧包进入视觉分析')),
      { code: 'MEDIA_INVALID' },
    )
  })
}
