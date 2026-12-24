import type { ImportPreflightRecord, CreateProjectImportInput } from './imports-store.ts'
import type { ParsedImportArchive, ParsedImportProject, ParsedMedia } from './imports/index.ts'
import {
  mediaTargetKey,
  type IdFactory,
  type ImportPlan,
  type MediaTargetPlan,
  type ProjectPlan,
} from './imports-plan.ts'

function targetVersion(target: MediaTargetPlan): string {
  if (target.platformVersionId === undefined) throw new Error('导入素材版本尚未上传')
  return target.platformVersionId
}

function mediaReport(
  projectPlan: ProjectPlan,
  media: ParsedMedia,
  targetByKey: Map<string, MediaTargetPlan>,
): Record<string, unknown> {
  const key = mediaTargetKey(media)
  const target = targetByKey.get(key)
  if (target === undefined) throw new Error('导入素材规划缺失')
  const link = projectPlan.mediaLinks.find(
    (candidate) => candidate.archiveMember === media.archiveMember && candidate.targetKey === key,
  )
  if (link === undefined) throw new Error('导入素材引用规划缺失')
  return {
    archiveMember: media.archiveMember,
    fields: media.fields,
    name: media.name,
    category: media.category,
    purpose: media.purpose,
    mimeType: media.mimeType,
    bytes: media.bytes,
    sha256: media.sha256,
    assetId: target.assetId,
    versionLinkId: target.linkId,
    platformVersionId: targetVersion(target),
    referenceId: link.referenceId,
    reused: target.reused,
    platformDeduplicated: target.platformDeduplicated,
  }
}

export function buildImportRecordInputs(input: {
  plan: ImportPlan
  newProjects: readonly ParsedImportProject[]
  parsed: ParsedImportArchive
  preflight: ImportPreflightRecord
  userId: string
  idFactory: IdFactory
}): CreateProjectImportInput[] {
  const { plan, newProjects, parsed, preflight, userId, idFactory } = input
  const targetByKey = new Map(plan.targets.map((target) => [target.key, target]))
  return plan.projects.map((projectPlan) => {
    const project = newProjects[projectPlan.projectIndex]
    if (project === undefined) throw new Error('导入项目规划缺失')
    const report = {
      source: {
        projectId: project.sourceId,
        version: project.sourceVersion,
        digest: project.sourceDigest,
        name: project.name,
      },
      project: { id: projectPlan.projectId, name: project.name, version: 1 },
      format: { kind: parsed.format.kind, version: parsed.format.version },
      archive: {
        sha256: preflight.archiveSha256,
        byteSize: preflight.archiveByteSize,
        fileName: preflight.archiveFileName,
      },
      media: project.media.map((media) => mediaReport(projectPlan, media, targetByKey)),
      sourceFiles: project.sourceFiles,
      preflight: {
        id: preflight.id,
        includeAccountData: preflight.includeAccountData,
        report: preflight.report,
      },
    }
    return {
      id: idFactory('imp'),
      preflightId: preflight.id,
      archiveSha256: preflight.archiveSha256,
      archiveByteSize: preflight.archiveByteSize,
      format: parsed.format.kind,
      formatVersion: parsed.format.version ?? preflight.formatVersion,
      sourceProjectId: project.sourceId,
      sourceVersion: project.sourceVersion,
      sourceDigest: project.sourceDigest,
      projectId: projectPlan.projectId,
      name: project.name,
      snapshot: project.snapshot,
      report,
      createdByUserId: userId,
    }
  })
}
