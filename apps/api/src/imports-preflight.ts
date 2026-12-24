import type { AssetStore } from './asset-store.ts'
import { mediaTargetKey, reusableMatches, type ImportPlanScope } from './imports-plan.ts'
import type { ParsedImportProject, PreflightReport } from './imports/index.ts'

export async function enrichPreflightReport(
  report: PreflightReport,
  projects: readonly ParsedImportProject[],
  assetStore: Pick<AssetStore, 'findReusableImportVersion'>,
  scope: ImportPlanScope,
): Promise<PreflightReport> {
  const unique = new Map<string, ParsedImportProject['media'][number]>()
  for (const project of projects) {
    for (const media of project.media) unique.set(mediaTargetKey(media), media)
  }
  let reusableCount = 0
  let newBytes = 0
  for (const media of unique.values()) {
    const found = await assetStore.findReusableImportVersion(
      media.sha256,
      media.mimeType,
      scope.workspaceId,
      scope.ownerNamespace,
    )
    if (reusableMatches(found, media, scope)) {
      reusableCount += 1
    } else {
      newBytes += media.bytes
    }
  }
  const total = unique.size
  const newVersions = total - reusableCount
  const references = report.expectedWrites.assetReferences
  return {
    ...report,
    expectedWrites: {
      ...report.expectedWrites,
      mediaFiles: newVersions,
      mediaBytes: newBytes,
      assetRecords: newVersions,
      assetVersions: newVersions,
      uploads: newVersions,
      holds: references + newVersions,
      reusableAssetVersions: reusableCount,
    },
  }
}
