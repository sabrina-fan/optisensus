import {
  assertTestDatabaseMarker,
  buildRuntimeEnv,
  connectGeneratedClient,
  resolveRuntimeUrl,
} from '../../../infrastructure/database/src/index.mts'
import type { BatchContext } from './prepare-ops.mts'
import type { FixtureScope } from './fixture-rows.mts'
import { scopeIdsOf } from './identities.mts'
import { uploadBrowserVersion } from './storage-verify.mts'
import { IntegrationError } from './safety.mts'

export async function prepareBrowserVersions(
  context: BatchContext,
  scope: FixtureScope,
  platformBaseUrl: string,
) {
  const { runId, secrets, state } = context
  const ids = scopeIdsOf(runId, 'multi', 'ic')
  if (
    scope.ownerNamespace !== ids.ownerNamespace ||
    scope.assetId !== ids.assetId ||
    scope.versions.length !== 2
  )
    throw new IntegrationError('SCOPE_MISMATCH', '浏览器样片范围不匹配')
  await assertTestDatabaseMarker(secrets.adminUrl, state.databaseName)
  const uploads = await uploadVersions(context, scope, platformBaseUrl)
  const env = buildRuntimeEnv(secrets.adminUrl, state.databaseName, secrets.rolePasswords)
  const db = await connectGeneratedClient(
    'business',
    resolveRuntimeUrl('assets', env.OPTISENSUS_ASSETS_DATABASE_URL),
  )
  try {
    await db.$transaction(async (tx) => {
      for (const { version, upload } of uploads) {
        const where = {
          workspaceId: ids.workspaceId,
          ownerNamespace: ids.ownerNamespace,
          assetId: ids.assetId,
          platformVersionId: version.versionId,
        }
        const link = await tx.assetVersionLink.updateMany({
          where: { ...where, id: ids.versionLinkId(version.versionNumber) },
          data: {
            platformVersionId: upload.versionId,
            platformUploadId: upload.uploadId,
            sha256: upload.sha256,
          },
        })
        if (link.count !== 1) throw new IntegrationError('SCOPE_MISMATCH', '样片版本关联不唯一')
        if (version.versionNumber === 2) {
          const ref = await tx.assetReference.updateMany({
            where: { ...where, id: ids.referenceId, projectId: ids.projectId },
            data: { platformVersionId: upload.versionId },
          })
          if (ref.count !== 1) throw new IntegrationError('SCOPE_MISMATCH', '样片引用不唯一')
        }
      }
    })
  } finally {
    await db.$disconnect()
  }
  return uploads.map(({ version, upload }) => ({
    ...version,
    versionId: upload.versionId,
    sha256: upload.sha256,
  }))
}

async function uploadVersions(context: BatchContext, scope: FixtureScope, platformBaseUrl: string) {
  const { runId, manifest, runtimeSecrets } = context
  const uploads: {
    version: FixtureScope['versions'][number]
    upload: Awaited<ReturnType<typeof uploadBrowserVersion>>
  }[] = []
  for (const version of scope.versions) {
    const upload = await uploadBrowserVersion(
      { runId, manifest, runtimeSecrets, platformBaseUrl },
      scope.ownerNamespace,
      scope.userId,
      version.fileName,
      version.sha256.slice(0, 16),
    )
    uploads.push({ version, upload })
  }
  return uploads
}
