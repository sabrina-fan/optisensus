import type { MigrationDeps } from './adapter-types.ts'
import {
  ownerNamespaceFor,
  type MigrationCheckReport,
  type MigrationMappingReport,
  type MigrationRequest,
  type MigrationUnitReport,
} from './types.ts'
import { digestJson } from './util.ts'

type Input = {
  readonly deps: MigrationDeps
  readonly request: MigrationRequest
  readonly units: readonly MigrationUnitReport[]
  readonly mappings: readonly MigrationMappingReport[]
}

type Target = {
  readonly id: string
  readonly projectId: string
  readonly unit: MigrationUnitReport
}

async function readTask({ request, deps }: Input, target: Target) {
  const { workspaceId, userId } = request.scope
  const ownerNamespace = ownerNamespaceFor(request.scope, 'jm')
  const task = await deps.jm?.taskById(target.id, {
    workspaceId,
    ownerNamespace,
    workbench: 'jm',
    projectId: target.projectId,
  })
  return (
    task?.id === target.id &&
    task.workspaceId === workspaceId &&
    task.ownerNamespace === ownerNamespace &&
    task.workbench === 'jm' &&
    task.projectId === target.projectId &&
    task.createdByUserId === userId &&
    !task.deletedAt
  )
}

async function readCopy({ request, deps }: Input, target: Target) {
  const store = deps.scriptVideo
  if (!store) return false
  const scope = {
    workspaceId: request.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
    workbench: 'ic' as const,
    projectId: target.projectId,
    ownerUserId: request.scope.userId,
  }
  const copy = await store.findCopy(scope, target.id)
  if (!copy || copy.id !== target.id || copy.requestHash !== target.unit.sourceDigest) return false
  const version = await store.findVersion(scope, target.id, 1)
  return (
    version?.copyId === target.id &&
    version.version === 1 &&
    version.createdByUserId === scope.ownerUserId &&
    version.snapshotDigest === digestJson(version.snapshot)
  )
}

const routes = [
  { kind: 'jm-task', workbench: 'jm', target: 'jm_task', check: 'target_jm_tasks', read: readTask },
  {
    kind: 'script-video',
    workbench: 'ic',
    target: 'script_video_copy',
    check: 'target_script_video_copies',
    read: readCopy,
  },
] as const

type Route = (typeof routes)[number]

function boundTarget(input: Input, route: Route, unit: MigrationUnitReport): Target | null {
  const bindings = (input.request.projectMappings ?? []).filter(
    (m) => m.workbench === route.workbench && m.sourceKind === unit.kind && m.sourceProjectId === unit.id,
  )
  const binding = bindings[0]
  if (bindings.length !== 1 || !binding) return null
  if (binding.sourceDigest !== undefined && binding.sourceDigest !== unit.sourceDigest) return null
  const targets = unit.targets.filter(
    (t) => t.kind === route.target && (t.status === 'created' || t.status === 'reused'),
  )
  const id = targets[0]?.id
  if (!id || targets.length !== 1) return null
  const recorded = input.mappings.some(
    (m) =>
      m.sourceKind === unit.kind &&
      m.targetKind === route.target &&
      m.targetId === id &&
      (m.status === 'created' || m.status === 'reused'),
  )
  return recorded ? { id, projectId: binding.projectId, unit } : null
}

function needsProjectCheck(input: Input, route: Route, units: MigrationUnitReport[]) {
  return (
    input.deps.access !== undefined ||
    input.request.projectMappings?.some((m) => m.sourceKind === route.kind) ||
    units.some((u) => u.reasonCodes.includes('PROJECT_MAPPING_MISSING'))
  )
}

export async function verifyProjectTargets(input: Input): Promise<MigrationCheckReport[]> {
  const checks: MigrationCheckReport[] = []
  for (const route of routes) {
    const units = input.units.filter((u) => u.kind === route.kind)
    if (!units.length || !needsProjectCheck(input, route, units)) continue
    let actual = 0
    for (const unit of units) {
      const target = boundTarget(input, route, unit)
      if (target && (await route.read(input, target).catch(() => false))) actual++
    }
    checks.push({
      id: route.check,
      status: actual === units.length ? 'passed' : 'failed',
      expected: units.length,
      actual,
      detail: 'authorized project and migrated content read back for each source unit',
    })
  }
  return checks
}
