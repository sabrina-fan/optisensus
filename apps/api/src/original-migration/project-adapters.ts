import { canWriteRole } from '../access-policy.ts'
import { forOpening } from '../access-records.ts'
import type { Adapter, AdapterContext, MigrationImportsStore } from './adapter-types.ts'
import { rejectedResult } from './adapter-util.ts'
import { createCyStudioAdapter } from './cy-studio-adapter.ts'
import { createIcProjectAdapters } from './ic-project-adapter.ts'
import {
  runCyJobAdapter,
  runCyStudioProjectAdapter,
  runPopostZipAdapter,
  runRemakeZipAdapter,
  runStandaloneMediaAdapter,
} from './legacy-adapter.ts'
import { ownerNamespaceFor } from './types.ts'

type IcStores = Parameters<typeof createIcProjectAdapters>[0]
type Stores = Pick<IcStores, 'access' | 'popost'> & {
  imports: MigrationImportsStore & Pick<IcStores, 'bundles'>
}
type IcKind = keyof ReturnType<typeof createIcProjectAdapters>
type ProjectKind = IcKind | 'cy-studio-project' | 'cy-job'

async function canWriteCy({ access }: Stores, { scope }: AdapterContext) {
  const { workspaceId, userId } = scope
  const grant = await access.entitlementFor(workspaceId, 'cy')
  if (grant?.ownerNamespace !== ownerNamespaceFor(scope, 'cy')) return false
  const member = forOpening(await access.membershipFor(workspaceId, userId), grant)
  return member !== null && canWriteRole(member.role)
}

function bind(stores: Stores, kind: ProjectKind, legacy: Adapter): Adapter {
  const cy = kind === 'cy-studio-project' || kind === 'cy-job'
  const workbench = cy ? 'cy' : 'ic'
  return async (context) => {
    const { unit, projectMappings } = context
    if (unit.kind !== kind) return rejectedResult({ unit, reasonCodes: ['PROJECT_KIND_MISMATCH'] })
    const ids = new Set(
      projectMappings
        .filter((m) => m.sourceProjectId === unit.id && m.sourceKind === kind && m.workbench === workbench)
        .map((m) => m.projectId),
    )
    if (ids.size === 0) {
      const candidate = await legacy(context)
      return { ...candidate, reasonCodes: [...candidate.reasonCodes, 'PROJECT_MAPPING_MISSING'] }
    }
    const [projectId] = ids
    if (ids.size !== 1 || !projectId?.trim())
      return rejectedResult({ unit, reasonCodes: ['PROJECT_MAPPING_INVALID'] })
    const { access, imports, popost } = stores
    if (cy) {
      if (!(await canWriteCy(stores, context)))
        return rejectedResult({ unit, reasonCodes: ['CY_WRITE_DENIED'] })
      return createCyStudioAdapter({ access, imports, projectIdFor: () => projectId })(context)
    }
    const adapters = createIcProjectAdapters({ access, popost, bundles: imports.bundles, projectId })
    return adapters[kind](context)
  }
}

export function createProjectAdapters(stores: Stores) {
  return {
    'cy-studio-project': bind(stores, 'cy-studio-project', runCyStudioProjectAdapter),
    'cy-job': bind(stores, 'cy-job', runCyJobAdapter),
    'popost-zip': bind(stores, 'popost-zip', runPopostZipAdapter),
    'popost-media': bind(stores, 'popost-media', runStandaloneMediaAdapter),
    'remake-zip': bind(stores, 'remake-zip', runRemakeZipAdapter),
    'remake-media': bind(stores, 'remake-media', runStandaloneMediaAdapter),
  }
}
