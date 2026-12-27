import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  MP003_V3_1_CONTRACT,
  MP003_V3_1_PATHS,
  MP003_V3_1_SDK_LOCK,
  parseExecutionV31,
  parseFrameBundleManifestV31,
  parseFrameBundleV31,
  requestSemanticDigest,
  requestSemanticDigestV3,
  requestSemanticDigestV31,
  validateFrameSampleProbeRequestV31,
  validateFrameSampleRenewRequestV31,
  validateFrameSampleJobRequestV31,
  validateJobRequestV3,
  validateMediaOutputForRequest,
  validateProbeRequestV3,
  validateRenewRequestV3,
  type FrameBundleMediaOutputV31,
  type FrameBundleManifestV31,
  type FrameSampleJobRequestV31,
  type JobRequestV3,
} from '../src/mp-003-contract.ts'

const root = fileURLToPath(new URL('../../..', import.meta.url))

function readJson<T>(relative: string): T {
  return JSON.parse(readFileSync(resolve(root, relative), 'utf8')) as T
}

function sha256File(relative: string): string {
  return createHash('sha256')
    .update(readFileSync(resolve(root, relative)))
    .digest('hex')
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((key) => [key, canonicalize((value as Record<string, unknown>)[key])]),
    )
  }
  return value
}

function stableSha256(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(value)))
    .digest('hex')
}

type V31Doc = {
  info: { version: string }
  paths: Record<
    string,
    {
      post?: {
        requestBody?: {
          content: Record<string, { examples: Record<string, { value: unknown }> }>
        }
      }
    }
  >
}

const doc = readJson<V31Doc>('contracts/mp-003-v3.1/openapi.json')
const jobExamples = doc.paths['/v3/media/jobs']!.post!.requestBody!.content['application/json']!.examples
const frameSample = jobExamples.frameSample!.value as FrameSampleJobRequestV31
const transcodeV31 = jobExamples.transcode!.value as JobRequestV3
const probeExample =
  doc.paths['/v3/media/probe']!.post!.requestBody!.content['application/json']!.examples.probe!.value
const renewExample =
  doc.paths['/v3/executions/{id}/renew']!.post!.requestBody!.content['application/json']!.examples.renew!
    .value
const concatV31 = jobExamples.concatCopy!.value as JobRequestV3

type MutableDeep<T> = T extends object ? { -readonly [Key in keyof T]: MutableDeep<T[Key]> } : T

function mutable<T>(value: T): MutableDeep<T> {
  return structuredClone(value) as MutableDeep<T>
}

test('0.3.1 契约摘要、pin、SDK 锁定与公共路径一致', () => {
  assert.equal(MP003_V3_1_CONTRACT.version, '0.3.1')
  assert.equal(MP003_V3_1_CONTRACT.sha256, '8e9198dfe6dda8b19da9a17d2e52dd2946c05972907e5f2e7928482408017be9')
  assert.equal(sha256File('contracts/mp-003-v3.1/openapi.json'), MP003_V3_1_CONTRACT.sha256)
  assert.equal(doc.info.version, MP003_V3_1_CONTRACT.version)
  assert.deepEqual(readJson('contracts/mp-003-v3.1/pin.json'), {
    version: MP003_V3_1_CONTRACT.version,
    sha256: MP003_V3_1_CONTRACT.sha256,
  })
  assert.deepEqual(readJson('contracts/mp-003-v3.1/sdk-lock.json'), {
    name: MP003_V3_1_SDK_LOCK.name,
    version: MP003_V3_1_SDK_LOCK.version,
    contract: MP003_V3_1_CONTRACT,
    compatibleContracts: [
      {
        version: '0.3.0',
        sha256: '63b00cb58051b0380c4f8ec7b8ddc0b1077ded0b954e419507e2657eaf86e6b6',
      },
      {
        version: '0.2.0',
        sha256: '54a40a5cab271e0907b64db56f163aaafdd8aaa84fcad6d63450aaa039bffc7c',
      },
      {
        version: '0.1.0',
        sha256: '1d9466932d9f5bd00bc6104e1d1150226799fdeaf2e0f1af96f4c3441598a512',
      },
    ],
  })
  assert.equal(MP003_V3_1_SDK_LOCK.version, '0.3.1')
  assert.equal(MP003_V3_1_PATHS.submit, '/v3/media/jobs')
  assert.equal(MP003_V3_1_PATHS.lookup, '/v3/executions/lookup')
})

test('frame-sample 请求与旧媒体操作的 0.3.1 请求都按契约校验', () => {
  assert.deepEqual(validateJobRequestV3(frameSample), [])
  assert.deepEqual(validateFrameSampleJobRequestV31(frameSample), [])
  assert.deepEqual(validateJobRequestV3(transcodeV31), [])

  const wrongVersion = mutable(frameSample)
  wrongVersion.contractVersion = '0.3.0' as '0.3.1'
  assert.ok(validateJobRequestV3(wrongVersion).includes('unsupported_contract_version'))

  const twoSources = {
    ...frameSample,
    transfer: {
      ...frameSample.transfer,
      readGrants: [frameSample.transfer.readGrants[0]!, frameSample.transfer.readGrants[0]!],
    },
  }
  assert.ok(validateJobRequestV3(twoSources).includes('invalid_read_grants'))

  const wrongWrite = mutable(frameSample)
  wrongWrite.transfer.writeGrant.contentType = 'video/mp4' as 'application/octet-stream'
  assert.ok(validateJobRequestV3(wrongWrite).includes('output_format_write_grant_mismatch'))

  const wrongRange = mutable(frameSample)
  wrongRange.output.endMs = wrongRange.output.startMs
  assert.ok(validateJobRequestV3(wrongRange).includes('invalid_frame_sample'))

  const tooManyFrames = mutable(frameSample)
  tooManyFrames.output.maxFrames = 513
  assert.ok(validateJobRequestV3(tooManyFrames).includes('invalid_frame_sample'))

  const invalidCut = mutable(frameSample)
  invalidCut.output.cutDetection!.threshold = 1.1
  assert.ok(validateJobRequestV3(invalidCut).includes('invalid_cut_detection'))

  assert.deepEqual(validateProbeRequestV3(probeExample), [])
  assert.deepEqual(validateFrameSampleProbeRequestV31(probeExample), [])
  const frameRenew = {
    contractVersion: '0.3.1',
    context: frameSample.context,
    transfer: frameSample.transfer,
  } as const
  assert.deepEqual(validateRenewRequestV3(frameRenew), [])
  assert.deepEqual(validateFrameSampleRenewRequestV31(frameRenew), [])
  assert.deepEqual(validateRenewRequestV3(renewExample), [])
  const multiSourceBinaryRenew = {
    ...frameRenew,
    transfer: {
      ...frameRenew.transfer,
      readGrants: [frameRenew.transfer.readGrants[0]!, frameRenew.transfer.readGrants[0]!],
    },
  }
  assert.ok(validateRenewRequestV3(multiSourceBinaryRenew).includes('invalid_read_grants'))
  assert.ok(validateFrameSampleRenewRequestV31(multiSourceBinaryRenew).includes('invalid_read_grants'))
})

test('frame-sample 语义摘要保留相关参数并忽略短期授权差异', () => {
  const request = frameSample
  const semantic = {
    contractVersion: '0.3.1',
    operation: 'media.frame-sample',
    assetVersionId: request.assetVersionId,
    context: {
      clientId: request.context.clientId,
      environment: request.context.environment,
      tenantId: request.context.tenantId,
      namespace: request.context.namespace,
      actorId: request.context.actorId,
    },
    output: {
      format: 'frame-bundle',
      startMs: 0,
      endMs: 10000,
      windowMs: 4000,
      minIntervalMs: 500,
      maxFrames: 128,
      maxEdge: 640,
      quality: 90,
      cutDetection: { rate: 5, size: 32, threshold: 0.22 },
    },
    sources: request.transfer.readGrants.map((source) => ({
      objectVersion: source.objectVersion,
      sha256: source.sha256,
      byteSize: source.byteSize,
    })),
    write: {
      contentType: request.transfer.writeGrant.contentType,
      maxBytes: request.transfer.writeGrant.maxBytes,
    },
  }
  const expected = stableSha256(semantic)
  assert.equal(requestSemanticDigestV31(request), expected)
  assert.equal(requestSemanticDigest(request), expected)

  const relocated = mutable(request)
  relocated.context.traceId = 'trace-relocated'
  relocated.transfer.readGrants[0]!.url = 'https://cos.example.invalid/relocated-source.mp4'
  relocated.transfer.readGrants[0]!.expiresAt = '2031-01-01T00:00:00Z'
  relocated.transfer.writeGrant.url = 'https://cos.example.invalid/relocated.bin'
  relocated.transfer.writeGrant.expiresAt = '2031-01-01T00:00:00Z'
  assert.equal(requestSemanticDigestV31(relocated), expected)

  const changedOutput = mutable(request)
  changedOutput.output.maxEdge = 320
  assert.notEqual(requestSemanticDigestV31(changedOutput), expected)

  const withoutCuts = mutable(request)
  delete withoutCuts.output.cutDetection
  assert.notEqual(requestSemanticDigestV31(withoutCuts), expected)

  const swappedSources = mutable(concatV31)
  swappedSources.transfer.readGrants.reverse()
  assert.notEqual(requestSemanticDigestV3(concatV31), requestSemanticDigestV3(swappedSources))
})

test('frame-bundle 输出校验核对摘要、来源版本、大小和字段边界', () => {
  const output: FrameBundleMediaOutputV31 = {
    byteSize: 1024,
    sha256: 'a'.repeat(64),
    contentType: 'application/octet-stream',
    objectVersion: 'output-v1',
    sourceObjectVersions: ['input-v1'],
    format: 'frame-bundle',
    durationPts: 90_000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 90_000,
  }
  assert.deepEqual(validateMediaOutputForRequest(output, frameSample), [])

  const wrongType = { ...output, contentType: 'video/mp4' }
  assert.ok(validateMediaOutputForRequest(wrongType, frameSample).includes('content_type_mismatch'))

  const wrongSource = { ...output, sourceObjectVersions: ['other'] }
  assert.ok(
    validateMediaOutputForRequest(wrongSource, frameSample).includes('source_object_versions_mismatch'),
  )

  const extraDimensions = { ...output, width: 640, height: 360 }
  assert.ok(validateMediaOutputForRequest(extraDimensions, frameSample).includes('output_fields_invalid'))

  const tooLarge = { ...output, byteSize: 64 * 1024 * 1024 + 1 }
  assert.ok(validateMediaOutputForRequest(tooLarge, frameSample).includes('byte_size_invalid'))
})

test('帧包按大端清单长度、连续偏移和逐帧摘要解析', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02, 0xff, 0xd9])
  const manifest: FrameBundleManifestV31 = {
    version: 1,
    firstPts: 0,
    timeBaseNumerator: 1,
    timeBaseDenominator: 90_000,
    frames: [
      {
        frameNumber: 0,
        timestampMs: 0,
        pts: 0,
        offset: 0,
        length: jpeg.length,
        sha256: createHash('sha256').update(jpeg).digest('hex'),
      },
    ],
    cuts: [{ at: 1.2, score: 0.775 }],
  }
  assert.deepEqual(parseFrameBundleManifestV31(manifest), manifest)
  const manifestBytes = Buffer.from(JSON.stringify(manifest))
  const header = Buffer.alloc(4)
  header.writeUInt32BE(manifestBytes.length)
  const bundle = Buffer.concat([header, manifestBytes, jpeg])
  const parsed = parseFrameBundleV31(bundle)
  assert.ok(parsed)
  assert.deepEqual(parsed?.manifest, manifest)
  assert.deepEqual(parsed?.jpegs[0], jpeg)

  const wrongHash = structuredClone(bundle)
  wrongHash[4 + manifestBytes.length + jpeg.length - 1] = 0
  assert.equal(parseFrameBundleV31(wrongHash), undefined)

  const wrongLength = Buffer.from(bundle)
  wrongLength.writeUInt32BE(manifestBytes.length + 1, 0)
  assert.equal(parseFrameBundleV31(wrongLength), undefined)

  const badManifest: FrameBundleManifestV31 = { ...manifest, frames: [{ ...manifest.frames[0]!, offset: 1 }] }
  assert.deepEqual(parseFrameBundleManifestV31(badManifest), badManifest)
  const badManifestBytes = Buffer.from(JSON.stringify(badManifest))
  const badHeader = Buffer.alloc(4)
  badHeader.writeUInt32BE(badManifestBytes.length)
  assert.equal(parseFrameBundleV31(Buffer.concat([badHeader, badManifestBytes, jpeg])), undefined)
  assert.equal(parseFrameBundleV31({ byteLength: 64 * 1024 * 1024 + 1 } as Uint8Array), undefined)
})

test('0.3.1 执行解析要求终态与输出错误结构一致', () => {
  const output: FrameBundleMediaOutputV31 = {
    byteSize: 1024,
    sha256: 'a'.repeat(64),
    contentType: 'application/octet-stream',
    objectVersion: 'output-v1',
    sourceObjectVersions: ['input-v1'],
    format: 'frame-bundle',
    durationPts: 90_000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 90_000,
  }
  const succeeded = {
    executionId: 'execution-1',
    status: 'succeeded',
    progress: 100,
    usageId: 'usage-1',
    assetVersionId: 'demo-001',
    output,
  } as const
  assert.deepEqual(parseExecutionV31(succeeded), succeeded)
  assert.equal(parseExecutionV31({ ...succeeded, output: undefined }), undefined)
  assert.equal(parseExecutionV31({ ...succeeded, status: 'failed' }), undefined)
  assert.equal(parseExecutionV31({ ...succeeded, progress: 99 }), undefined)
  assert.equal(parseExecutionV31({ ...succeeded, unexpected: true }), undefined)

  const running = {
    executionId: 'execution-2',
    status: 'running',
    progress: 40,
    usageId: 'usage-2',
    assetVersionId: 'demo-001',
  } as const
  assert.deepEqual(parseExecutionV31(running), running)
  assert.equal(parseExecutionV31({ ...running, output }), undefined)

  const failed = {
    executionId: 'execution-3',
    status: 'failed',
    progress: 40,
    usageId: 'usage-3',
    assetVersionId: 'demo-001',
    error: { code: 'MEDIA_FAILED', traceId: 'trace-3', retryable: false },
  } as const
  assert.deepEqual(parseExecutionV31(failed), failed)
  assert.equal(parseExecutionV31({ ...failed, output }), undefined)
})
