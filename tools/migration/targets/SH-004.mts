import { runAdapter } from '../adapter.mts'
import { access, statusOf, type Bench } from '../workbench-fixture.mts'
import { workbenchRole, type SampleRole } from '../sample-role.mts'
import type { ObservabilityRecorder } from '../../../apps/api/src/observability-recorder.ts'
import type { PlatformGatewayService } from '../../../apps/api/src/platform-gateway.service.ts'
import type { AccessStore } from '../../../apps/api/src/access-store.ts'

const { ModelConfigService } = await import('../../../apps/api/src/model-config.service.ts')
const { ModelSelectionService } = await import('../../../apps/api/src/model-selection.service.ts')
const { parseCapabilitiesResponse } = await import('../../../apps/api/src/mp-005-views.ts')
const { AuthError } = await import('../../../infrastructure/database/src/index.mts')

type Input = { workbench: Bench; role: SampleRole } & (
  | { catalog: true }
  | ({ purpose: string; parameters: Record<string, unknown> } & (
      | { available: boolean }
      | { envelope: unknown }
    ))
)
await runAdapter(async (input: Input) => {
  const { workbench, role } = input
  const route = { workbench, workspaceId: 'ws', cookieHeader: 'synthetic' }
  const writes: unknown[][] = []
  const audit: unknown[][] = []
  const { service, identity, database } = access(workbenchRole(role), [], {
    upsertModelSelection(row: Parameters<AccessStore['upsertModelSelection']>[0]) {
      writes.push([row.ownerNamespace, row.purpose, row.profileKey, JSON.parse(row.defaultParametersJson)])
      return row
    },
  })
  const recorder = {
    record(entry: Parameters<ObservabilityRecorder['record']>[0]) {
      audit.push([entry.scope.ownerNamespace, entry.errorCode])
    },
  } as unknown as ObservabilityRecorder
  if ('catalog' in input) {
    Object.assign(identity, {
      requirePlatformAdminSession() {
        throw new AuthError('SESSION_REQUIRED', '无平台会话')
      },
    })
    const admin = new ModelConfigService(service, identity, recorder)
    const status = await statusOf(admin.publishProfile(route, route, 'shared', {}), [
      'PLATFORM_ADMIN_FORBIDDEN',
    ])
    return { status, audit }
  }
  const { purpose, parameters } = input
  const requests: unknown[][] = []
  const profiles =
    'envelope' in input
      ? parseCapabilitiesResponse(input.envelope)
      : [
          {
            profileKey: 'shared',
            purpose,
            available: input.available,
            unavailableReason: input.available ? null : 'MODEL_AUTHORIZATION_REVOKED',
            parameters: { count: { type: 'integer', required: false, min: 1, max: 3 } },
          },
        ]
  if (!profiles) throw new Error('能力响应无效')
  const gateway = {
    listCapabilities(...[scope, , query]: Parameters<PlatformGatewayService['listCapabilities']>) {
      requests.push([scope.workbench, scope.ownerNamespace, query.purpose])
      return profiles
    },
  } as unknown as PlatformGatewayService
  const selections = new ModelSelectionService(service, gateway, database, recorder)
  const status = await statusOf(
    selections.upsertSelection(route, purpose, { profileKey: 'shared', defaultParameters: parameters }),
    ['INVALID_INPUT', 'ROLE_FORBIDDEN', 'MODEL_AUTHORIZATION_REVOKED', 'MODEL_INVALID_PARAMETERS'],
  )
  return 'envelope' in input ? { status, writes, requests, profiles } : { status, writes }
})
