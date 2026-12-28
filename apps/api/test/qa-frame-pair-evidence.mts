import type { SummaryView } from './support/usage-http-harness.mts'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { PlatformMediaClient } from '../src/mp-003-client.ts'
import { signActorToken } from '../../../tools/dev/integration/identity-token.mts'
import { sha256Hex } from './support/assets-http-flow.mts'
import type { QaLoadEnvironment } from './support/qa-load-environment-types.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { assertTailPixels } from './support/qa-runtime-jm-media.mts'

export const frameModel = 'frame-pair'

function token(env: QaLoadEnvironment, group: SyntheticGroup, scope?: string) {
  const { manifest, runtimeSecrets } = env.context
  return signActorToken({
    actor: 'primary',
    manifest,
    runtimeSecrets,
    ownerNamespace: group.namespace,
    actorId: group.account.userId,
    ...(scope && { scope }),
  }).token
}

export async function verifyExecution(
  env: QaLoadEnvironment,
  group: SyntheticGroup,
  source: string,
  digest: string,
) {
  const rows = await env.runtimeDb.executionRows(group.namespace)
  assert.equal(rows.length, 1)
  const [row] = rows
  assert.ok(row)
  assert.equal(row.status, 'succeeded')
  assert.equal(row.operation, 'media.frame')
  assert.equal(row.sourceSha256, source)
  const sdk = new PlatformMediaClient({
    baseUrl: env.gateway.url,
    timeoutMs: 5000,
    authorization: () => token(env, group),
  })
  const caller = { ownerNamespace: group.namespace, actorId: group.account.userId, traceId: randomUUID() }
  const tenant = env.context.manifest.identity.tenantId
  const found = await sdk.getExecution(row.id, caller, tenant)
  assert.equal(found.kind, 'found')
  const { output, usageId } = found.execution
  assert.ok(output)
  assert.equal(output.sha256, digest)
  assert.deepEqual([output.width, output.height], [720, 1280])
  const start = group.workbench === 'cy' ? 40960 : 0
  assert.deepEqual(output.actual, { pts: start + 61440, timeBaseNumerator: 1, timeBaseDenominator: 16384 })
  assert.deepEqual(output.frameInterval, { index: 15, firstPts: start, endPts: start + 65536 })
  const usage = await sdk.getUsageDetail(usageId, caller, tenant)
  assert.equal(usage.kind, 'found')
  assert.equal(usage.detail.executionId, row.id)
  assert.equal(usage.detail.state, 'settled')
  assert.equal(usage.detail.quantity, 1)
  const measured = (unit: string) => usage.detail.totals.find((x) => x.unit === unit)?.measured
  assert.equal(measured('provider_fee_micros'), 0)
  assert.ok(Number(measured('compute_ms')) > 0)
  if (group.workbench !== 'jm') await verifySettlement(env, group, row.id, usageId)
  console.log(group.workbench, output.actual.pts, output.byteSize, digest, measured('compute_ms'))
  return row.id
}

async function verifySettlement(
  env: QaLoadEnvironment,
  group: SyntheticGroup,
  executionId: string,
  usageId: string,
) {
  const path =
    '/v1/workbench/workspaces/' +
    group.workspaceId +
    '/workbenches/' +
    group.workbench +
    '/usage/summary?model=' +
    frameModel
  const result = await env.ctx.client.request(path, { cookie: group.account.cookie, method: 'GET' })
  assert.equal(result.status, 200)
  const { accounts, reservations } = result.body as SummaryView
  assert.equal(accounts.length, 2)
  for (const account of accounts) assert.equal(account.reservedAmount, 0)
  assert.deepEqual(reservations.map((r) => r.unit).sort(), ['compute_ms', 'provider_fee_micros'])
  for (const r of reservations) {
    assert.equal(r.status, 'settled')
    assert.equal(r.executionId, executionId)
    assert.equal(r.usageId, usageId)
  }
}

async function grant(env: QaLoadEnvironment, group: SyntheticGroup, id: string, scope?: string) {
  return fetch(env.gateway.url + '/v1/storage/assets/' + encodeURIComponent(id) + '/read-grants', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + token(env, group, scope),
      'content-type': 'application/json',
      'x-trace-id': randomUUID(),
    },
    body: JSON.stringify({ purpose: 'preview' }),
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
  })
}

export async function verifyDenied(env: QaLoadEnvironment, group: SyntheticGroup, id: string) {
  const other = group.workbench === 'ic' ? env.groups.cy : env.groups.ic
  const denied = await grant(env, other, id)
  assert.equal(denied.status, 403)
  const limited = await grant(env, group, id, 'platform.probe media.execute')
  assert.equal(limited.status, 403)
}

export async function verifyImage(env: QaLoadEnvironment, group: SyntheticGroup, id: string, digest: string) {
  await verifyDenied(env, group, id)
  const response = await grant(env, group, id)
  assert.equal(response.status, 201)
  const { grant: read } = (await response.json()) as { grant: { url: string; purpose: string } }
  assert.equal(read.purpose, 'preview')
  assert.equal(new URL(read.url).origin, env.gateway.url)
  const image = await fetch(read.url, { redirect: 'error', signal: AbortSignal.timeout(5000) })
  assert.equal(image.status, 200)
  const bytes = Buffer.from(await image.arrayBuffer())
  assert.equal(sha256Hex(bytes), digest)
  const png =
    group.workbench === 'cy'
      ? execFileSync('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-c:v', 'png', '-f', 'image2pipe', 'pipe:1'], {
          input: bytes,
          timeout: 10000,
        })
      : bytes
  assertTailPixels(png, group.workbench === 'ic' ? 90 : 270)
}
