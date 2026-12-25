import {
  contextOf,
  issueReadGrant,
  issueWriteGrant,
  readVersionBytes,
  recordOf,
  sha256,
  stringOf,
  waitExecution,
  type Json,
  type Remote,
} from './qa-frame-remote-api.mts'
import { check } from './qa-frame-remote-joint-support.mts'

export type FrameSource = { versionId: string; digest: string; byteSize: number }

type SubmitInput = FrameSource & {
  key: string
  pts: number
  readOverride?: Json
  writeMaxBytes?: number
  contentType?: string
}

type SubmitResponse = { status: number; body: Json; text: string }
type SubmitResult = { res: SubmitResponse; writeId: string; request: Json }

function readGrantOf(g: Json, input: SubmitInput): Json {
  return {
    role: 'source',
    url: g.url,
    expiresAt: g.expiresAt,
    sha256: g.sha256 ?? input.digest,
    byteSize: g.byteSize ?? input.byteSize,
    objectVersion: input.versionId,
  }
}

async function submitFrame(remote: Remote, input: SubmitInput): Promise<SubmitResult> {
  const read = await issueReadGrant(remote, input.versionId)
  const g = input.readOverride ?? read.grant
  const write = await issueWriteGrant(remote, {
    contentType: input.contentType ?? 'image/jpeg',
    maxBytes: input.writeMaxBytes ?? 1_000_000,
    retentionClass: 'result',
  })
  const wg = write.grant
  const request: Json = {
    contractVersion: '0.2.0',
    operation: 'media.frame',
    context: contextOf(remote, `qa-joint-${input.key}`),
    idempotencyKey: input.key,
    assetVersionId: input.versionId,
    selection: {
      strategy: 'timestamp',
      point: { pts: input.pts, timeBaseNumerator: 1, timeBaseDenominator: 12_000 },
    },
    transfer: {
      readGrants: [readGrantOf(g, input)],
      writeGrant: {
        url: wg.url,
        expiresAt: wg.expiresAt,
        maxBytes: wg.maxBytes,
        contentType: wg.contentType,
      },
    },
    output: { format: 'jpeg', sizing: { mode: 'long-edge', maxLongEdge: 1280 }, quality: 88 },
  }
  const res = await remote.request('POST', '/v2/media/frame-jobs', { body: request })
  return { res, writeId: write.writeId, request }
}

function acceptedStatus(status: number): boolean {
  return status === 202 || status === 200
}

async function frameSuccessChecks(
  remote: Remote,
  source: FrameSource,
): Promise<{
  submitted: SubmitResult
  executionId: string
  execution: Json
  output: Json
}> {
  const submitted = await submitFrame(remote, { ...source, key: `qa-joint-ok-${Date.now()}`, pts: 500 })
  check('mp003.frame-submit', acceptedStatus(submitted.res.status), {
    status: submitted.res.status,
    body: submitted.res.body,
  })
  const executionId = stringOf(recordOf(submitted.res.body).executionId)
  const execution = await waitExecution(remote, executionId, { timeoutMs: 25_000, throwOnTimeout: false })
  const output = recordOf(execution.output)
  check(
    'mp003.frame-succeeded-actual-pts',
    execution.status === 'succeeded' && recordOf(output.actual).pts === 500,
    {
      status: execution.status,
      actual: recordOf(output.actual),
    },
  )
  return { submitted, executionId, execution, output }
}

async function idempotencyChecks(
  remote: Remote,
  submitted: SubmitResult,
  executionId: string,
): Promise<void> {
  const dup = await remote.request('POST', '/v2/media/frame-jobs', { body: submitted.request })
  const same = recordOf(dup.body).executionId === executionId
  check('mp003.idempotent-replay-same-execution', acceptedStatus(dup.status) && same, {
    status: dup.status,
    same,
  })
  const changed = structuredClone(submitted.request) as Json
  ;(changed.selection as Json).point = { pts: 960, timeBaseNumerator: 1, timeBaseDenominator: 12_000 }
  const conflict = await remote.request('POST', '/v2/media/frame-jobs', { body: changed })
  check(
    'mp003.idempotency-conflict-409',
    conflict.status === 409 && recordOf(conflict.body).code === 'IDEMPOTENCY_CONFLICT',
    {
      status: conflict.status,
      code: recordOf(conflict.body).code ?? null,
    },
  )
  const lookup = await remote.request('POST', '/v2/executions/lookup', {
    body: {
      contractVersion: '0.2.0',
      operation: 'media.frame',
      context: submitted.request.context,
      idempotencyKey: submitted.request.idempotencyKey,
    },
  })
  check(
    'mp004.lookup-by-idempotency-key',
    lookup.status === 200 && recordOf(lookup.body).executionId === executionId,
    {
      status: lookup.status,
      found: recordOf(lookup.body).executionId === executionId,
    },
  )
}

async function eventsAndUsageChecks(
  remote: Remote,
  executionId: string,
  execution: Json,
): Promise<{
  events: { count: number; attemptIds: number }
  usageId: string
}> {
  const events = await remote.listEvents(executionId, 0)
  const eventList = Array.isArray(recordOf(events.body).events)
    ? (recordOf(events.body).events as Json[])
    : []
  const attempts = new Set(
    eventList.map((event) => event.attemptId).filter((value) => typeof value === 'string'),
  )
  check('mp004.events-list', events.status === 200 && eventList.length > 0, {
    status: events.status,
    count: eventList.length,
    attemptIds: attempts.size,
  })
  const usageId = stringOf(execution.usageId)
  const usage =
    usageId.length === 0
      ? { status: 0, body: {} }
      : await remote.request('GET', `/v2/usage/${encodeURIComponent(usageId)}/detail`)
  check('mp004.usage-detail', usage.status === 200, { status: usage.status, body: recordOf(usage.body) })
  return { events: { count: eventList.length, attemptIds: attempts.size }, usageId }
}

async function outputCompleteChecks(remote: Remote, output: Json): Promise<string> {
  const outWriteId = stringOf(output.objectVersion)
  const outComplete =
    outWriteId.length === 0
      ? { status: 0, body: {} }
      : await remote.request('POST', `/v1/storage/write-grants/${encodeURIComponent(outWriteId)}/complete`, {
          body: { sha256: output.sha256, fileName: 'qa-joint-output.jpg' },
        })
  const outVersionId = stringOf(recordOf(recordOf(outComplete.body).version).versionId)
  check('mp002.output-complete-version', outVersionId.length > 0, {
    status: outComplete.status,
    versionId: outVersionId,
  })
  return outVersionId
}

function successfulStatus(status: number): boolean {
  return status === 200 || status === 201
}

async function outputHoldRelease(
  remote: Remote,
  outVersionId: string,
): Promise<{ hold: number; release: number }> {
  if (outVersionId.length === 0) return { hold: 0, release: 0 }
  const hold = await remote.request('POST', `/v1/storage/assets/${encodeURIComponent(outVersionId)}/holds`, {
    body: { holderId: 'ref:qa-joint-output' },
  })
  const release = await remote.request(
    'DELETE',
    `/v1/storage/assets/${encodeURIComponent(outVersionId)}/holds/ref%3Aqa-joint-output`,
  )
  return { hold: hold.status, release: release.status }
}

async function outputReadback(
  remote: Remote,
  outVersionId: string,
  output: Json,
): Promise<{ ok: boolean; status: number }> {
  const outGrant = await issueReadGrant(remote, outVersionId).catch(() => ({
    grant: {} as Json,
    status: 0,
    text: '',
  }))
  if (typeof outGrant.grant.url !== 'string') return { ok: false, status: 0 }
  const outGet = await readVersionBytes(String(outGrant.grant.url))
  return { ok: outGet.status === 200 && sha256(outGet.bytes) === output.sha256, status: outGet.status }
}

async function outputHoldAndReadbackChecks(
  remote: Remote,
  outVersionId: string,
  output: Json,
): Promise<void> {
  const holdRelease = await outputHoldRelease(remote, outVersionId)
  check(
    'sh002.output-holds-protect-reference',
    successfulStatus(holdRelease.hold) && successfulStatus(holdRelease.release),
    holdRelease,
  )
  const readback = await outputReadback(remote, outVersionId, output)
  check('mp002.output-readback-digest', readback.ok, { status: readback.status })
}

async function limitJobChecks(remote: Remote, source: FrameSource): Promise<string> {
  const job = await submitFrame(remote, {
    ...source,
    key: `qa-joint-limit-${Date.now()}`,
    pts: 500,
    writeMaxBytes: 100,
  })
  const limitId = stringOf(recordOf(job.res.body).executionId)
  const limitExec =
    limitId.length === 0
      ? {}
      : await waitExecution(remote, limitId, { timeoutMs: 25_000, throwOnTimeout: false })
  const error = recordOf(limitExec.error)
  const noOutput = limitExec.output === null || limitExec.output === undefined
  check(
    'mp003.output-over-limit-fails',
    limitExec.status === 'failed' && error.code === 'OUTPUT_EXCEEDS_MAX_BYTES' && noOutput,
    {
      status: limitExec.status,
      error: limitExec.error ?? null,
      output: limitExec.output ?? null,
    },
  )
  return limitId
}

async function sourceDigestChecks(remote: Remote, source: FrameSource): Promise<void> {
  const grant = await issueReadGrant(remote, source.versionId)
  const badDigestJob = await submitFrame(remote, {
    ...source,
    key: `qa-joint-digest-${Date.now()}`,
    pts: 500,
    readOverride: { ...grant.grant, sha256: '0'.repeat(64) },
  })
  const badDigestId = stringOf(recordOf(badDigestJob.res.body).executionId)
  const outcome =
    badDigestId.length === 0
      ? { submitStatus: badDigestJob.res.status, submitCode: recordOf(badDigestJob.res.body).code ?? null }
      : await waitExecution(remote, badDigestId, { timeoutMs: 25_000, throwOnTimeout: false })
  const ok = outcome.status === 'failed' || typeof outcome.submitStatus === 'number'
  check('mp003.source-digest-mismatch-rejected', ok, {
    outcome,
    submitStatus: badDigestJob.res.status,
    submitCode: recordOf(badDigestJob.res.body).code ?? null,
  })
}

async function corruptProbeCheck(
  remote: Remote,
  corruptVersion: Json,
): Promise<{ status: number; code: unknown }> {
  const corruptRead = await issueReadGrant(remote, String(corruptVersion.versionId))
  const corruptProbe = await remote.request('POST', '/v3/media/probe', {
    body: {
      contractVersion: '0.3.0',
      context: contextOf(remote, 'qa-joint-corrupt-probe'),
      assetVersionId: corruptVersion.versionId,
      source: {
        role: 'source',
        url: corruptRead.grant.url,
        expiresAt: corruptRead.grant.expiresAt,
        sha256: corruptVersion.digest,
        byteSize: corruptVersion.byteSize,
        objectVersion: corruptVersion.versionId,
      },
    },
  })
  check('mp003.corrupt-media-rejected', corruptProbe.status >= 400, {
    status: corruptProbe.status,
    code: recordOf(corruptProbe.body).code ?? null,
  })
  return { status: corruptProbe.status, code: recordOf(corruptProbe.body).code ?? null }
}

export async function mediaChecks(remote: Remote, source: FrameSource, corruptVersion: Json): Promise<Json> {
  const success = await frameSuccessChecks(remote, source)
  await idempotencyChecks(remote, success.submitted, success.executionId)
  const events = await eventsAndUsageChecks(remote, success.executionId, success.execution)
  const outVersionId = await outputCompleteChecks(remote, success.output)
  await outputHoldAndReadbackChecks(remote, outVersionId, success.output)
  const limitExecutionId = await limitJobChecks(remote, source)
  await sourceDigestChecks(remote, source)
  const corrupt = await corruptProbeCheck(remote, corruptVersion)
  return {
    executionId: success.executionId,
    usageId: events.usageId,
    events: events.events,
    limitExecutionId,
    corruptProbeStatus: corrupt.status,
    corruptProbeCode: corrupt.code ?? null,
  }
}

async function cancelAttempt(
  remote: Remote,
  source: FrameSource,
  attempt: number,
): Promise<{ record: Json; cancelled: boolean }> {
  const job = await submitFrame(remote, {
    ...source,
    key: `qa-joint-cancel-${Date.now()}-${attempt}`,
    pts: 500,
  })
  const execId = stringOf(recordOf(job.res.body).executionId)
  if (execId.length === 0) return { record: { submitStatus: job.res.status }, cancelled: false }
  const cancel = await remote.request('POST', `/v2/executions/${encodeURIComponent(execId)}/cancel`)
  const final = await waitExecution(remote, execId, { timeoutMs: 25_000, throwOnTimeout: false })
  return {
    cancelled: final.status === 'cancelled',
    record: {
      executionId: execId,
      cancelStatus: cancel.status,
      cancelBody: recordOf(cancel.body),
      finalStatus: final.status,
      progress: final.progress ?? null,
      outputPresent: final.output !== null && final.output !== undefined,
      canceledAt: final.cancelledAt ?? null,
    },
  }
}

async function cancelChecks(remote: Remote, source: FrameSource): Promise<Json[]> {
  const cancelAttempts: Json[] = []
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await cancelAttempt(remote, source, attempt)
    cancelAttempts.push(result.record)
    if (result.cancelled) break
  }
  return cancelAttempts
}

async function renewCheck(remote: Remote, source: FrameSource): Promise<Json> {
  const job = await submitFrame(remote, { ...source, key: `qa-joint-renew-${Date.now()}`, pts: 500 })
  const execId = stringOf(recordOf(job.res.body).executionId)
  if (execId.length === 0) return { submitStatus: job.res.status }
  const read = await issueReadGrant(remote, source.versionId)
  const write = await issueWriteGrant(remote, {
    contentType: 'image/jpeg',
    maxBytes: 1_000_000,
    retentionClass: 'result',
  })
  const wg = write.grant
  const renew = await remote.request('POST', `/v2/executions/${encodeURIComponent(execId)}/renew`, {
    body: {
      contractVersion: '0.2.0',
      context: job.request.context,
      transfer: {
        readGrants: [
          {
            role: 'source',
            url: read.grant.url,
            expiresAt: read.grant.expiresAt,
            sha256: source.digest,
            byteSize: source.byteSize,
            objectVersion: source.versionId,
          },
        ],
        writeGrant: {
          url: wg.url,
          expiresAt: wg.expiresAt,
          maxBytes: wg.maxBytes,
          contentType: wg.contentType,
        },
      },
    },
  })
  const final = await waitExecution(remote, execId, { timeoutMs: 25_000, throwOnTimeout: false })
  return {
    executionId: execId,
    renewStatus: renew.status,
    renewCode: recordOf(renew.body).code ?? null,
    finalStatus: final.status,
  }
}

export async function cancelAndRenewChecks(remote: Remote, source: FrameSource): Promise<Json> {
  return { cancelAttempts: await cancelChecks(remote, source), renewed: await renewCheck(remote, source) }
}
