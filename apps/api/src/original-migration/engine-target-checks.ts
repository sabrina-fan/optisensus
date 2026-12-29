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
import { deterministicId, sha256 } from './util.ts'

type CreatedMappings = readonly MigrationMappingReport[]

function created(mappings: CreatedMappings, kind: string): CreatedMappings {
  return mappings.filter((mapping) => mapping.status === 'created' && mapping.targetKind === kind)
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
  mappings: CreatedMappings,
  request: MigrationRequest,
  deps: MigrationDeps,
): Promise<MigrationCheckReport | null> {
  const items = created(mappings, 'canvas_project')
  if (items.length === 0) return null
  if (deps.canvas === undefined)
    return unavailable('target_canvas_projects', items.length, 'canvas verification store unavailable')
  const scope = {
    workspaceId: request.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
    workbench: 'ic' as const,
  }
  const found = await readableCount(
    items.map((item) => item.targetId),
    async (projectId) => {
      await deps.canvas!.open({ scope, projectId })
      return true
    },
  )
  return {
    id: 'target_canvas_projects',
    status: found === items.length ? 'passed' : 'failed',
    expected: items.length,
    actual: found,
    detail: 'created canvas targets readable',
  }
}

async function checkPrompts(
  mappings: CreatedMappings,
  request: MigrationRequest,
  deps: MigrationDeps,
): Promise<MigrationCheckReport | null> {
  const items = created(mappings, 'prompt')
  if (items.length === 0) return null
  if (deps.prompts === undefined)
    return unavailable('target_prompts', items.length, 'prompt verification store unavailable')
  const scope = {
    workspaceId: request.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
    workbench: 'ic' as const,
    canManage: true,
  }
  const found = await readableCount(
    items.map((item) => item.targetId),
    async (promptId) => {
      await deps.prompts!.getPrompt({ scope, promptId })
      return true
    },
  )
  return {
    id: 'target_prompts',
    status: found === items.length ? 'passed' : 'failed',
    expected: items.length,
    actual: found,
    detail: 'created prompt targets readable',
  }
}

async function checkWorkflows(
  mappings: CreatedMappings,
  request: MigrationRequest,
  deps: MigrationDeps,
): Promise<MigrationCheckReport | null> {
  const items = created(mappings, 'workflow')
  if (items.length === 0) return null
  if (deps.workflows === undefined)
    return unavailable('target_workflows', items.length, 'workflow verification store unavailable')
  const scope = {
    workspaceId: request.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
    projectId: deterministicId('prj', sha256('ic-workflows'), 20),
    workbench: 'ic',
  }
  const found = await readableCount(
    items.map((item) => item.targetId),
    async (workflowId) => {
      return (await deps.workflows!.findWorkflow(scope, workflowId)) !== null
    },
  )
  return {
    id: 'target_workflows',
    status: found === items.length ? 'passed' : 'failed',
    expected: items.length,
    actual: found,
    detail: 'created workflow targets readable',
  }
}

async function checkBooks(
  mappings: CreatedMappings,
  request: MigrationRequest,
  deps: MigrationDeps,
): Promise<MigrationCheckReport | null> {
  const items = created(mappings, 'book')
  if (items.length === 0) return null
  if (deps.books === undefined)
    return unavailable('target_books', items.length, 'book verification store unavailable')
  const scope = {
    workspaceId: request.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(request.scope, 'cy'),
    workbench: 'cy' as const,
  }
  const found = await readableCount(
    items.map((item) => item.targetId),
    async (bookId) => {
      return (await deps.books!.detail(scope, bookId)) !== null
    },
  )
  return {
    id: 'target_books',
    status: found === items.length ? 'passed' : 'failed',
    expected: items.length,
    actual: found,
    detail: 'created book targets readable',
  }
}

async function checkJmLibraries(
  mappings: CreatedMappings,
  request: MigrationRequest,
  deps: MigrationDeps,
): Promise<MigrationCheckReport | null> {
  const items = created(mappings, 'jm_library')
  if (items.length === 0) return null
  if (deps.jm === undefined)
    return unavailable('target_jm_libraries', items.length, 'JM verification store unavailable')
  const scope = {
    workspaceId: request.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(request.scope, 'jm'),
    workbench: 'jm' as const,
  }
  const found = await readableCount(
    items.map((item) => item.targetId),
    async (targetId) => {
      return (await deps.jm!.libraryById(targetId, scope)) !== null
    },
  )
  return {
    id: 'target_jm_libraries',
    status: found === items.length ? 'passed' : 'failed',
    expected: items.length,
    actual: found,
    detail: 'created JM library targets readable',
  }
}

async function checkPersonalAssets(
  mappings: CreatedMappings,
  request: MigrationRequest,
  deps: MigrationDeps,
): Promise<MigrationCheckReport | null> {
  const items = created(mappings, 'personal_asset')
  if (items.length === 0) return null
  if (deps.personalAssets === undefined)
    return unavailable(
      'target_personal_assets',
      items.length,
      'personal asset verification store unavailable',
    )
  const scope = {
    userId: request.scope.userId,
    workspaceId: request.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
    workbench: 'ic' as const,
  }
  const found = await readableCount(
    items.map((item) => item.targetId),
    async (entryId) => {
      return (await deps.personalAssets!.entry(scope, entryId)) !== null
    },
  )
  return {
    id: 'target_personal_assets',
    status: found === items.length ? 'passed' : 'failed',
    expected: items.length,
    actual: found,
    detail: 'created personal asset targets readable for the owning user',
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
    await checkWorkflows(mappings, request, deps),
    await checkBooks(mappings, request, deps),
    await checkJmLibraries(mappings, request, deps),
    await checkPersonalAssets(mappings, request, deps),
    ...(await verifyProjectTargets(input)),
    ...(await verifyCyStudioImports({ deps, scope: request.scope, mappings, artifacts })),
  ]
  return checks.filter((check): check is MigrationCheckReport => check !== null)
}
