import { Inject, Injectable } from '@nestjs/common'
import { assetLibraryHolderId } from '../asset-records.js'
import { AssetDatabaseService } from '../asset-database.service.js'
import { issuePlatformWriteGrant, completePlatformWrite } from '../asset-preview-write-platform.js'
import { HypitRunStore } from '../asset-store-hypit-runs.js'
import { IdentityService } from '../identity.service.js'
import { resolveAuthorizedSample } from '../mp-005-sample.js'
import { PlatformAssetsClient, type PlatformVersion } from '../platform-assets.client.js'
import { resolveApiConfig } from '../platform-readiness.js'
import { loopbackPlatform } from '../hypit-execution-policy.js'
import { denied, fail, requireExecution, stale } from './policy.js'
import { matchesTransferGrant } from './transfer-grant.js'
import { staged, verifyProof } from './receipt.js'
import { HypitSources } from './snapshot.js'
import type { Run } from './types.js'

const contentType = 'video/mp4'
function caller(run: Run) {
  return { actorId: run.userId, ownerNamespace: run.ownerNamespace }
}
function verifyVersion(version: PlatformVersion, expected: { sha256: string; bytes: number }) {
  if (
    version.status !== 'ready' ||
    version.contentType !== contentType ||
    version.retentionClass !== 'result'
  )
    denied()
  if (version.sha256 !== expected.sha256 || version.byteSize !== expected.bytes) denied()
}
function validGrant(grant: { url: string; expiresAt: string; method: string }) {
  if (
    !loopbackPlatform(grant.url) ||
    (grant.method !== 'PUT' && new URL(grant.url).protocol !== 'https:') ||
    !(Date.parse(grant.expiresAt) > Date.now())
  )
    denied()
}
@Injectable()
export class HypitPublisher {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(HypitRunStore) private readonly store: HypitRunStore,
    @Inject(HypitSources) private readonly sources: HypitSources,
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
  ) {}
  private client() {
    return new PlatformAssetsClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }
  private async check(run: Run, signal: AbortSignal) {
    requireExecution()
    await this.sources.authorize(run, true)
    if (!(await this.store.heartbeat(run))) stale()
    signal.throwIfAborted()
  }
  async upload(run: Run, signal: AbortSignal) {
    const bytes = await staged(run)
    await this.check(run, signal)
    const grant = await issuePlatformWriteGrant(this.client(), caller(run), {
      contentType,
      maxBytes: bytes.length,
      retentionClass: 'result',
    })
    validGrant(grant)
    if (grant.contentType !== contentType || grant.maxBytes !== bytes.length) denied()
    const writing = await this.store.advance(run, 'publishing', { writeId: grant.writeId })
    await this.check(writing, signal)
    // PUT 的响应可能在写入后丢失。只允许核对本次 writeId，不重传或换单。
    await this.put(grant.url, bytes, signal)
    return writing
  }
  private async put(url: string, bytes: Buffer, signal: AbortSignal) {
    const response = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: new Uint8Array(bytes),
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
    }).catch(() => undefined)
    await response?.body?.cancel().catch(() => undefined)
    signal.throwIfAborted()
    if (response && !response.ok) fail('HYPIT_WRITE_FAILED', '成片写入待核对')
  }
  async publish(run: Run, signal: AbortSignal) {
    const { proof, writeId } = run
    if (!proof || !writeId) stale()
    verifyProof(run, proof)
    await this.check(run, signal)
    const platform = this.client()
    const actor = caller(run)
    const finish = () =>
      completePlatformWrite(platform, actor, writeId, {
        sha256: proof.video.sha256,
        fileName: 'hypit-' + run.id + '.mp4',
      })
    // MP-002 的 200 是同 writeId 幂等回执。丢回执只能核原单。
    const { version } = await finish().catch(async () => {
      await this.check(run, signal)
      return finish()
    })
    verifyVersion(version, proof.video)
    const stored = await platform.getVersion(actor, version.versionId)
    if (stored.versionId !== version.versionId) denied()
    verifyVersion(stored, proof.video)
    await this.check(run, signal)
    const holder = assetLibraryHolderId(run.id)
    try {
      await platform.acquireHold(actor, version.versionId, holder)
      await this.check(run, signal)
      return await this.store.complete(run, version.versionId)
    } catch (error) {
      const current = await this.store.find(run, run.id)
      if (
        current.leaseToken === run.leaseToken &&
        current.state === 'publishing' &&
        (await this.store.heartbeat(run))
      )
        await platform.releaseHold(actor, version.versionId, holder)
      throw error
    }
  }
  async transfer(run: Run) {
    const output = verifiedOutput(run)
    const { assetId, versionId, fileName } = output
    const sample = await resolveAuthorizedSample(await this.assets.store(), run, assetId, versionId)
    if (sample.digest !== output.sha256 || sample.mediaType !== contentType) denied()
    const platform = this.client()
    const version = await platform.getVersion(caller(run), versionId)
    verifyVersion(version, output)
    if (version.versionId !== versionId) denied()
    const grant = await platform.issueReadGrant(caller(run), versionId, 'transfer')
    await this.sources.authorize(run, false)
    if (!matchesTransferGrant(grant, versionId, resolveApiConfig(process.env).platform.baseUrl)) denied()
    const { grantId, method, purpose, url, expiresAt } = grant
    return { fileName, grant: { grantId, method, purpose, url, expiresAt, versionId } }
  }
}

function verifiedOutput(run: Run) {
  const { output, proof } = run
  if (run.state !== 'succeeded' || !output) fail('HYPIT_NOT_READY', '成片尚不可下载')
  if (output.assetId !== run.id || output.fileName !== 'hypit-' + run.id + '.mp4') denied()
  if (!proof || proof.video.sha256 !== output.sha256 || proof.video.bytes !== output.bytes) denied()
  verifyProof(run, proof)
  return output
}
