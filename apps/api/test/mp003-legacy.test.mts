import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, before, test } from 'node:test'
import { PlatformMediaClient } from '../src/mp-003-client.ts'
import type { LegacyFrameRequestV1 } from '../src/mp-003-client.ts'
import { MP003_CONTRACT, type FrameRequestV2 } from '../src/mp-003-contract.ts'
import { startMp003Simulator, simulatorToken, type Mp003Simulator } from './support/mp-003-simulator.mts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
type SampleDoc = {
  paths: Record<
    string,
    {
      post: {
        requestBody: { content: Record<string, { examples: Record<string, { value: FrameRequestV2 }> }> }
      }
    }
  >
}
const doc = JSON.parse(readFileSync(resolve(root, 'contracts/mp-003-v2/openapi.json'), 'utf8')) as SampleDoc
const timestamp =
  doc.paths['/v2/media/frame-jobs']!.post.requestBody.content['application/json']!.examples.timestamp!.value

let simulator: Mp003Simulator

before(async () => {
  simulator = await startMp003Simulator()
})

after(async () => {
  await simulator?.close()
})

function clientFor(namespace: string): PlatformMediaClient {
  return new PlatformMediaClient({
    baseUrl: simulator.url,
    timeoutMs: 400,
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

function legacyRequestOf(idempotencyKey: string): LegacyFrameRequestV1 {
  return {
    contractVersion: '0.1.0',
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
    mode: 'timestamp',
    timeMs: 1500,
  }
}

async function acceptedId(client: PlatformMediaClient, request: FrameRequestV2): Promise<string> {
  const outcome = await client.submit(request)
  assert.equal(outcome.kind, 'accepted')
  return outcome.kind === 'accepted' ? outcome.executionId : ''
}

test('0.1.0 真正形状继续受理，新旧查单投影兼容，旧路径拒绝新版字段', async () => {
  const cy = clientFor('wb:cy')
  const legacyRequest = legacyRequestOf('legacy-v1-1')
  const legacySubmit = await cy.submitFrameV1(legacyRequest)
  assert.equal(legacySubmit.kind, 'accepted')
  if (legacySubmit.kind !== 'accepted') return
  const legacyLookup = await cy.lookupV1({
    contractVersion: '0.1.0',
    context: legacyRequest.context,
    idempotencyKey: legacyRequest.idempotencyKey,
  })
  assert.equal(legacyLookup.kind, 'found')
  if (legacyLookup.kind === 'found') {
    assert.equal(legacyLookup.execution.executionId, legacySubmit.executionId)
    assert.equal('usageId' in legacyLookup.execution, false)
    assert.equal('assetVersionId' in legacyLookup.execution, false)
  }
  const v2Lookup = await cy.lookupExecution({
    contractVersion: MP003_CONTRACT.version,
    operation: 'media.frame',
    context: { ...legacyRequest.context, traceId: 'trace-v2-lookup' },
    idempotencyKey: legacyRequest.idempotencyKey,
  })
  assert.equal(v2Lookup.kind, 'found')
  if (v2Lookup.kind === 'found') {
    assert.ok(v2Lookup.execution.usageId.length > 0)
    assert.equal(v2Lookup.execution.assetVersionId, 'demo-legacy-001')
  }
  const malformed = { ...legacyRequest, idempotencyKey: 'legacy-invalid-1', operation: 'media.frame' }
  const rejected = await cy.submitFrameV1(malformed as unknown as LegacyFrameRequestV1)
  assert.equal(rejected.kind, 'rejected')
  if (rejected.kind === 'rejected') assert.equal(rejected.code, 'INVALID_REQUEST')

  simulator.complete(legacySubmit.executionId)
  const v1Completed = await cy.getExecutionV1(
    legacySubmit.executionId,
    { ownerNamespace: 'wb:cy', actorId: 'user-1', traceId: 'trace-v1-get' },
    'tenant-1',
  )
  assert.equal('kind' in v1Completed, false)
  if (!('kind' in v1Completed)) {
    assert.deepEqual(Object.keys(v1Completed.output ?? {}).sort(), ['byteSize', 'contentType', 'sha256'])
    assert.equal('actual' in v1Completed, false)
  }
  const v2Completed = await cy.getExecution(
    legacySubmit.executionId,
    { ownerNamespace: 'wb:cy', actorId: 'user-1', traceId: 'trace-v2-get' },
    'tenant-1',
  )
  assert.equal(v2Completed.kind, 'found')
  if (v2Completed.kind === 'found') {
    assert.deepEqual(v2Completed.execution.output?.actual, {
      pts: 1500,
      timeBaseNumerator: 1,
      timeBaseDenominator: 1000,
    })
  }
})

test('0.2.0 执行可回退到 0.1.0 查单与按号查询', async () => {
  const cy = clientFor('wb:cy')
  const current = { ...structuredClone(timestamp), idempotencyKey: 'v2-readable-by-v1-1' }
  const currentId = await acceptedId(cy, current)
  simulator.complete(currentId)
  const fallbackGet = await cy.getExecutionV1(
    currentId,
    { ownerNamespace: 'wb:cy', actorId: 'user-1', traceId: 'trace-fallback' },
    'tenant-1',
  )
  assert.equal('kind' in fallbackGet, false)
  if (!('kind' in fallbackGet)) assert.equal(fallbackGet.status, 'succeeded')
  const fallbackLookup = await cy.lookupV1({
    contractVersion: '0.1.0',
    context: { ...current.context, traceId: 'trace-fallback-lookup' },
    idempotencyKey: current.idempotencyKey,
  })
  assert.equal(fallbackLookup.kind, 'found')
  if (fallbackLookup.kind === 'found') assert.equal(fallbackLookup.execution.executionId, currentId)
  const missing = await cy.lookupV1({
    contractVersion: '0.1.0',
    context: current.context,
    idempotencyKey: 'legacy-missing-1',
  })
  assert.equal(missing.kind, 'not_found')
})
