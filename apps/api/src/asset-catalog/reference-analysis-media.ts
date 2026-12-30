import { resolveAuthorizedSample } from '../mp-005-sample.js'
import { previewDurationSeconds } from '../mp-003-preview.js'
import type { ReferencePlatformService } from '../reference-platform.service.js'
import { planReferenceAnalysis } from '../reference-proposals/interval.js'
import { denied, identifier, type CatalogContext, type Row } from './policy.js'

function ownMedia(row: Row | null) {
  if (!row || (row.kind !== 'image' && row.kind !== 'video')) denied()
  const rights = row.rights as Row
  if (rights?.basis !== 'own-upload' || rights.reference !== true) denied()
  return { kind: row.kind, source: row.source as Row }
}

export async function authorizedMedia(
  { db, actor, project, assetStore }: Pick<CatalogContext, 'db' | 'actor' | 'project' | 'assetStore'>,
  id: string,
  version: string,
) {
  const { userId, ownerNamespace, workspaceId, workbench } = actor
  const row = await db.assetCatalogEntry.findFirst({
    where: { id, userId, workspaceId, ownerNamespace, workbench, status: 'active', assetVersionId: version },
  })
  const { kind, source } = ownMedia(row)
  const projectId = identifier(source.projectId)
  const assetId = identifier(source.assetId)
  await project(projectId)
  const upload = await db.assetUploadIntent.findFirst({
    where: {
      id: identifier(source.uploadId),
      workspaceId,
      ownerNamespace,
      workbench,
      createdByUserId: userId,
      projectId,
      assetId,
      platformVersionId: version,
      status: 'registered',
    },
  })
  if (!upload) denied()
  const sample = await resolveAuthorizedSample(
    assetStore,
    { workspaceId, ownerNamespace, projectId },
    assetId,
    version,
  )
  if (
    sample.digest !== source.sha256 ||
    !sample.mediaType.startsWith(kind + '/') ||
    typeof source.byteSize !== 'number'
  )
    denied()
  return {
    sample,
    kind,
    link: { platformVersionId: version, sha256: sample.digest, byteSize: source.byteSize },
  }
}

export async function analyzeFrames(
  platform: ReferencePlatformService,
  actor: CatalogContext['actor'],
  media: Awaited<ReturnType<typeof authorizedMedia>>,
  check: () => Promise<void>,
) {
  if (media.kind === 'image') return [{ type: 'image_asset', sample: media.sample }]
  const probe = await platform.probe(actor, media.link)
  const duration = previewDurationSeconds(probe)
  if (!duration) denied()
  const endSeconds = Math.floor((Number(duration.n) * 1000) / Number(duration.d)) / 1000
  const { plans } = planReferenceAnalysis(probe, { startSeconds: 0, endSeconds })
  const parts = []
  for (const plan of plans) {
    await check()
    const frame = await platform.extractFrame(actor, media.link, probe, plan, true)
    parts.push(
      { type: 'text', text: '采样位置（秒） ' + plan.requestedSeconds },
      {
        type: 'image_asset',
        sample: {
          assetVersionId: frame.versionId,
          digest: frame.output.sha256,
          mediaType: frame.output.contentType,
        },
      },
    )
  }
  return parts
}
