import type { MigrationDeps } from './adapter-types.ts'
import type { ArtifactStore } from './artifact-store.ts'
import { verifyProjectTargets } from './engine-project-verify.ts'
import { verifyCyStudioImports } from './engine-cy-verify.ts'
import {
  ownerNamespaceFor,
  type MigrationCheckReport,
  type MigrationMappingReport,
  type MigrationRequest,
  type MigrationUnitReport,
} from './types.ts'

type Mappings = readonly MigrationMappingReport[]

function liveIds(mappings: Mappings, kind: string): string[] {
  const ids = new Set<string>()
  for (const mapping of mappings) {
    if (mapping.targetKind === kind && (mapping.status === 'created' || mapping.status === 'reused'))
      ids.add(mapping.targetId)
  }
  return [...ids]
}

function icOwnerCheck(
  units: readonly MigrationUnitReport[],
  deps: MigrationDeps,
): MigrationCheckReport | null {
  const sqlite = units.filter((u) => u.kind === 'ic-sqlite')
  if (!sqlite.length || (!deps.access && !sqlite.some((u) => u.metrics.ic_owner_mapped !== undefined)))
    return null
  const actual = sqlite.filter((u) => u.metrics.ic_owner_mapped === 1).length
  return {
    id: 'ic_owner_bindings',
    status: actual === sqlite.length ? 'passed' : 'failed',
    expected: sqlite.length,
    actual,
    detail: 'one verified source account per IC database; retained originals alone are insufficient',
  }
}

function unavailable(id: string, expected: number, detail: string): MigrationCheckReport {
  return { id, status: 'failed', expected, actual: 0, detail }
}

async function readableCount(ids: readonly string[], read: (id: string) => Promise<boolean>) {
  let found = 0
  for (const id of ids) if (await read(id).catch(() => false)) found += 1
  return found
}

async function checkCanvas(
  mappings: Mappings,
  request: MigrationRequest,
  deps: MigrationDeps,
): Promise<MigrationCheckReport | null> {
  const ids = liveIds(mappings, 'canvas_project')
  if (ids.length === 0) return null
  if (deps.canvas === undefined)
    return unavailable('target_canvas_projects', ids.length, 'canvas verification store unavailable')
  const scope = {
    workspaceId: request.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
    workbench: 'ic' as const,
  }
  const found = await readableCount(ids, async (projectId) => {
    await deps.canvas!.open({ scope, projectId })
    return true
  })
  return {
    id: 'target_canvas_projects',
    status: found === ids.length ? 'passed' : 'failed',
    expected: ids.length,
    actual: found,
    detail: 'created or reused canvas targets readable',
  }
}

async function checkPrompts(
  mappings: Mappings,
  request: MigrationRequest,
  deps: MigrationDeps,
): Promise<MigrationCheckReport | null> {
  const ids = liveIds(mappings, 'prompt')
  if (ids.length === 0) return null
  if (deps.prompts === undefined)
    return unavailable('target_prompts', ids.length, 'prompt verification store unavailable')
  const scope = {
    workspaceId: request.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
    workbench: 'ic' as const,
    canManage: true,
  }
  const found = await readableCount(ids, async (promptId) => {
    await deps.prompts!.getPrompt({ scope, promptId })
    return true
  })
  return {
    id: 'target_prompts',
    status: found === ids.length ? 'passed' : 'failed',
    expected: ids.length,
    actual: found,
    detail: 'created or reused prompt targets readable',
  }
}

function rejectLegacyWorkflows(mappings: Mappings): MigrationCheckReport | null {
  const ids = liveIds(mappings, 'workflow')
  return ids.length
    ? unavailable(
        'target_workflows',
        ids.length,
        'legacy workflow targets require a new private-history import',
      )
    : null
}

async function checkBooks(
  mappings: Mappings,
  request: MigrationRequest,
  deps: MigrationDeps,
): Promise<MigrationCheckReport | null> {
  const ids = liveIds(mappings, 'book')
  if (ids.length === 0) return null
  if (deps.books === undefined)
    return unavailable('target_books', ids.length, 'book verification store unavailable')
  const scope = {
    workspaceId: request.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(request.scope, 'cy'),
    workbench: 'cy' as const,
  }
  const found = await readableCount(ids, async (bookId) => {
    return (await deps.books!.detail(scope, bookId)) !== null
  })
  return {
    id: 'target_books',
    status: found === ids.length ? 'passed' : 'failed',
    expected: ids.length,
    actual: found,
    detail: 'created or reused book targets readable',
  }
}

async function checkJmLibraries(
  mappings: Mappings,
  request: MigrationRequest,
  deps: MigrationDeps,
): Promise<MigrationCheckReport | null> {
  const ids = liveIds(mappings, 'jm_library')
  if (ids.length === 0) return null
  if (deps.jm === undefined)
    return unavailable('target_jm_libraries', ids.length, 'JM verification store unavailable')
  const scope = {
    workspaceId: request.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(request.scope, 'jm'),
    workbench: 'jm' as const,
  }
  const found = await readableCount(ids, async (targetId) => {
    return (await deps.jm!.libraryById(targetId, scope))?.status === 'active'
  })
  return {
    id: 'target_jm_libraries',
    status: found === ids.length ? 'passed' : 'failed',
    expected: ids.length,
    actual: found,
    detail: 'created or reused JM library targets readable',
  }
}

async function checkPersonalAssets(
  mappings: Mappings,
  request: MigrationRequest,
  deps: MigrationDeps,
): Promise<MigrationCheckReport | null> {
  const ids = liveIds(mappings, 'personal_asset')
  if (ids.length === 0) return null
  if (deps.personalAssets === undefined)
    return unavailable('target_personal_assets', ids.length, 'personal asset verification store unavailable')
  const scope = {
    userId: request.scope.userId,
    workspaceId: request.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
    workbench: 'ic' as const,
  }
  const found = await readableCount(ids, async (entryId) => {
    return (await deps.personalAssets!.entry(scope, entryId)) !== null
  })
  return {
    id: 'target_personal_assets',
    status: found === ids.length ? 'passed' : 'failed',
    expected: ids.length,
    actual: found,
    detail: 'created or reused personal asset targets readable for the owning user',
  }
}

export async function targetChecks(input: {
  readonly mappings: readonly MigrationMappingReport[]
  readonly units: readonly MigrationUnitReport[]
  readonly request: MigrationRequest
  readonly deps: MigrationDeps
  readonly artifacts: ArtifactStore
}): Promise<MigrationCheckReport[]> {
  const { mappings, request, deps, artifacts } = input
  const checks: (MigrationCheckReport | null)[] = [
    icOwnerCheck(input.units, deps),
    await checkCanvas(mappings, request, deps),
    await checkPrompts(mappings, request, deps),
    rejectLegacyWorkflows(mappings),
    await checkBooks(mappings, request, deps),
    await checkJmLibraries(mappings, request, deps),
    await checkPersonalAssets(mappings, request, deps),
    ...(await verifyProjectTargets(input)),
    ...(await verifyCyStudioImports({ deps, scope: request.scope, mappings, artifacts })),
  ]
  return checks.filter((check): check is MigrationCheckReport => check !== null)
}
