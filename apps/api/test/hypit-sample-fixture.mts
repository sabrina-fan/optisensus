import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { TestContext } from 'node:test'
import type { FrameSampleJobRequestV31, ProbeResultV3 } from '../src/mp-003-contract.ts'
import type { Inspection } from '../src/hypit-remake/inspect.ts'

function digest(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex')
}

function sampleImages(times: number[], fault: string) {
  const images = times.map((time) => Buffer.from([255, 216, Math.floor(time / 1000), 255, 217]))
  if (fault === 'jpeg') images[0]![4] = 0
  return images
}

export function bundle(times: number[], fault = '', firstPts = 0) {
  const images = sampleImages(times, fault)
  const frames = frameRecords(times, images, fault)
  const manifest = Buffer.from(
    JSON.stringify({
      version: fault === 'schema' ? 2 : 1,
      firstPts,
      timeBaseNumerator: 1,
      timeBaseDenominator: fault === 'clock' ? 90000 : 1000,
      frames,
      cuts:
        times[0] === 0
          ? [
              { at: 1, score: 0.3 },
              { at: 2, score: 0.4 },
            ]
          : [],
    }),
  )
  const header = Buffer.alloc(4)
  header.writeUInt32BE(fault === 'header' ? 0xffffffff : manifest.length)
  return Buffer.concat([header, manifest, ...images, Buffer.alloc(fault === 'trailing' ? 1 : 0)])
}

const probe: ProbeResultV3 = {
  assetVersionId: 'source',
  sourceObjectVersion: 'source',
  width: 480,
  height: 270,
  codedWidth: 480,
  codedHeight: 270,
  rotation: 0,
  firstPts: 0,
  durationPts: 3000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 1000,
  frameRateNumerator: 25,
  frameRateDenominator: 1,
  endConfirmed: true,
  hasAudio: true,
  videoCodec: 'h264',
  audioCodec: 'aac',
  formatName: 'mp4',
}

const url = 'https://storage.invalid/'

function sampleAssets(current: () => Buffer, fault: string): Inspection['assets'] {
  const expiresAt = new Date(Date.now() + 300_000).toISOString()
  return {
    issueReadGrant: async (_, versionId, purpose) => ({
      grantId: 'grant',
      versionId,
      method: 'GET',
      purpose,
      expiresAt,
      url: url + versionId,
    }),
    createWriteGrant: async (_, options) => ({
      ...options,
      method: 'PUT',
      url: url + 'put',
      writeId: 'write',
      grantId: 'grant',
      expiresAt,
    }),
    completeWrite: async (_, _writeId, details) => ({
      deduplicated: false,
      version: {
        versionId: 'sample',
        status: 'ready',
        byteSize: current().length + Number(fault === 'size'),
        sha256: details.sha256,
        contentType: 'application/octet-stream',
        fileName: 'sample.bin',
        retentionClass: 'temp',
        createdAt: expiresAt,
        graceUntil: expiresAt,
        retentionUntil: expiresAt,
      },
    }),
  }
}

export function inspection(t: TestContext, fault = '', firstPts = 0) {
  const jobs: FrameSampleJobRequestV31[] = []
  let bytes: Buffer = Buffer.alloc(0)
  t.mock.method(globalThis, 'fetch', async (target: string) => {
    assert.equal(target, url + 'sample')
    return new Response(new Uint8Array(bytes))
  })
  const input: Inspection = {
    caller: { ownerNamespace: 'ns_test', actorId: 'actor' },
    context: {
      namespace: 'ns_test',
      actorId: 'actor',
      tenantId: 'test',
      clientId: 'ic',
      environment: 'test',
      traceId: 'trace',
    },
    source: { versionId: 'source', sha256: 'a'.repeat(64), byteSize: 123 },
    assets: sampleAssets(() => bytes, fault),
    media: {
      probeMediaV3: async (request) => {
        assert.equal(request.source.objectVersion, 'source')
        return { kind: 'found', value: { ...probe, firstPts } }
      },
      submitJobFrameSample: async (request) => {
        jobs.push(request)
        bytes = bundle(sampleTimes(request, firstPts), fault, firstPts)
        return { kind: 'accepted', executionId: 'exec' }
      },
      getExecutionV31: async () => ({
        kind: 'found',
        execution: {
          executionId: 'exec',
          usageId: 'usage',
          assetVersionId: 'source',
          status: 'succeeded',
          progress: 100,
          output: {
            format: 'frame-bundle',
            contentType: 'application/octet-stream',
            objectVersion: 'write',
            sourceObjectVersions: [fault === 'source' ? 'other' : 'source'],
            durationPts: 3000,
            timeBaseNumerator: 1,
            timeBaseDenominator: 1000,
            byteSize: bytes.length + Number(fault === 'size'),
            sha256: fault === 'sha' ? '0'.repeat(64) : digest(bytes),
          },
        },
      }),
      lookupJobFrameSample: async () => ({
        kind: 'authoritative-not-accepted',
        status: 204,
        mayAutoResubmit: true,
      }),
    },
  }
  return { input, jobs }
}

function frameRecords(times: number[], images: Buffer[], fault: string) {
  const frames = times.map((time, index) => ({
    frameNumber: Math.round(time / 40),
    timestampMs: time,
    pts: time,
    offset: index * 5,
    length: 5,
    sha256: digest(images[index]!),
  }))
  if (fault === 'offset') frames[0]!.offset++
  if (fault === 'length') frames[0]!.length--
  if (fault === 'digest') frames[0]!.sha256 = '0'.repeat(64)
  return frames
}

function sampleTimes(request: FrameSampleJobRequestV31, firstPts: number) {
  const { startMs, endMs, minIntervalMs } = request.output
  const times = []
  const step = Math.ceil(minIntervalMs / 40) * 40
  for (let time = Math.max(firstPts, startMs); time < Math.min(firstPts + 3000, endMs); time += step) {
    times.push(time)
  }
  return times
}
