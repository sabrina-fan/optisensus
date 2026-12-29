import type { AccessStore } from '../access-store.ts'
import { safeError } from './guardrails-common.ts'
import {
  ownerNamespaceFor,
  type MigrationProjectMapping,
  type MigrationScope,
  type MigrationSourceKind,
} from './types.ts'

const SOURCE_WORKBENCH: Partial<Record<MigrationSourceKind, 'ic' | 'cy' | 'jm'>> = {
  'ic-zip': 'ic',
  'ic-sqlite': 'ic',
  'ic-personal-zip': 'ic',
  'cy-book-dir': 'cy',
  'cy-studio-project': 'cy',
  'cy-job': 'cy',
  'jm-task': 'jm',
  'jm-library': 'jm',
  'jm-output': 'jm',
  'jm-auxiliary': 'jm',
  'script-video': 'ic',
  'popost-zip': 'ic',
  'popost-media': 'ic',
  'remake-zip': 'ic',
  'remake-media': 'ic',
}

type ProjectAccess = Pick<AccessStore, 'projectFor'>

function assertMappingShape(mapping: MigrationProjectMapping): void {
  if (!['ic', 'cy', 'jm'].includes(mapping.workbench)) safeError('MIGRATION_PROJECT_MAPPING_INVALID')
  if (mapping.sourceProjectId.trim().length === 0 || mapping.projectId.trim().length === 0)
    safeError('MIGRATION_PROJECT_MAPPING_INVALID')
  const expected = SOURCE_WORKBENCH[mapping.sourceKind]
  if (expected !== undefined && expected !== mapping.workbench) safeError('MIGRATION_PROJECT_MAPPING_INVALID')
}

function mappingKey(mapping: MigrationProjectMapping): string {
  return `${mapping.workbench}\u0000${mapping.sourceKind}\u0000${mapping.sourceProjectId}`
}

async function assertAuthorizedProject(
  access: ProjectAccess,
  scope: MigrationScope,
  mapping: MigrationProjectMapping,
): Promise<void> {
  const ownerNamespace = ownerNamespaceFor(scope, mapping.workbench)
  const project = await access
    .projectFor(scope.workspaceId, mapping.workbench, ownerNamespace, mapping.projectId)
    .catch(() => null)
  if (project === null || project.id !== mapping.projectId) safeError('MIGRATION_PROJECT_NOT_AUTHORIZED')
}

export async function validateMigrationProjectMappings(input: {
  readonly access?: ProjectAccess | undefined
  readonly scope: MigrationScope
  readonly mappings?: readonly MigrationProjectMapping[] | undefined
}): Promise<void> {
  const mappings = input.mappings ?? []
  if (mappings.length === 0) return
  if (input.access === undefined) safeError('MIGRATION_PROJECT_ACCESS_UNAVAILABLE')
  const sourceTargets = new Map<string, string>()
  for (const mapping of mappings) {
    assertMappingShape(mapping)
    const key = mappingKey(mapping)
    const prior = sourceTargets.get(key)
    if (prior !== undefined && prior !== mapping.projectId) safeError('MIGRATION_PROJECT_MAPPING_CONFLICT')
    sourceTargets.set(key, mapping.projectId)
    await assertAuthorizedProject(input.access, input.scope, mapping)
  }
}

export function migrationProjectIdFor(
  mappings: readonly MigrationProjectMapping[] | undefined,
  input: {
    readonly workbench: MigrationProjectMapping['workbench']
    readonly sourceKind: MigrationSourceKind
    readonly sourceProjectId: string
  },
): string | null {
  return (
    mappings?.find(
      (mapping) =>
        mapping.workbench === input.workbench &&
        mapping.sourceKind === input.sourceKind &&
        mapping.sourceProjectId === input.sourceProjectId,
    )?.projectId ?? null
  )
}
