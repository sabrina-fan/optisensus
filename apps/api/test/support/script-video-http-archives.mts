import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import {
  assertRenderManifest,
  createRenderCopy,
  sha256Hex,
  type ArchiveView,
} from './script-video-http-render-helpers.mts'
import {
  bodyOf,
  errorOf,
  scriptVideoRequest,
  type ScriptRenderView,
  type ScriptVideoTarget,
} from './script-video-http-flow.mts'

type CreatedArchive = {
  reused: boolean
  archive: ArchiveView
  render: ScriptRenderView
}

function assertArchiveItems(target: ScriptVideoTarget, render: ScriptRenderView, archive: ArchiveView): void {
  const item = archive.items[0]!
  assert.equal(item.itemKey, 'video')
  assert.equal(item.kind, 'media')
  assert.equal(item.fileName, render.fileName)
  assert.equal(item.contentType, 'video/mp4')
  assert.equal(item.byteSize, render.outputBytes)
  assert.equal(item.sha256, render.outputSha256)
  assert.equal(item.status, 'uploaded')
  assert.match(String(item.versionId), /^av_/u)
  const manifest = archive.manifest
  assert.ok(manifest)
  assert.equal(manifest.schema, 'optisensus.delivery-manifest.v1')
  assert.equal(manifest.archiveId, archive.id)
  assert.equal(manifest.workbench, 'ic')
  assert.equal(manifest.projectId, target.project.id)
  assert.equal(manifest.items.length, 1)
  assert.equal(manifest.items[0]?.itemKey, 'video')
  assert.equal(manifest.items[0]?.kind, 'media')
  assert.equal(manifest.items[0]?.fileName, render.fileName)
  assert.equal(manifest.items[0]?.byteSize, render.outputBytes)
  assert.equal(manifest.items[0]?.sha256, render.outputSha256)
  assert.match(String(archive.manifestSha256), /^[a-f0-9]{64}$/u)
}

async function createCompleteArchive(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  copyId: string,
  render: ScriptRenderView,
): Promise<CreatedArchive> {
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/renders/${render.renderId}/archive`, {
      ownerNamespace: 'ns_forbidden',
    }),
    400,
    'SCRIPT_VIDEO_INVALID_INPUT',
  )
  const created = bodyOf<CreatedArchive>(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/renders/${render.renderId}/archive`, {}),
    201,
  )
  assert.equal(created.reused, false)
  assert.equal(created.archive.status, 'complete')
  assert.equal(created.archive.projectId, target.project.id)
  assert.equal(created.archive.workbench, 'ic')
  assert.equal(created.archive.archiveKey, `svr-${render.renderId}`)
  assert.equal(created.archive.itemCount, 1)
  assert.equal(created.archive.uploadedCount, 1)
  assert.equal(created.archive.items.length, 1)
  assert.equal(created.render.archiveId, created.archive.id)
  assertArchiveItems(target, render, created.archive)
  return created
}

async function assertArchiveReplay(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  copyId: string,
  render: ScriptRenderView,
  archiveId: string,
): Promise<void> {
  const replay = bodyOf<{ reused: boolean; archive: ArchiveView }>(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/renders/${render.renderId}/archive`, {}),
    200,
  )
  assert.equal(replay.reused, true)
  assert.equal(replay.archive.id, archiveId)
  const fetched = bodyOf<{ archive: ArchiveView; render: ScriptRenderView }>(
    await scriptVideoRequest(ctx, target, 'GET', `/${copyId}/renders/${render.renderId}/archive`),
    200,
  )
  assert.equal(fetched.archive.id, archiveId)
  assert.equal(fetched.archive.status, 'complete')
  assert.equal(fetched.render.archiveId, archiveId)
  const detail = bodyOf<ScriptRenderDetail>(await scriptVideoRequest(ctx, target, 'GET', `/${copyId}`), 200)
  assert.equal(detail.renders.find((entry) => entry.renderId === render.renderId)?.archiveId, archiveId)
}

type ScriptRenderDetail = {
  renders: { renderId: string; archiveId: string | null }[]
}

async function assertDownloadGrant(input: {
  ctx: PermissionContext
  target: ScriptVideoTarget
  copyId: string
  render: ScriptRenderView
  archive: ArchiveView
  bytes: Buffer
}): Promise<void> {
  const { ctx, target, copyId, render, archive, bytes } = input
  const grantedResponse = await scriptVideoRequest(
    ctx,
    target,
    'POST',
    `/${copyId}/renders/${render.renderId}/archive/download-grants`,
    {},
  )
  assert.equal(grantedResponse.status, 201, grantedResponse.text)
  const granted = grantedResponse.body as {
    status: string
    archiveId: string
    itemId: string
    grant: {
      grantId: string
      url: string
      method: string
      purpose: string
      versionId: string
      archiveId: string
      itemId: string
    }
  }
  const item = archive.items[0]!
  assert.equal(granted.status, 'ok')
  assert.equal(granted.archiveId, archive.id)
  assert.equal(granted.itemId, item.id)
  assert.equal(granted.grant.method, 'GET')
  assert.equal(granted.grant.purpose, 'transfer')
  assert.equal(granted.grant.archiveId, archive.id)
  assert.equal(granted.grant.itemId, item.id)
  assert.match(granted.grant.url, /^http:\/\/127\.0\.0\.1:/u)
  assert.match(granted.grant.grantId, /^dlg_/u)
  const downloaded = await fetch(granted.grant.url)
  assert.equal(downloaded.status, 200)
  const downloadedBytes = Buffer.from(await downloaded.arrayBuffer())
  assert.equal(downloadedBytes.length, bytes.length)
  assert.equal(sha256Hex(downloadedBytes), render.outputSha256)
}

export async function assertArchiveFlow(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  copyId: string,
  render: ScriptRenderView,
  bytes: Buffer,
): Promise<void> {
  const created = await createCompleteArchive(ctx, target, copyId, render)
  await assertArchiveReplay(ctx, target, copyId, render, created.archive.id)
  await assertDownloadGrant({ ctx, target, copyId, render, archive: created.archive, bytes })
}

async function createPartialArchive(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  target: ScriptVideoTarget,
): Promise<{ copyId: string; created: { render: ScriptRenderView }; failed: CreatedArchive }> {
  const copy = await createRenderCopy(ctx, target, {
    requestKey: 'archive-fail-copy',
    name: '归档部分失败',
    scriptsText: '场景：横屏短文案\n横屏 4 秒\n这是一条横屏短文案。',
    rowSettings: [{ ratio: '16:9', seconds: 4 }],
  })
  const created = bodyOf<{ render: ScriptRenderView }>(
    await scriptVideoRequest(ctx, target, 'POST', `/${copy.copy.copyId}/renders`, {
      requestKey: 'archive-fail-render',
    }),
    201,
  )
  assertRenderManifest(created.render, { width: 160, height: 90, frames: 8 })
  env.platform.failNext('complete', { status: 503, code: 'PLATFORM_UNAVAILABLE' })
  const failed = bodyOf<CreatedArchive>(
    await scriptVideoRequest(
      ctx,
      target,
      'POST',
      `/${copy.copy.copyId}/renders/${created.render.renderId}/archive`,
      {},
    ),
    201,
  )
  return { copyId: copy.copy.copyId, created, failed }
}

async function assertPartialArchiveRejectsAndRetry(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  copyId: string,
  renderId: string,
  archiveId: string,
): Promise<void> {
  errorOf(
    await scriptVideoRequest(
      ctx,
      target,
      'POST',
      `/${copyId}/renders/${renderId}/archive/download-grants`,
      {},
    ),
    409,
    'DELIVERY_ARCHIVE_INCOMPLETE',
  )
  const retried = bodyOf<{ status: string; archive: ArchiveView; render: ScriptRenderView }>(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/renders/${renderId}/archive/retry`, {}),
    200,
  )
  assert.equal(retried.archive.id, archiveId)
  assert.equal(retried.archive.status, 'complete')
  assert.ok(retried.archive.manifest)
  assert.equal(retried.archive.items[0]?.status, 'uploaded')
  assert.equal(retried.render.archiveId, archiveId)
}

async function assertPartialArchiveGrant(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  copyId: string,
  created: { render: ScriptRenderView },
  archiveId: string,
): Promise<void> {
  const renderId = created.render.renderId
  const fetched = bodyOf<{ archive: ArchiveView }>(
    await scriptVideoRequest(ctx, target, 'GET', `/${copyId}/renders/${renderId}/archive`),
    200,
  )
  assert.equal(fetched.archive.status, 'complete')
  const replay = bodyOf<{ reused: boolean; archive: ArchiveView }>(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/renders/${renderId}/archive`, {}),
    200,
  )
  assert.equal(replay.reused, true)
  assert.equal(replay.archive.id, archiveId)
  const grant = await scriptVideoRequest(
    ctx,
    target,
    'POST',
    `/${copyId}/renders/${renderId}/archive/download-grants`,
    {},
  )
  assert.equal(grant.status, 201, grant.text)
  const grantBody = grant.body as { grant: { url: string } }
  const download = await fetch(grantBody.grant.url)
  assert.equal(download.status, 200)
  assert.equal(sha256Hex(Buffer.from(await download.arrayBuffer())), created.render.outputSha256)
}

export async function partialArchiveFlow(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  target: ScriptVideoTarget,
): Promise<void> {
  const { copyId, created, failed } = await createPartialArchive(env, ctx, target)
  assert.equal(failed.reused, false)
  assert.equal(failed.archive.status, 'partial_failure')
  assert.equal(failed.archive.manifest, null)
  assert.equal(failed.archive.items[0]?.status, 'failed')
  assert.equal(failed.render.archiveId, failed.archive.id)
  await assertPartialArchiveRejectsAndRetry(ctx, target, copyId, created.render.renderId, failed.archive.id)
  await assertPartialArchiveGrant(ctx, target, copyId, created, failed.archive.id)
}
