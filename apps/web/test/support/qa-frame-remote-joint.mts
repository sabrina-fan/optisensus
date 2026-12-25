import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  readVersionBytes,
  recordOf,
  sha256,
  stringOf,
  uploadBytes,
  wait,
  type Json,
  type Remote,
} from './qa-frame-remote-api.mts'
import { cancelAndRenewChecks, mediaChecks } from './qa-frame-remote-joint-media.mts'
import { check, checks, identityChecks, storageChecks } from './qa-frame-remote-joint-support.mts'
import { loadQaFrameRemoteIdentity, REMOTE_PLATFORM_BASE_URL } from './qa-frame-remote-identity.mts'
import { createQaFrameRemotePlatform } from './qa-frame-remote-platform.mts'

const root = fileURLToPath(new URL('../../../..', import.meta.url))
const evidencePath = resolve(root, '.scratch/delivery/evidence/qa-frame/remote-joint.json')
const archive = '/Users/tongchong/Desktop/optisensus-archive/baseline-20261223/evidence/inputs'

function buildReport(
  identity: Awaited<ReturnType<typeof loadQaFrameRemoteIdentity>>,
  namespace: string,
  actorId: string,
  scopeHash: string,
): Json {
  return {
    generatedAt: new Date().toISOString(),
    remotePlatformBaseUrl: REMOTE_PLATFORM_BASE_URL,
    namespace,
    actorId,
    scopeHash,
    identity: {
      clientId: identity.clientId,
      environment: identity.environment,
      tenantId: identity.tenantId,
      keyId: identity.keyId,
    },
    storageBoundary: 'remote platform-api with local COS filesystem simulator directory (not real COS)',
    checks: [],
    sections: {},
  }
}

async function corruptVersionOf(remote: Remote, cfr24: Buffer): Promise<Json> {
  const truncated = cfr24.subarray(0, Math.min(4000, cfr24.length))
  const corruptUpload = await uploadBytes(remote, 'joint-corrupt.mp4', truncated, 'video/mp4')
  return {
    versionId: recordOf(recordOf(corruptUpload.completeBody).version).versionId ?? null,
    digest: corruptUpload.digest,
    byteSize: corruptUpload.byteSize,
    uploadStatus: corruptUpload.completeStatus,
  }
}

async function waitExpiryCheck(url: string | undefined, expiresAt: string | undefined): Promise<void> {
  if (url === undefined || expiresAt === undefined) return
  const waitMs = Math.max(0, new Date(expiresAt).getTime() - Date.now() + 350)
  console.log(`waiting read grant expiry ${waitMs}ms`)
  await wait(Math.min(waitMs, 65_000))
  const expired = await readVersionBytes(url)
  const expiredOk = expired.status === 401 || expired.status === 403
  check('mp002.read-grant-expired', expiredOk, {
    status: expired.status,
    body: recordOf(expired.bytes.toString('utf8').slice(0, 200)),
  })
}

function printFailures(): void {
  for (const failed of checks.filter((entry) => !entry.ok)) {
    console.log('FAILED', failed.name, JSON.stringify(failed.detail))
  }
}

async function main(): Promise<void> {
  const identity = await loadQaFrameRemoteIdentity()
  const namespace = `ns_qa_frame_joint_${Date.now()}`
  const actorId = 'qa-frame-joint'
  const scopeHash = sha256(
    JSON.stringify([identity.clientId, identity.environment, identity.tenantId, namespace]),
  ).slice(0, 32)
  const remote = createQaFrameRemotePlatform({
    baseUrl: REMOTE_PLATFORM_BASE_URL,
    identity,
    ownerNamespace: namespace,
    actorId,
  })
  const report = buildReport(identity, namespace, actorId, scopeHash)
  console.log(`namespace=${namespace} scopeHash=${scopeHash}`)
  const cfr24 = readFileSync(resolve(archive, 'CFR24.mp4'))
  const sourceUpload = await uploadBytes(remote, 'joint-CFR24.mp4', cfr24, 'video/mp4')
  const sourceVersion = recordOf(recordOf(sourceUpload.completeBody).version)
  const corruptVersion = await corruptVersionOf(remote, cfr24)
  const sourceRef = {
    versionId: stringOf(sourceVersion.versionId),
    digest: stringOf(sourceUpload.digest),
    byteSize: Number(sourceUpload.byteSize ?? 0),
  }
  const storage = await storageChecks(remote, cfr24, sourceVersion)
  report.sections = {
    upload: {
      sourceVersionId: sourceVersion.versionId ?? null,
      sourceCompleteStatus: sourceUpload.completeStatus,
      corruptCompleteStatus: corruptVersion.uploadStatus,
      corruptVersionId: corruptVersion.versionId,
    },
    mp001: await identityChecks(remote, sourceRef.versionId),
    mp002: storage.report,
    mp003: await mediaChecks(remote, sourceRef, corruptVersion),
    mp004: await cancelAndRenewChecks(remote, sourceRef),
  }
  await waitExpiryCheck(storage.expiringUrl, storage.expiringExpiresAt)
  report.checks = checks
  report.summary = {
    total: checks.length,
    passed: checks.filter((entry) => entry.ok).length,
    failed: checks.filter((entry) => !entry.ok).length,
  }
  writeFileSync(evidencePath, `${JSON.stringify(report, null, 2)}\n`)
  console.log('summary', JSON.stringify(report.summary))
  printFailures()
}

main().catch((error) => {
  console.error(error instanceof Error ? (error.stack ?? error.message) : String(error))
  process.exitCode = 1
})
