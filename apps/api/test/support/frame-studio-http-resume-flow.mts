import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import type { StudioScenario } from './frame-studio-http-harness.mts'
import { putPart, type UploadTicket } from './assets-http-flow.mts'
import {
  TIME_BASE,
  assetsPath,
  configure,
  createUploadTicket,
  get,
  harness,
  mappingOf,
  post,
  readiness,
  sha256Hex,
} from './frame-studio-http-helpers.mts'

async function assertPendingUploadState(
  sc: StudioScenario,
  ticket: UploadTicket,
  bytes: Buffer,
  parts: Buffer[],
): Promise<void> {
  const beforeRenew = await readiness(sc, { uploadId: ticket.uploadId })
  const beforeView = (beforeRenew.body as { readiness: { readiness: { state: string; reason: string } } })
    .readiness.readiness
  assert.equal(beforeView.state, 'uploading')
  assert.equal(beforeView.reason, 'UPLOAD_PARTIAL')
  const uploadState = await get(sc, `${assetsPath(sc)}/uploads/${ticket.uploadId}`)
  assert.equal(uploadState.status, 200, uploadState.text)
  const uploadBody = uploadState.body as {
    upload: {
      uploadId: string
      status: string
      fileName: string
      contentType: string
      byteSize: number
      partSizeBytes: number
      partCount: number
      uploadedParts: { partNumber: number; byteSize: number; sha256: string }[]
      expiresAt: string
    }
  }
  assert.equal(uploadBody.upload.uploadId, ticket.uploadId)
  assert.equal(uploadBody.upload.status, 'pending')
  assert.equal(uploadBody.upload.fileName, 'frame-studio-synthetic-1920x1080.mp4')
  assert.equal(uploadBody.upload.contentType, 'video/mp4')
  assert.equal(uploadBody.upload.byteSize, bytes.length)
  assert.equal(uploadBody.upload.partSizeBytes, ticket.partSizeBytes)
  assert.equal(uploadBody.upload.partCount, ticket.partCount)
  assert.deepEqual(uploadBody.upload.uploadedParts, [
    { partNumber: 1, byteSize: parts[0]!.length, sha256: sha256Hex(parts[0]!) },
  ])
}

async function renewGrantAndFinishParts(
  sc: StudioScenario,
  ticket: UploadTicket,
  parts: Buffer[],
): Promise<void> {
  const renew = await post(sc, `${assetsPath(sc)}/uploads/${ticket.uploadId}/grant`)
  assert.equal(renew.status, 200, renew.text)
  const renewed = (renew.body as { upload: UploadTicket }).upload
  assert.equal(renewed.uploadId, ticket.uploadId)
  assert.equal(renewed.partCount, ticket.partCount)
  assert.notEqual(renewed.uploadGrant.url, ticket.uploadGrant.url)
  const oldGrant = await putPart(ticket.uploadGrant.url, 2, parts[1]!, 'video/mp4')
  assert.equal(oldGrant.status, 403, `旧授权应失效: ${oldGrant.text}`)
  for (const [index, part] of parts.slice(1).entries()) {
    const uploaded = await putPart(renewed.uploadGrant.url, index + 2, part, 'video/mp4')
    assert.equal(uploaded.status, 200, uploaded.text)
  }
  const readyToComplete = await readiness(sc, { uploadId: ticket.uploadId })
  assert.equal(
    (readyToComplete.body as { readiness: { readiness: { reason: string } } }).readiness.readiness.reason,
    'UPLOAD_IN_PROGRESS',
  )
}

async function completeAndVerifyUpload(
  sc: StudioScenario,
  ticket: UploadTicket,
  bytes: Buffer,
): Promise<void> {
  const sha256 = sha256Hex(bytes)
  const completeBody = { sha256, name: '续传视频', category: 'video', purpose: 'source' }
  const completed = await post(sc, `${assetsPath(sc)}/uploads/${ticket.uploadId}/complete`, completeBody)
  assert.equal(completed.status, 201, completed.text)
  const assetId = (completed.body as { asset: { id: string } }).asset.id
  const versionId = (completed.body as { version: { versionId: string } }).version.versionId
  harness().platform.registerSource(versionId, harness().clip.path)
  const repeat = await post(sc, `${assetsPath(sc)}/uploads/${ticket.uploadId}/complete`, completeBody)
  assert.ok(repeat.status === 200 || repeat.status === 201, repeat.text)
  assert.equal((repeat.body as { version: { versionId: string } }).version.versionId, versionId)
  const detail = await get(sc, `${assetsPath(sc)}/${assetId}`)
  assert.equal(detail.status, 200)
  const detailBody = detail.body as { asset: { versionCount: number; versions: unknown[] } }
  assert.equal(detailBody.asset.versionCount, 1)
  assert.equal(detailBody.asset.versions.length, 1)
  const assetsList = await get(sc, assetsPath(sc))
  assert.equal(assetsList.status, 200)
  assert.equal((assetsList.body as { assets: unknown[] }).assets.length, 1)
  const afterComplete = await readiness(sc, {
    uploadId: ticket.uploadId,
    mapping: mappingOf(0),
    requestPoint: { pts: 12498, ...TIME_BASE },
  })
  const afterView = (afterComplete.body as { readiness: Record<string, unknown> }).readiness
  assert.equal((afterView.readiness as Record<string, unknown>).state, 'locatable')
  assert.equal((afterView.source as Record<string, unknown>).versionId, versionId)
}

export async function runResumeHttpFlow(): Promise<void> {
  const sc = await harness().scenario('resume')
  await configure(sc)
  const bytes = await readFile(harness().clip.path)
  const ticket = await createUploadTicket(sc, bytes)
  const parts: Buffer[] = []
  for (let offset = 0; offset < bytes.length; offset += ticket.partSizeBytes) {
    parts.push(bytes.subarray(offset, offset + ticket.partSizeBytes))
  }
  const first = await putPart(ticket.uploadGrant.url, 1, parts[0]!, 'video/mp4')
  assert.equal(first.status, 200, first.text)
  await assertPendingUploadState(sc, ticket, bytes, parts)
  await renewGrantAndFinishParts(sc, ticket, parts)
  await completeAndVerifyUpload(sc, ticket, bytes)
}
