import assert from 'node:assert/strict'
import type { RemakePlanHarness } from './remake-plan-http-harness.mts'

const endpoint = '/v1/speech/analyses'
type Body = {
  idempotencyKey: string
  context: { traceId: string; actorId: string }
  source: {
    readGrant: { objectVersion: string; sha256: string; byteSize: number; url: string; expiresAt: string }
  }
}

export function checkAnalysisRecovery(
  h: RemakePlanHarness,
  start: number,
  grants: number,
  accepted: boolean,
) {
  const requests = h.modelSimulator.requests.slice(start).filter((r) => r.path.startsWith(endpoint))
  const lookup = endpoint + '/lookup'
  assert.deepEqual(
    requests.map((r) => r.path),
    accepted ? [endpoint, lookup] : [endpoint, lookup, endpoint],
  )
  const [sent, read, resent] = requests
  assert.equal(read?.method, 'POST')
  assert.ok(read.claims)
  assert.ok(read.claims.scope.split(' ').includes('speech.read'))
  assert.ok(!read.claims.scope.split(' ').includes('speech.execute'))
  assert.equal(read.claims.actorId, sent?.claims?.actorId)
  const original = sent!.body as Body
  const { url, expiresAt, ...identity } = original.source.readGrant
  assert.ok(url && expiresAt)
  assert.deepEqual(read.body, {
    ...original,
    context: { ...original.context, traceId: read.traceHeader },
    source: { readGrant: identity },
  })
  const fresh = h.platform.readGrants.slice(grants)
  if (accepted) {
    assert.deepEqual(fresh, [])
    return
  }
  assert.equal(fresh.length, 1)
  assert.ok(fresh[0])
  assert.equal(fresh[0].purpose, 'transfer')
  assert.equal(fresh[0].actorId, original.context.actorId)
  assert.equal(fresh[0].versionId, identity.objectVersion)
  const retry = resent!.body as Body
  assert.notEqual(retry.source.readGrant.url, url)
  assert.ok(retry.source.readGrant.url.includes(fresh[0].grantId))
  assert.ok(Date.parse(retry.source.readGrant.expiresAt) > Date.now())
  assert.deepEqual(retry, {
    ...original,
    context: { ...original.context, traceId: resent!.traceHeader },
    source: {
      readGrant: {
        ...identity,
        url: retry.source.readGrant.url,
        expiresAt: retry.source.readGrant.expiresAt,
      },
    },
  })
}
