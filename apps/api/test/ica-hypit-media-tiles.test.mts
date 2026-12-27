import { validateFrameRequestV2 } from '../src/mp-003-contract.ts'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import test from 'node:test'
import type { MediaOrder } from '../src/canvas-assistant/hypit-ledger.ts'
import type { RunInput } from '../src/canvas-assistant/hypit-runtime.ts'
import type { FrameRequestV2 } from '../src/mp-003-contract.ts'
import { runOutput, mediaSource, caller, context, syntheticLedger } from './support/ica-hypit-media.mts'
const order: MediaOrder = {
  ...mediaSource,
  action: 'tiles',
  fingerprint: 'fingerprint',
  maxJobs: 3,
  maxPages: 2,
}
const spec = { startSec: 0.75, frames: 2, columns: 1, rows: 1, cell: 240, labelTime: true, everyFrame: true }
const timeBase = { timeBaseNumerator: 1, timeBaseDenominator: 1000 }
const probe = {
  ...timeBase,
  firstPts: 100,
  durationPts: 2000,
  endConfirmed: true,
  assetVersionId: 'original',
  sourceObjectVersion: 'original',
  width: 320,
  height: 180,
  codedWidth: 320,
  codedHeight: 180,
  rotation: 0,
  frameRateNumerator: 25,
  frameRateDenominator: 1,
  hasAudio: false,
  videoCodec: 'h264',
  formatName: 'mp4',
}
const bytes = Buffer.from('synthetic jpeg')
const jpeg = {
  sha256: createHash('sha256').update(bytes).digest('hex'),
  byteSize: bytes.length,
  contentType: 'image/jpeg',
}
const version = { ...jpeg, status: 'ready' }
const access = { url: 'https://invalid.test/tmp', expiresAt: new Date(Date.now() + 60000).toISOString() }
function runtime(points: number[]) {
  const media = {
    probeMediaV3: async () => ({ kind: 'found', value: probe }),
    submit: async (req: FrameRequestV2) => {
      assert.deepEqual(validateFrameRequestV2(req), [])
      assert.equal(req.operation, 'media.frame')
      assert.equal(req.selection.strategy, 'timestamp')
      points.push(req.selection.point.pts)
      return { kind: 'accepted', executionId: String(points.length + 17) }
    },
    getExecution: async (executionId: string) => {
      const index = Number(executionId)
      const pts = 100 + 40 * index
      const output = {
        ...jpeg,
        objectVersion: 'write' + index,
        sourceObjectVersion: 'original',
        width: 240,
        height: 135,
        actual: { ...timeBase, pts },
        frameInterval: { firstPts: 100, endPts: pts + 40, index },
      }
      return {
        kind: 'found',
        execution: {
          executionId,
          usageId: 'u' + index,
          status: 'succeeded',
          assetVersionId: 'original',
          output,
        },
      }
    },
    getUsage: async (usageId: string) => ({
      kind: 'found',
      usage: {
        usageId,
        executionId: usageId.slice(1),
        assetVersionId: 'original',
        state: 'settled',
        quantity: 1,
      },
    }),
  }
  const assets = {
    issueReadGrant: async () => ({ ...access, method: 'GET', purpose: 'transfer', versionId: 'original' }),
    createWriteGrant: async (_: unknown, input: { retentionClass: string }) => {
      assert.equal(input.retentionClass, 'temp')
      return { ...access, ...input, method: 'PUT', writeId: 'write' + (points.length + 18) }
    },
    completeWrite: async (_: unknown, writeId: string) => ({
      version: { ...version, versionId: 'temp-' + writeId },
    }),
  }
  return { media, assets, caller, context, source: order } as unknown as RunInput['runtime']
}
function fixture() {
  const { ledger, progress } = syntheticLedger(order)
  const points: number[] = []
  const rendered: number[] = []
  const platform = {
    downloadInput: async (_: unknown, versionId: string) => {
      assert.match(versionId, /^temp-write(19|20)$/u)
      return { version: { ...version, versionId }, bytes }
    },
    uploadOutput: async (_: unknown, _b: Buffer, _name: string, _type: string, options: unknown) => {
      assert.deepEqual(options, { retentionClass: 'temp' })
      return { version: { ...version, versionId: 'page' + rendered.length } }
    },
  } as unknown as RunInput['platform']
  const input: RunInput = {
    order,
    plan: { action: 'tiles', nodeId: 'n', maxJobs: 3, maxPages: 2, spec },
    runtime: runtime(points),
    ledger,
    platform,
    authorize: async () => {},
    tiles: {
      renderTilePage: async ({ frames }) => {
        rendered.push(...frames.map((frame) => frame.frameNumber))
        return { bytes, width: 240, height: 135 }
      },
    },
  }
  return { points, rendered, input, progress }
}
test('真实选点与分片恢复，750ms 前驱只计费不展示，分页不再发单', async () => {
  const f = fixture()
  assert.equal((await runOutput(f.input)).status, 'pending')
  assert.deepEqual(f.points, [750, 760, 800])
  assert.deepEqual(f.rendered, [19])
  const result = await runOutput(f.input)
  assert.equal(result.status, 'succeeded')
  assert.equal(result.completedJobs, 3)
  assert.equal(result.pageCount, 2)
  assert.deepEqual(f.points, [750, 760, 800])
  assert.deepEqual(f.rendered, [19, 20])
  assert.deepEqual(
    f.progress().pages.map((page) => page.indexes),
    [[1], [2]],
  )
  assert.equal(f.progress().jobs[1]?.hit?.pts, 860)
})
test('没有排版能力或未确认源片末界时零发单', async () => {
  const f = fixture()
  delete f.input.tiles
  await assert.rejects(runOutput(f.input), { code: 'ASSISTANT_MEDIA_UNAVAILABLE' })
  assert.deepEqual(f.points, [])
  const g = fixture()
  Object.assign(g.input.runtime.media, {
    probeMediaV3: async () => ({ kind: 'found', value: { ...probe, endConfirmed: false } }),
  })
  assert.equal((await runOutput(g.input)).status, 'failed')
  assert.deepEqual(g.points, [])
})
