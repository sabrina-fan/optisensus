import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { TestContext } from 'node:test'
import { signServiceToken } from '../../../../tools/dev/integration/jwt.mts'
import { identityConfig, privatePem, publicKey } from './identity-http-fixtures.mts'
import { startAssetsPlatformStub } from './assets-platform-stub.mts'
import { startMp003Simulator } from './mp-003-simulator.mts'
import { syntheticVideo } from './jm-008-reference-http-media.mts'
import { wavBytes } from './jm-013-segment-review-media.mts'
import { audioM4a, clientFor, callerOf } from './mp003-v3-fixtures.mts'

const { context } = audioM4a
const caller = callerOf(context.namespace)
const source = syntheticVideo({ width: 480, height: 270, seconds: 2, color: 'blue', audioHz: 440 })
const wav = wavBytes(440, 2)
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const probe = {
  durationPts: 180000,
  firstPts: 7200,
  timeBaseNumerator: 1,
  timeBaseDenominator: 90000,
  width: 480,
  height: 270,
  hasAudio: true,
  videoCodec: 'h264',
}

async function setup(t: TestContext) {
  const config = {
    ...identityConfig,
    clientId: context.clientId,
    tenantId: context.tenantId,
    ownerNamespace: context.namespace,
    environment: 'test',
  }
  const assets = await startAssetsPlatformStub({ ...config, publicKey })
  t.after(() => assets.close())
  const sim = await startMp003Simulator({ allowLoopbackHttpGrants: true })
  t.after(() => sim.close())
  const client = clientFor(sim, context.namespace, 3000)
  const assetVersionId = assets.seedUnregisteredVersion({
    ownerNamespace: context.namespace,
    bytes: source,
    contentType: 'video/mp4',
    fileName: 'source.mp4',
  })
  sim.setProbe(assetVersionId, probe)
  async function post(path: string, body: unknown, auth: { ownerNamespace?: string; scope?: string } = {}) {
    const { token } = signServiceToken({
      ...config,
      actorId: context.actorId,
      scope: 'storage.read storage.write',
      ...auth,
      privateKeyPem: privatePem,
    })
    return fetch(assets.url + '/v1/storage/' + path, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
      redirect: 'error',
    })
  }
  return { assets, client, sim, assetVersionId, post, ...storage(assets, assetVersionId, post) }
}

function storage(
  assets: Awaited<ReturnType<typeof startAssetsPlatformStub>>,
  assetVersionId: string,
  post: (path: string, body: unknown) => Promise<Response>,
) {
  async function read(id: string) {
    const res = await post('assets/' + id + '/read-grants', { purpose: 'transfer' })
    assert.equal(res.status, 201)
    return ((await res.json()) as { grant: { url: string; expiresAt: string } }).grant
  }
  async function grants(contentType: 'video/mp4' | 'audio/wav') {
    const res = await post('write-grants', { contentType, maxBytes: 1000000, retentionClass: 'result' })
    assert.equal(res.status, 201)
    const {
      grant: { url, expiresAt, writeId, grantId },
    } = (await res.json()) as { grant: { url: string; expiresAt: string; writeId: string; grantId: string } }
    const input = await read(assetVersionId)
    const transfer = {
      readGrants: [
        {
          role: 'source' as const,
          url: input.url,
          expiresAt: input.expiresAt,
          objectVersion: assetVersionId,
          byteSize: source.length,
          sha256: digest(source),
        },
      ],
      writeGrant: { url, expiresAt, maxBytes: 1000000, contentType },
    }
    return { transfer, writeId, grantId }
  }
  async function verify(writeId: string, bytes: Buffer) {
    const res = await post('write-grants/' + writeId + '/complete', { sha256: digest(bytes) })
    assert.equal(res.status, 201)
    const { version } = (await res.json()) as { version: { versionId: string } }
    assert.notEqual(version.versionId, assetVersionId)
    const grant = await read(version.versionId)
    const stored = await fetch(grant.url, { signal: AbortSignal.timeout(3000), redirect: 'error' })
    assert.deepEqual(Buffer.from(await stored.arrayBuffer()), bytes)
    assert.equal(assets.version(assetVersionId)?.sha256, digest(source))
  }
  return { grants, verify, read }
}

const video = syntheticVideo({ width: 480, height: 270, seconds: 0.5, color: 'blue', audioHz: 440 })

async function trimSetup(t: TestContext, format: 'mp4' | 'wav' = 'mp4', hold = false) {
  const env = await setup(t)
  const { assetVersionId, sim } = env
  t.after(env.assets.enableDeriveGrants(assetVersionId))
  const { transfer, writeId, grantId } = await env.grants(format === 'mp4' ? 'video/mp4' : 'audio/wav')
  assert.equal(new URL(transfer.writeGrant.url).protocol, 'https:')
  assert.equal(new URL(transfer.readGrants[0]!.url).protocol, 'https:')
  const output = { format, startMs: 1500, endMs: 2000 }
  const bytes = format === 'mp4' ? video : wavBytes(440, 0.5)
  sim.setDeriveFixture(assetVersionId, { output, bytes, hold })
  const job = {
    contractVersion: '0.3.2',
    context,
    assetVersionId,
    idempotencyKey: 'cut-1',
    operation: 'media.trim',
    output,
    transfer,
  } as const
  return { ...env, job, bytes, writeId, grantId }
}

export { context, caller, source, wav, digest, probe, setup, video, trimSetup }
