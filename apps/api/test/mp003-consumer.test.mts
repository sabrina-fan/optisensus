import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, before, test } from 'node:test'
import { PlatformMediaClient } from '../src/mp-003-client.ts'
import {
  MP003_CONTRACT,
  MP003_PATHS,
  MP003_SDK_LOCK,
  MP003_V1_CONTRACT,
  nextActionForLookup,
  validateFrameRequestV1,
  validateFrameRequestV2,
  validateOutputForRequest,
  type FrameRequestV2,
  type LookupRequestV2,
} from '../src/mp-003-contract.ts'
import { startMp003Simulator, simulatorToken, type Mp003Simulator } from './support/mp-003-simulator.mts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const readJson = (relative: string): unknown =>
  JSON.parse(readFileSync(resolve(root, relative), 'utf8')) as unknown
const sha256 = (relative: string): string =>
  createHash('sha256')
    .update(readFileSync(resolve(root, relative)))
    .digest('hex')

type ContractDoc = {
  info: { version: string }
  paths: Record<
    string,
    {
      post?: {
        requestBody?: { content: Record<string, { examples: Record<string, { value: FrameRequestV2 }> }> }
      }
    }
  >
  components: {
    responses: Record<
      string,
      { content: { 'application/json': { examples: Record<string, { value: Record<string, unknown> }> } } }
    >
  }
}

const v2Doc = readJson('contracts/mp-003-v2/openapi.json') as ContractDoc
const samples = v2Doc.paths['/v2/media/frame-jobs']!.post!.requestBody!.content['application/json']!.examples
type Mutable<T> = T extends readonly [unknown, ...unknown[]]
  ? { -readonly [K in keyof T]: Mutable<T[K]> }
  : T extends readonly (infer U)[]
    ? Mutable<U>[]
    : T extends object
      ? { -readonly [K in keyof T]: Mutable<T[K]> }
      : T
function mutable<T>(value: T): Mutable<T> {
  return structuredClone(value) as Mutable<T>
}

const timestamp = samples.timestamp!.value
const tailPngJm = samples.tailPngJm!.value
const headPngIc = samples.headPngIc!.value

let simulator: Mp003Simulator

before(async () => {
  simulator = await startMp003Simulator()
})

after(async () => {
  await simulator?.close()
})

function clientFor(namespace: string, requestTimeout = 400): PlatformMediaClient {
  return new PlatformMediaClient({
    baseUrl: simulator.url,
    timeoutMs: requestTimeout,
    authorization: () =>
      simulatorToken({
        clientId: 'example-app',
        environment: 'test',
        tenantId: 'tenant-1',
        ownerNamespace: namespace,
        actorId: 'user-1',
        scope: 'media.execute media.worker',
      }),
  })
}

function lookupOf(request: FrameRequestV2, idempotencyKey = request.idempotencyKey): LookupRequestV2 {
  return {
    contractVersion: MP003_CONTRACT.version,
    operation: 'media.frame',
    context: { ...request.context, traceId: `${request.context.traceId}-lookup` },
    idempotencyKey,
  }
}

async function acceptedId(client: PlatformMediaClient, request: FrameRequestV2): Promise<string> {
  const outcome = await client.submit(request)
  assert.equal(outcome.kind, 'accepted')
  return outcome.kind === 'accepted' ? outcome.executionId : ''
}

function withKey(request: FrameRequestV2, idempotencyKey: string): FrameRequestV2 {
  return { ...structuredClone(request), idempotencyKey }
}

type FoundExecution = Extract<Awaited<ReturnType<PlatformMediaClient['getExecution']>>, { kind: 'found' }>

async function completedExecution(
  client: PlatformMediaClient,
  request: FrameRequestV2,
  ownerNamespace: string,
): Promise<FoundExecution['execution']> {
  const id = await acceptedId(client, request)
  simulator.complete(id)
  const state = await client.getExecution(
    id,
    { ownerNamespace, actorId: 'user-1', traceId: `trace-${ownerNamespace}` },
    'tenant-1',
  )
  assert.equal(state.kind, 'found')
  assert.ok(state.kind === 'found')
  return state.execution
}

test('消费端锁定 MP-003 0.2.0/0.1.0 摘要、pin 与 SDK 版本并校验正反样例', () => {
  assert.equal(sha256('contracts/mp-003-v2/openapi.json'), MP003_CONTRACT.sha256)
  assert.equal(sha256('contracts/mp-003/openapi.json'), MP003_V1_CONTRACT.sha256)
  assert.equal(v2Doc.info.version, MP003_CONTRACT.version)
  assert.deepEqual(readJson('contracts/mp-003-v2/pin.json'), {
    version: MP003_CONTRACT.version,
    sha256: MP003_CONTRACT.sha256,
  })
  assert.deepEqual(readJson('contracts/mp-003/pin.json'), {
    version: MP003_V1_CONTRACT.version,
    sha256: MP003_V1_CONTRACT.sha256,
  })
  assert.deepEqual(readJson('contracts/mp-003-v2/sdk-lock.json'), {
    name: MP003_SDK_LOCK.name,
    version: MP003_SDK_LOCK.version,
    contract: MP003_CONTRACT,
    legacyContract: MP003_V1_CONTRACT,
  })
  assert.equal(MP003_SDK_LOCK.version, MP003_CONTRACT.version)
  assert.equal(simulator.version, MP003_SDK_LOCK.version)

  assert.deepEqual(validateFrameRequestV2(timestamp), [])
  assert.deepEqual(validateFrameRequestV2(tailPngJm), [])
  assert.deepEqual(validateFrameRequestV2(headPngIc), [])
  assert.equal(timestamp.output.format, 'jpeg')
  assert.equal(tailPngJm.selection.strategy, 'tail')
  assert.equal(tailPngJm.output.sizing.mode, 'source')
  assert.equal(headPngIc.output.sizing.mode, 'box')

  const incompatible = { ...timestamp, contractVersion: '0.1.0' }
  assert.ok(validateFrameRequestV2(incompatible).includes('unsupported_contract_version'))
  const badPngQuality = structuredClone(tailPngJm) as unknown as {
    output: { quality?: number; format: string }
  }
  badPngQuality.output.quality = 85
  assert.ok(validateFrameRequestV2(badPngQuality).includes('png_quality_not_allowed'))
  const badFormat = structuredClone(tailPngJm) as unknown as { output: { format: string } }
  badFormat.output.format = 'jpeg'
  assert.ok(validateFrameRequestV2(badFormat).includes('output_format_write_grant_mismatch'))
  const badSizing = structuredClone(headPngIc) as unknown as { output: { sizing: { maxWidth: number } } }
  badSizing.output.sizing.maxWidth = 8193
  assert.ok(validateFrameRequestV2(badSizing).includes('invalid_box'))
  const badSelection = {
    ...structuredClone(timestamp),
    selection: {
      strategy: 'tail',
      point: timestamp.selection.strategy === 'timestamp' ? timestamp.selection.point : undefined,
    },
  }
  assert.ok(validateFrameRequestV2(badSelection).includes('invalid_selection'))
  const legacyField = { ...structuredClone(timestamp), maxLongEdge: 1280 }
  assert.ok(validateFrameRequestV2(legacyField).includes('unknown_field'))

  const v1 = legacyRequestOf('legacy-validation-1')
  assert.deepEqual(validateFrameRequestV1(v1), [])
  assert.ok(validateFrameRequestV1({ ...v1, operation: 'media.frame' }).includes('unknown_field'))
  const withObjectVersion = structuredClone(v1) as unknown as {
    transfer: { readGrants: { objectVersion?: string }[] }
  }
  withObjectVersion.transfer.readGrants[0]!.objectVersion = 'source-v1'
  assert.ok(validateFrameRequestV1(withObjectVersion).includes('invalid_transfer'))
})

test('JPEG/PNG 参数化提交、幂等重放与同键换参冲突', async () => {
  const cy = clientFor('wb:cy')
  const request = withKey(timestamp, 'param-cy-1')
  const executionId = await acceptedId(cy, request)
  const relocated = mutable(request)
  relocated.context.traceId = 'trace-relocated'
  relocated.transfer.readGrants[0].url = 'https://synthetic.local/other-input'
  relocated.transfer.writeGrant.url = 'https://synthetic.local/other-output'
  relocated.transfer.writeGrant.expiresAt = '2026-12-24T23:59:59.000Z'
  assert.deepEqual(await cy.submit(relocated), { kind: 'accepted', executionId })
  const changed = mutable(request)
  changed.output = { format: 'jpeg', sizing: { mode: 'long-edge', maxLongEdge: 1280 }, quality: 80 }
  assert.deepEqual(await cy.submit(changed), { kind: 'conflict', code: 'IDEMPOTENCY_CONFLICT' })
  assert.equal(simulator.submissionsFor(request.idempotencyKey).length, 3)

  const jmOutcome = await clientFor('wb:jm').submit(withKey(tailPngJm, 'param-jm-1'))
  assert.equal(jmOutcome.kind, 'accepted')
  const icOutcome = await clientFor('wb:ic').submit(withKey(headPngIc, 'param-ic-1'))
  assert.equal(icOutcome.kind, 'accepted')
})

test('完成输出按请求策略校验并关联用量', async () => {
  const cy = clientFor('wb:cy')
  const cyRequest = withKey(timestamp, 'complete-cy-1')
  const cyExecution = await completedExecution(cy, cyRequest, 'wb:cy')
  assert.equal(cyExecution.status, 'succeeded')
  assert.equal(cyExecution.progress, 100)
  assert.deepEqual(validateOutputForRequest(cyExecution.output, cyRequest), [])
  assert.deepEqual(
    cyExecution.output?.actual,
    timestamp.selection.strategy === 'timestamp' ? timestamp.selection.point : undefined,
  )
  assert.equal(cyExecution.output?.contentType, 'image/jpeg')
  const usage = await cy.getUsage(
    cyExecution.usageId,
    { ownerNamespace: 'wb:cy', actorId: 'user-1', traceId: 'trace-usage' },
    'tenant-1',
  )
  assert.equal(usage.kind, 'found')
  if (usage.kind === 'found') {
    assert.equal(usage.usage.executionId, cyExecution.executionId)
    assert.equal(usage.usage.state, 'settled')
    assert.equal(usage.usage.quantity, 1)
  }
  const jmRequest = withKey(tailPngJm, 'complete-jm-1')
  const jmExecution = await completedExecution(clientFor('wb:jm'), jmRequest, 'wb:jm')
  assert.deepEqual(validateOutputForRequest(jmExecution.output, jmRequest), [])
  assert.equal(jmExecution.output?.contentType, 'image/png')
  const icRequest = withKey(headPngIc, 'complete-ic-1')
  const icExecution = await completedExecution(clientFor('wb:ic'), icRequest, 'wb:ic')
  assert.deepEqual(validateOutputForRequest(icExecution.output, icRequest), [])
  assert.equal(icExecution.output?.width, 1920)
  assert.equal(icExecution.output?.height, 1080)
})

test('输出关联校验允许负实际 PTS 并拒绝源版本不一致', () => {
  const request = timestamp
  const output = {
    contentType: 'image/jpeg',
    sha256: 'b'.repeat(64),
    byteSize: 64,
    objectVersion: 'output-v1',
    sourceObjectVersion: request.transfer.readGrants[0].objectVersion,
    width: 1280,
    height: 720,
    actual: { pts: -1, timeBaseNumerator: 1, timeBaseDenominator: 90000 },
  }
  assert.deepEqual(validateOutputForRequest(output, request, { width: 1920, height: 1080 }), [])
  assert.ok(
    validateOutputForRequest({ ...output, sourceObjectVersion: 'other-version' }, request).includes(
      'source_object_version_mismatch',
    ),
  )
})

test('探测映射、执行中续签与取消', async () => {
  const jm = clientFor('wb:jm')
  const renewRequest = withKey(tailPngJm, 'renew-key-1')
  const executionId = await acceptedId(jm, renewRequest)
  const probeTarget = timestamp
  const probe = await clientFor('wb:cy').probeMedia({
    contractVersion: MP003_CONTRACT.version,
    context: probeTarget.context,
    assetVersionId: probeTarget.assetVersionId,
    source: probeTarget.transfer.readGrants[0],
  })
  assert.equal(probe.kind, 'found')
  if (probe.kind === 'found') {
    assert.equal(probe.value.sourceObjectVersion, probeTarget.transfer.readGrants[0].objectVersion)
    assert.equal(probe.value.timeBaseDenominator, 90000)
  }
  const expiresAt = '2026-12-24T23:00:00.000Z'
  const renewed = await jm.renewExecution(
    executionId,
    {
      context: { ...renewRequest.context, traceId: 'trace-renew' },
      transfer: {
        readGrants: [{ ...renewRequest.transfer.readGrants[0], expiresAt }],
        writeGrant: { ...renewRequest.transfer.writeGrant, expiresAt },
      },
    },
    { ownerNamespace: 'wb:jm', actorId: 'user-1', traceId: 'trace-renew' },
    'tenant-1',
  )
  assert.deepEqual(renewed, { kind: 'renewed', authorizationExpiresAt: expiresAt })
  const cancelled = await jm.cancelExecution(
    executionId,
    { ownerNamespace: 'wb:jm', actorId: 'user-1', traceId: 'trace-cancel' },
    'tenant-1',
  )
  assert.deepEqual(cancelled, { kind: 'accepted' })
})

test('查单只有明确 204 可自动补交，404 与超时保留待核对，丢回执按原键找回', async () => {
  const cy = clientFor('wb:cy')
  const lost = withKey(timestamp, 'lost-receipt-1')
  simulator.dropNextReceiptAfterPersist()
  const lostSubmit = await cy.submit(lost)
  assert.equal(lostSubmit.kind, 'ambiguous')
  const lostLookup = await cy.lookupExecution(lookupOf(lost))
  assert.equal(lostLookup.kind, 'found')
  assert.equal(nextActionForLookup(lostLookup).action, 'adopt')
  assert.equal(simulator.submissionsFor(lost.idempotencyKey).length, 1)

  const notReached = withKey(timestamp, 'never-reached-1')
  simulator.dropNextBeforePersist()
  const notReachedSubmit = await cy.submit(notReached)
  assert.equal(notReachedSubmit.kind, 'ambiguous')
  const authoritative = await cy.lookupExecution(lookupOf(notReached))
  assert.equal(authoritative.kind, 'authoritative-not-accepted')
  assert.equal(authoritative.mayAutoResubmit, true)
  assert.deepEqual(nextActionForLookup(authoritative), { action: 'resubmit-original-key' })
  const resubmitted = await cy.submit(notReached)
  assert.equal(resubmitted.kind, 'accepted')
  if (resubmitted.kind === 'accepted') {
    const found = await cy.lookupExecution(lookupOf(notReached))
    assert.equal(found.kind, 'found')
    if (found.kind === 'found') assert.equal(found.execution.executionId, resubmitted.executionId)
  }
  assert.equal(simulator.submissionsFor(notReached.idempotencyKey).length, 2)

  const notFoundTask = withKey(timestamp, 'lookup-404-1')
  assert.equal((await cy.submit(notFoundTask)).kind, 'accepted')
  simulator.failNextLookup('404')
  const notFound = await cy.lookupExecution(lookupOf(notFoundTask))
  assert.equal(notFound.kind, 'not-found')
  assert.equal(notFound.mayAutoResubmit, false)
  assert.deepEqual(nextActionForLookup(notFound), { action: 'manual-review', reason: 'lookup-404' })
  assert.equal(simulator.submissionsFor(notFoundTask.idempotencyKey).length, 1)
  const recoveredLater = await cy.lookupExecution(lookupOf(notFoundTask))
  assert.equal(recoveredLater.kind, 'found')

  for (const fault of ['timeout', '503'] as const) {
    const key = `lookup-${fault}-1`
    const uncertain = withKey(timestamp, key)
    assert.equal((await cy.submit(uncertain)).kind, 'accepted')
    simulator.failNextLookup(fault)
    const unknown = await cy.lookupExecution(lookupOf(uncertain))
    assert.equal(unknown.kind, 'unknown')
    assert.equal(unknown.mayAutoResubmit, false)
    assert.deepEqual(nextActionForLookup(unknown), {
      action: 'manual-review',
      reason: 'timeout-or-unavailable',
    })
    assert.equal(simulator.submissionsFor(key).length, 1)
  }
})

test('模拟限流拒绝可按原键恢复，不兼容请求被拒绝', async () => {
  const cy = clientFor('wb:cy')
  const limited = withKey(timestamp, 'rate-limit-1')
  simulator.rateLimitNextSubmits(1)
  const rejected = await cy.submit(limited)
  assert.deepEqual(rejected, { kind: 'rate_limited', code: 'RATE_LIMITED', retryable: true })
  assert.equal(simulator.submissionsFor(limited.idempotencyKey).length, 1)
  const accepted = await cy.submit(limited)
  assert.equal(accepted.kind, 'accepted')
  assert.equal(simulator.submissionsFor(limited.idempotencyKey).length, 2)

  const incompatible = {
    ...structuredClone(timestamp),
    idempotencyKey: 'incompatible-1',
    contractVersion: '0.3.0',
  }
  const result = await cy.submit(incompatible as unknown as FrameRequestV2)
  assert.equal(result.kind, 'rejected')
  if (result.kind === 'rejected') {
    assert.equal(result.status, 400)
    assert.equal(result.code, 'UNSUPPORTED_CONTRACT_VERSION')
  }
  const v1OnV2Path = {
    ...structuredClone(timestamp),
    idempotencyKey: 'old-on-new-1',
    contractVersion: '0.1.0',
  }
  const oldRejected = await cy.submit(v1OnV2Path as unknown as FrameRequestV2)
  assert.equal(oldRejected.kind, 'rejected')
  if (oldRejected.kind === 'rejected') assert.equal(oldRejected.code, 'UNSUPPORTED_CONTRACT_VERSION')
  assert.equal(MP003_PATHS.submitV1, '/v1/media/frame-jobs')
})

function legacyRequestOf(idempotencyKey: string) {
  return {
    contractVersion: '0.1.0' as const,
    context: { ...timestamp.context, traceId: 'trace-v1' },
    idempotencyKey,
    assetVersionId: 'demo-legacy-001',
    transfer: {
      readGrants: [
        {
          role: 'source',
          url: timestamp.transfer.readGrants[0].url,
          expiresAt: timestamp.transfer.readGrants[0].expiresAt,
          sha256: timestamp.transfer.readGrants[0].sha256,
          byteSize: timestamp.transfer.readGrants[0].byteSize,
        },
      ],
      writeGrant: timestamp.transfer.writeGrant,
    },
    mode: 'timestamp' as const,
    timeMs: 1500,
  }
}
