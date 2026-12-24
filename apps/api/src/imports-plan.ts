import { randomUUID } from 'node:crypto'
import {
  assetLibraryHolderId,
  referenceHolderId,
  type AssetRecord,
  type VersionLinkRecord,
} from './asset-records.ts'
import type { ImportNewAssetInput, ImportReusedReferenceInput } from './asset-store-import.ts'
import type { ImportWorkbench, ParsedImportProject, ParsedMedia } from './imports/index.ts'
import { normalizedContentType } from './asset-views.ts'

export type ImportPlanScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: ImportWorkbench
}

type PlanReference = {
  referenceId: string
  holderId: string
  projectId: string
}

export type MediaTargetPlan = {
  key: string
  media: ParsedMedia
  reused: boolean
  assetId: string
  linkId: string
  platformVersionId?: string
  platformUploadId?: string
  platformDeduplicated: boolean
  references: PlanReference[]
}

export type ProjectPlan = {
  projectIndex: number
  sourceProjectId: string
  projectId: string
  name: string
  mediaLinks: { archiveMember: string; targetKey: string; referenceId: string }[]
}

export type ImportPlan = {
  targets: MediaTargetPlan[]
  projects: ProjectPlan[]
  createdAt: string
}

export type ReusableVersion = { asset: AssetRecord; link: VersionLinkRecord }

export type IdFactory = (prefix: string) => string

export function defaultIdFactory(prefix: string): string {
  return `${prefix}_${randomUUID()}`
}

export function mediaTargetKey(media: Pick<ParsedMedia, 'mimeType' | 'sha256'>): string {
  return `${normalizedContentType(media.mimeType)}:${media.sha256}`
}

function belongsToScope(
  record: { workspaceId: string; ownerNamespace: string },
  scope: ImportPlanScope,
): boolean {
  return record.workspaceId === scope.workspaceId && record.ownerNamespace === scope.ownerNamespace
}

function matchesAssetIdentity(asset: ReusableVersion['asset'], link: ReusableVersion['link']): boolean {
  return asset.status === 'active' && asset.currentVersionLinkId === link.id && link.assetId === asset.id
}

function matchesMediaVersion(link: ReusableVersion['link'], media: ParsedMedia): boolean {
  return (
    link.sha256 === media.sha256 &&
    link.byteSize === media.bytes &&
    normalizedContentType(link.contentType) === normalizedContentType(media.mimeType)
  )
}

export function reusableMatches(
  reusable: ReusableVersion | null,
  media: ParsedMedia,
  scope: ImportPlanScope,
): reusable is ReusableVersion {
  if (reusable === null) return false
  const { asset, link } = reusable
  return (
    belongsToScope(asset, scope) &&
    belongsToScope(link, scope) &&
    matchesAssetIdentity(asset, link) &&
    matchesMediaVersion(link, media)
  )
}

type TargetSeed = {
  key: string
  media: ParsedMedia
  projectIndices: number[]
}

function collectTargetSeeds(newProjects: readonly ParsedImportProject[]): Map<string, TargetSeed> {
  const seeds = new Map<string, TargetSeed>()
  newProjects.forEach((project, projectIndex) => {
    for (const media of project.media) {
      const key = mediaTargetKey(media)
      const existing = seeds.get(key)
      if (existing !== undefined) {
        if (!existing.projectIndices.includes(projectIndex)) existing.projectIndices.push(projectIndex)
        continue
      }
      seeds.set(key, { key, media, projectIndices: [projectIndex] })
    }
  })
  return seeds
}

function buildProjectPlans(
  newProjects: readonly ParsedImportProject[],
  idFactory: IdFactory,
): { projects: ProjectPlan[]; referenceMaps: Map<string, PlanReference>[] } {
  const referenceMaps: Map<string, PlanReference>[] = []
  const projects = newProjects.map((project, projectIndex) => {
    const projectId = idFactory('prj')
    const byTarget = new Map<string, PlanReference>()
    for (const media of project.media) {
      const key = mediaTargetKey(media)
      if (byTarget.has(key)) continue
      const referenceId = idFactory('ref')
      byTarget.set(key, { referenceId, holderId: referenceHolderId(referenceId), projectId })
    }
    referenceMaps.push(byTarget)
    const mediaLinks = project.media.map((media) => {
      const key = mediaTargetKey(media)
      const reference = byTarget.get(key)
      if (reference === undefined) throw new Error('导入媒体引用规划失败')
      return { archiveMember: media.archiveMember, targetKey: key, referenceId: reference.referenceId }
    })
    return { projectIndex, sourceProjectId: project.sourceId, projectId, name: project.name, mediaLinks }
  })
  return { projects, referenceMaps }
}

async function planTarget(
  seed: TargetSeed,
  scope: ImportPlanScope,
  referenceMaps: readonly Map<string, PlanReference>[],
  findReusable: (sha256: string, contentType: string) => Promise<ReusableVersion | null>,
  idFactory: IdFactory,
): Promise<MediaTargetPlan> {
  const reusable = await findReusable(seed.media.sha256, seed.media.mimeType)
  const useReuse = reusableMatches(reusable, seed.media, scope)
  const assetId = useReuse ? reusable.asset.id : idFactory('ast')
  const linkId = useReuse ? reusable.link.id : idFactory('alv')
  const references = [...seed.projectIndices]
    .sort((left, right) => left - right)
    .map((projectIndex) => {
      const reference = referenceMaps[projectIndex]?.get(seed.key)
      if (reference === undefined) throw new Error('导入媒体引用规划失败')
      return reference
    })
  return {
    key: seed.key,
    media: seed.media,
    reused: useReuse,
    assetId,
    linkId,
    ...(useReuse ? { platformVersionId: reusable.link.platformVersionId } : {}),
    platformDeduplicated: false,
    references,
  }
}

export async function buildImportPlan(
  input: {
    newProjects: readonly ParsedImportProject[]
    scope: ImportPlanScope
    findReusable: (sha256: string, contentType: string) => Promise<ReusableVersion | null>
  },
  idFactory: IdFactory = defaultIdFactory,
): Promise<ImportPlan> {
  const seeds = collectTargetSeeds(input.newProjects)
  const { projects, referenceMaps } = buildProjectPlans(input.newProjects, idFactory)
  const targets: MediaTargetPlan[] = []
  for (const seed of seeds.values()) {
    targets.push(await planTarget(seed, input.scope, referenceMaps, input.findReusable, idFactory))
  }
  return { targets, projects, createdAt: new Date().toISOString() }
}

function requireVersionId(target: MediaTargetPlan): string {
  if (target.platformVersionId === undefined || target.platformVersionId.length === 0) {
    throw new Error('导入素材版本尚未上传')
  }
  return target.platformVersionId
}

function requireUploadId(target: MediaTargetPlan): string {
  if (target.platformUploadId === undefined || target.platformUploadId.length === 0) {
    throw new Error('导入素材上传尚未完成')
  }
  return target.platformUploadId
}

export function buildRegistrationInputs(
  plan: ImportPlan,
  scope: ImportPlanScope,
): { assets: ImportNewAssetInput[]; reusedReferences: ImportReusedReferenceInput[] } {
  const assets: ImportNewAssetInput[] = []
  const reusedReferences: ImportReusedReferenceInput[] = []
  for (const target of plan.targets) {
    const platformVersionId = requireVersionId(target)
    if (target.reused) {
      for (const reference of target.references) {
        reusedReferences.push({
          workspaceId: scope.workspaceId,
          ownerNamespace: scope.ownerNamespace,
          referenceId: reference.referenceId,
          holderId: reference.holderId,
          projectId: reference.projectId,
          assetId: target.assetId,
          versionLinkId: target.linkId,
          platformVersionId,
        })
      }
      continue
    }
    const first = target.references[0]
    if (first === undefined) throw new Error('导入素材缺少项目引用')
    assets.push({
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      assetId: target.assetId,
      projectId: first.projectId,
      name: target.media.name,
      category: target.media.category,
      purpose: target.media.purpose,
      linkId: target.linkId,
      platformVersionId,
      platformUploadId: requireUploadId(target),
      sha256: target.media.sha256,
      byteSize: target.media.bytes,
      contentType: target.media.mimeType,
      fileName: target.media.name,
      references: target.references.map((reference) => ({
        referenceId: reference.referenceId,
        holderId: reference.holderId,
        projectId: reference.projectId,
      })),
    })
  }
  return { assets, reusedReferences }
}

export function cleanupIdsOf(plan: ImportPlan): {
  referenceIds: string[]
  linkIds: string[]
  assetIds: string[]
} {
  const referenceIds = plan.targets.flatMap((target) =>
    target.references.map((reference) => reference.referenceId),
  )
  const newTargets = plan.targets.filter((target) => !target.reused)
  return {
    referenceIds,
    linkIds: newTargets.map((target) => target.linkId),
    assetIds: newTargets.map((target) => target.assetId),
  }
}

export function libraryHolderOf(assetId: string): string {
  return assetLibraryHolderId(assetId)
}
