import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseImageInfo } from '../../../api/src/frame-image-info.ts'
import {
  contextOf,
  issueReadGrant,
  issueWriteGrant,
  recordOf,
  sha256,
  stringOf,
  uploadBytes,
  waitExecution,
  type Json,
  type Remote,
} from './qa-frame-remote-api.mts'
import {
  SAMPLES,
  exactSecondsOf,
  framePtsOf,
  inputsPathOf,
  parseCsv,
  probeSource,
  probeViewOf,
  savedSecondsOf,
  sourceProbeShaOf,
  ticksOf,
  type Probe,
  type SampleName,
} from './qa-frame-remote-41-support.mts'
import { loadQaFrameRemoteIdentity, REMOTE_PLATFORM_BASE_URL } from './qa-frame-remote-identity.mts'
import { createQaFrameRemotePlatform } from './qa-frame-remote-platform.mts'

const root = fileURLToPath(new URL('../../../..', import.meta.url))
const evidencePath = resolve(root, '.scratch/delivery/evidence/qa-frame/remote-41-points.json')
const MAX_OUTPUT_BYTES = 1_000_000

type PointInput = {
  readonly version: Json
  readonly probe: Probe
  readonly row: Json
  readonly index: number
  readonly sample: SampleName
}

type SubmitOutcome =
  | { readonly ok: true; readonly executionId: string; readonly traceId: string }
  | { readonly ok: false; readonly status: number; readonly code: unknown }

async function uploadSource(remote: Remote, sample: SampleName): Promise<Json> {
  const bytes = readFileSync(inputsPathOf(sample))
  const digest = sha256(bytes)
  if (digest !== sourceProbeShaOf(sample)) throw new Error(`${sample} 摘要与基线样片不一致`)
  const uploaded = await uploadBytes(remote, `${sample}.mp4`, bytes, 'video/mp4')
  const putBody = recordOf(uploaded.putBody)
  return {
    sample,
    inputSha256: digest,
    byteSize: bytes.length,
    writeId: uploaded.writeId,
    putByteSize: putBody.byteSize,
    putSha256: putBody.sha256,
    versionId: uploaded.versionId,
    versionSha256: uploaded.versionSha256,
    versionByteSize: uploaded.versionByteSize,
  }
}

function baseRecordOf(input: PointInput): Json {
  const { row, index, sample, probe } = input
  return {
    index,
    observationFile: row.observationFile,
    sample,
    requestSeconds: row.request,
    requestExact: exactSecondsOf(row, String(row.observationFile)),
    probe: probeViewOf(probe),
    original: {
      requestFrame: row.requestFrame,
      readbackSeconds: row.readback,
      readbackFrame: row.readbackFrame,
      savedSeconds: row.saved,
      savedFrame: row.savedFrame,
      actualFrame: row.actualFrame,
      jpegSha256: row.originalJpegSha256,
    },
  }
}

function frameRequestOf(
  remote: Remote,
  input: PointInput,
  platformPts: number,
  readGrant: Json,
  write: { grant: Json },
): Json {
  const traceId = `qa41-${input.sample}-${input.index}-${Date.now()}`
  const probe = input.probe
  return {
    contractVersion: '0.2.0',
    operation: 'media.frame',
    context: contextOf(remote, traceId),
    idempotencyKey: `qa41-${input.sample}-${input.index}`,
    assetVersionId: input.version.versionId,
    selection: {
      strategy: 'timestamp',
      point: {
        pts: platformPts,
        timeBaseNumerator: probe.timeBaseNumerator,
        timeBaseDenominator: probe.timeBaseDenominator,
      },
    },
    transfer: {
      readGrants: [
        {
          role: 'source',
          url: readGrant.url,
          expiresAt: readGrant.expiresAt,
          sha256: input.version.inputSha256,
          byteSize: input.version.byteSize,
          objectVersion: input.version.versionId,
        },
      ],
      writeGrant: {
        url: write.grant.url,
        expiresAt: write.grant.expiresAt,
        maxBytes: write.grant.maxBytes,
        contentType: 'image/jpeg',
      },
    },
    output: { format: 'jpeg', sizing: { mode: 'long-edge', maxLongEdge: 1280 }, quality: 88 },
  }
}

async function sendFrameRequest(remote: Remote, request: Json): Promise<{ status: number; body: Json }> {
  const first = await remote.request('POST', '/v2/media/frame-jobs', { body: request })
  if (first.status !== 429 && first.status < 500) return first
  await new Promise((resolveWait) => setTimeout(resolveWait, 1200))
  const retry = await remote.request('POST', '/v2/media/frame-jobs', { body: request })
  return { status: retry.status, body: retry.body }
}

async function submitPoint(remote: Remote, input: PointInput, platformPts: number): Promise<SubmitOutcome> {
  const read = await issueReadGrant(remote, String(input.version.versionId))
  const write = await issueWriteGrant(remote, {
    contentType: 'image/jpeg',
    maxBytes: MAX_OUTPUT_BYTES,
    retentionClass: 'result',
  })
  if (write.status !== 201) throw new Error(`写授权失败: ${write.status} ${write.text}`)
  const request = frameRequestOf(remote, input, platformPts, read.grant, write)
  const submit = await sendFrameRequest(remote, request)
  if (submit.status !== 202 && submit.status !== 200) {
    return { ok: false, status: submit.status, code: submit.body.code ?? null }
  }
  return {
    ok: true,
    executionId: stringOf(recordOf(submit.body).executionId),
    traceId: stringOf(recordOf(request.context).traceId),
  }
}

function expectedOf(row: Json, sample: SampleName): Json {
  const frames = framePtsOf(sample)
  return {
    requestFramePts: frames[Number(row.requestFrame)] ?? null,
    requestFrame: row.requestFrame,
    originalActualFramePts: frames[Number(row.actualFrame)] ?? null,
    originalActualFrame: row.actualFrame,
  }
}

type OutputView = {
  readonly actualPts: number | null
  readonly actualTimeBase: string | null
  readonly width: unknown
  readonly height: unknown
  readonly byteSize: unknown
  readonly sha256: unknown
  readonly writeId: unknown
}

function timeBaseOf(actual: Json): string | null {
  const numerator = actual.timeBaseNumerator
  const denominator = actual.timeBaseDenominator
  if (typeof numerator !== 'number' && typeof numerator !== 'string') return null
  if (typeof denominator !== 'number' && typeof denominator !== 'string') return null
  return `${String(numerator)}/${String(denominator)}`
}

function outputViewOf(execution: Json): OutputView {
  const output = recordOf(execution.output)
  const actual = recordOf(output.actual)
  const actualPts = typeof actual.pts === 'number' ? actual.pts : null
  return {
    actualPts,
    actualTimeBase: timeBaseOf(actual),
    width: output.width ?? null,
    height: output.height ?? null,
    byteSize: output.byteSize ?? null,
    sha256: output.sha256 ?? null,
    writeId: output.objectVersion ?? null,
  }
}

function derivedFrameOf(sample: SampleName, actualPts: number | null): number | null {
  return actualPts === null ? null : framePtsOf(sample).indexOf(actualPts)
}

function frameRecordOf(
  input: PointInput,
  submit: SubmitOutcome,
  execution: Json,
  platformPts: number,
  requestPts: number,
): Json {
  const view = outputViewOf(execution)
  const expected = expectedOf(input.row, input.sample)
  return {
    ...baseRecordOf(input),
    representable: true,
    requestPts,
    platformSelectionPts: platformPts,
    savedSecondsNew: savedSecondsOf(requestPts, input.probe),
    executionId: submit.ok ? submit.executionId : null,
    traceId: submit.ok ? submit.traceId : null,
    status: execution.status,
    usageId: execution.usageId ?? null,
    output: {
      actualPts: view.actualPts,
      actualTimeBase: view.actualTimeBase,
      width: view.width,
      height: view.height,
      byteSize: view.byteSize,
      sha256: view.sha256,
      writeId: view.writeId,
    },
    expected,
    derivedFrameIndex: derivedFrameOf(input.sample, view.actualPts),
    frameMatch: view.actualPts === expected.requestFramePts,
    originalActualFrameMatch: view.actualPts === expected.originalActualFramePts,
  }
}

async function downloadOutput(
  remote: Remote,
  sample: SampleName,
  index: number,
  output: Json,
): Promise<Json> {
  if (typeof output.objectVersion !== 'string' || typeof output.sha256 !== 'string') {
    return { completedVersionId: null, downloaded: { skipped: true } }
  }
  const complete = await remote.request(
    'POST',
    `/v1/storage/write-grants/${encodeURIComponent(output.objectVersion)}/complete`,
    { body: { sha256: output.sha256, fileName: `qa41-${sample}-${index}.jpg` } },
  )
  const completedVersionId = recordOf(recordOf(complete.body).version).versionId ?? null
  if (completedVersionId === null) {
    return { completedVersionId, downloaded: { completeStatus: complete.status } }
  }
  return {
    completedVersionId,
    downloaded: await readDownloaded(remote, stringOf(completedVersionId), output.sha256),
  }
}

async function readDownloaded(remote: Remote, versionId: string, expectedSha: string): Promise<Json> {
  const readOut = await issueReadGrant(remote, versionId)
  if (readOut.status !== 201 || typeof readOut.grant.url !== 'string') {
    return { readGrantStatus: readOut.status }
  }
  const response = await fetch(String(readOut.grant.url), {
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  })
  const bytes = Buffer.from(await response.arrayBuffer())
  const info = parseImageInfo(bytes)
  return {
    status: response.status,
    bytes: bytes.length,
    sha256: sha256(bytes),
    sha256Ok: sha256(bytes) === expectedSha,
    format: info.ok ? info.info.format : null,
    width: info.ok ? info.info.width : null,
    height: info.ok ? info.info.height : null,
  }
}

async function runPoint(remote: Remote, input: PointInput): Promise<Json> {
  const base = baseRecordOf(input)
  const ticks = ticksOf(String(base.requestExact), input.probe)
  if (!ticks.ok) return { ...base, representable: false, reason: 'TIME_NOT_REPRESENTABLE' }
  // 回放表按源 PTS 记录，提交给中台的选择点从实际首帧算起。
  const platformPts = ticks.pts - input.probe.firstPts
  if (!Number.isSafeInteger(platformPts) || platformPts < 0) {
    return { ...base, representable: false, reason: 'TIME_NOT_REPRESENTABLE' }
  }
  const submit = await submitPoint(remote, input, platformPts)
  if (!submit.ok) {
    return {
      ...base,
      representable: true,
      requestPts: ticks.pts,
      platformSelectionPts: platformPts,
      savedSecondsNew: savedSecondsOf(ticks.pts, input.probe),
      submit: { status: submit.status, code: submit.code },
    }
  }
  const execution = await waitExecution(remote, submit.executionId)
  const record = frameRecordOf(input, submit, execution, platformPts, ticks.pts)
  if (execution.status !== 'succeeded') return { ...record, error: execution.error ?? null }
  const output = recordOf(execution.output)
  const { completedVersionId, downloaded } = await downloadOutput(remote, input.sample, input.index, output)
  return { ...record, completedVersionId, downloaded }
}

function buildReport(
  identity: Awaited<ReturnType<typeof loadQaFrameRemoteIdentity>>,
  remote: Remote,
  namespace: string,
  scopeHash: string,
): Json {
  return {
    generatedAt: new Date().toISOString(),
    remotePlatformBaseUrl: REMOTE_PLATFORM_BASE_URL,
    identity: {
      clientId: identity.clientId,
      environment: identity.environment,
      tenantId: identity.tenantId,
      keyId: identity.keyId,
    },
    namespace,
    actorId: remote.caller.actorId,
    scopeHash,
    storageBoundary: 'remote platform-api with local COS filesystem simulator directory (not real COS)',
    sources: {},
    points: [],
    summary: {},
  }
}

async function collectSources(
  remote: Remote,
  report: Json,
): Promise<Map<SampleName, { version: Json; probe: Probe }>> {
  const probes = new Map<SampleName, { version: Json; probe: Probe }>()
  for (const sample of SAMPLES) {
    const version = await uploadSource(remote, sample)
    const probe = await probeSource(remote, version, sample)
    probes.set(sample, { version, probe })
    ;(report.sources as Json)[sample] = {
      versionId: version.versionId,
      inputSha256: version.inputSha256,
      byteSize: version.byteSize,
      probe: probeViewOf(probe),
    }
    console.log(
      `source ${sample} ${String(version.versionId)} ${probe.width}x${probe.height} rot=${probe.rotation} firstPts=${probe.firstPts} tb=${probe.timeBaseNumerator}/${probe.timeBaseDenominator} fps=${probe.frameRateNumerator}/${probe.frameRateDenominator}`,
    )
  }
  return probes
}

function pointLine(index: number, row: Json, result: Json): string {
  if (!result.representable)
    return `point ${index} ${String(row.sample)} req=${String(row.request)} not-representable`
  if (result.frameMatch === undefined)
    return `point ${index} ${String(row.sample)} req=${String(row.request)} submit=${JSON.stringify(result.submit)}`
  return `point ${index} ${String(row.sample)} req=${String(row.request)} pts=${String(result.requestPts)} actual=${JSON.stringify(recordOf(result.output).actualPts)} frame=${String(result.derivedFrameIndex)} match=${JSON.stringify(result.frameMatch)}`
}

async function runAllPoints(
  remote: Remote,
  rows: Json[],
  probes: Map<SampleName, { version: Json; probe: Probe }>,
  report: Json,
): Promise<void> {
  for (const [index, row] of rows.entries()) {
    const sample = row.sample as SampleName
    const probe = probes.get(sample)!
    const result = await runPoint(remote, { version: probe.version, probe: probe.probe, row, index, sample })
    ;(report.points as Json[]).push(result)
    console.log(pointLine(index, row, result))
  }
}

function summaryOf(points: Json[]): Json {
  return {
    total: points.length,
    executed: points.filter((point) => point.executionId !== undefined).length,
    succeeded: points.filter((point) => point.status === 'succeeded').length,
    requestFrameMatched: points.filter((point) => point.frameMatch === true).length,
    requestFrameMismatched: points.filter((point) => point.frameMatch === false).length,
    originalActualFrameMatched: points.filter((point) => point.originalActualFrameMatch === true).length,
    notRepresentable: points.filter((point) => point.representable === false).length,
  }
}

async function main(): Promise<void> {
  const identity = await loadQaFrameRemoteIdentity()
  const ownerNamespace = `ns_qa_frame_41_${Date.now()}`
  const scopeHash = sha256(
    JSON.stringify([identity.clientId, identity.environment, identity.tenantId, ownerNamespace]),
  ).slice(0, 32)
  const remote = createQaFrameRemotePlatform({
    baseUrl: REMOTE_PLATFORM_BASE_URL,
    identity,
    ownerNamespace,
    actorId: 'qa-frame-41-probe',
  })
  console.log(`namespace=${ownerNamespace} scopeHash=${scopeHash}`)
  const report = buildReport(identity, remote, ownerNamespace, scopeHash)
  const probes = await collectSources(remote, report)
  await runAllPoints(remote, parseCsv(), probes, report)
  report.summary = summaryOf(report.points as Json[])
  writeFileSync(evidencePath, `${JSON.stringify(report, null, 2)}\n`)
  console.log('summary', JSON.stringify(report.summary))
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
