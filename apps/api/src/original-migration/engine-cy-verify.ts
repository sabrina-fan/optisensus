import type { MigrationDeps } from './adapter-types.ts'
import type { ArtifactStore } from './artifact-store.ts'
import { readCyStudioImport, readCyStudioMedia } from './cy-studio-adapter.ts'
import {
  ownerNamespaceFor,
  type MigrationCheckReport,
  type MigrationMappingReport,
  type MigrationScope,
} from './types.ts'
import { isRecord } from './util.ts'

type CyStores = {
  readonly access: NonNullable<MigrationDeps['access']>
  readonly imports: NonNullable<MigrationDeps['imports']>
}

type ImportVerification = {
  readonly contentOk: boolean
  readonly mediaExpected: number
  readonly mediaVerified: number
}

function cyScope(scope: MigrationScope) {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(scope, 'cy'),
    workbench: 'cy' as const,
  }
}

function mediaKeysOf(snapshot: unknown): string[] {
  if (!isRecord(snapshot) || !Array.isArray(snapshot.assets)) return []
  const keys = new Set<string>()
  for (const asset of snapshot.assets) {
    if (isRecord(asset) && typeof asset.key === 'string' && asset.key.length > 0) keys.add(asset.key)
  }
  return [...keys].sort()
}

async function authorizedProject(
  stores: CyStores,
  scope: MigrationScope,
  projectId: string,
): Promise<boolean> {
  const project = await stores.access
    .projectFor(scope.workspaceId, 'cy', ownerNamespaceFor(scope, 'cy'), projectId)
    .catch(() => null)
  return project?.id === projectId
}

async function verifyOne(
  stores: CyStores,
  scope: MigrationScope,
  artifacts: ArtifactStore,
  mapping: MigrationMappingReport,
): Promise<ImportVerification> {
  const record = await stores.imports.importById(mapping.targetId, cyScope(scope))
  if (!record || record.createdByUserId !== scope.userId || record.projectId.length === 0)
    return { contentOk: false, mediaExpected: 0, mediaVerified: 0 }
  if (!(await authorizedProject(stores, scope, record.projectId)))
    return { contentOk: false, mediaExpected: 0, mediaVerified: 0 }
  const imported = await readCyStudioImport(
    { access: stores.access, imports: stores.imports },
    scope,
    record.projectId,
    mapping.targetId,
  ).catch(() => null)
  if (!imported) return { contentOk: false, mediaExpected: 0, mediaVerified: 0 }
  const expectedKind = mapping.sourceKind === 'cy-job' ? 'cy-job' : 'cy-studio-project'
  if (imported.kind !== expectedKind) return { contentOk: false, mediaExpected: 0, mediaVerified: 0 }
  const keys = mediaKeysOf(record.snapshot)
  let verified = 0
  for (const key of keys) {
    const bytes = await readCyStudioMedia(
      { access: stores.access, imports: stores.imports },
      scope,
      record.projectId,
      mapping.targetId,
      { artifacts, key },
    ).catch(() => null)
    if (bytes !== null) verified += 1
  }
  return { contentOk: true, mediaExpected: keys.length, mediaVerified: verified }
}

function unavailableChecks(count: number): MigrationCheckReport[] {
  return [
    {
      id: 'target_cy_studio_imports',
      status: 'failed',
      expected: count,
      actual: 0,
      detail: 'CY studio verification stores unavailable',
    },
    {
      id: 'target_cy_studio_media',
      status: 'failed',
      expected: 0,
      actual: 0,
      detail: 'CY studio verification stores unavailable',
    },
  ]
}

export async function verifyCyStudioImports(input: {
  readonly deps: MigrationDeps
  readonly scope: MigrationScope
  readonly mappings: readonly MigrationMappingReport[]
  readonly artifacts: ArtifactStore
}): Promise<MigrationCheckReport[]> {
  const studioMappings = [
    ...new Map(
      input.mappings
        .filter((mapping) => mapping.targetKind === 'cy_studio_import')
        .map((mapping) => [mapping.targetId, mapping]),
    ).values(),
  ]
  if (studioMappings.length === 0) return []
  if (input.deps.access === undefined || input.deps.imports === undefined)
    return unavailableChecks(studioMappings.length)
  const stores: CyStores = { access: input.deps.access, imports: input.deps.imports }
  let contentOk = 0
  let mediaExpected = 0
  let mediaVerified = 0
  for (const mapping of studioMappings) {
    const result = await verifyOne(stores, input.scope, input.artifacts, mapping)
    if (result.contentOk) contentOk += 1
    mediaExpected += result.mediaExpected
    mediaVerified += result.mediaVerified
  }
  const mediaOk = contentOk === studioMappings.length && mediaVerified === mediaExpected
  return [
    {
      id: 'target_cy_studio_imports',
      status: contentOk === studioMappings.length ? 'passed' : 'failed',
      expected: studioMappings.length,
      actual: contentOk,
      detail: 'CY import content read back via readCyStudioImport',
    },
    {
      id: 'target_cy_studio_media',
      status: mediaOk ? 'passed' : 'failed',
      expected: mediaExpected,
      actual: mediaVerified,
      detail: 'CY archived media bytes verified via readCyStudioMedia',
    },
  ]
}
