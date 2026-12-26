import { runAdapter } from '../adapter.mts'
import type { JmOperationDeps, JmProjectContext } from '../../../apps/api/src/jm/ops-shared.ts'
import type { ModelCapabilityView } from '../../../apps/api/src/mp-005-views.ts'
import type {
  JmMediaRole,
  JmTaskRecord,
  JmTaskMediaRecord,
  JmLibraryRecord,
} from '../../../apps/api/src/jm/types.ts'
// 仅提供本场景的外部端口，调用未配置的方法会直接失败。
function fixture<T>(fields: Partial<T>): T {
  return fields as T
}

const { JmError } = await import('../../../apps/api/src/jm/errors.ts')
const context: JmProjectContext = {
  userId: 'author',
  scope: { workspaceId: 'space', ownerNamespace: 'team', workbench: 'jm', projectId: 'garden' },
}
const { listJmModels, checkGenerationReady } = await import('../../../apps/api/src/jm/model.ops.ts')
type Input = Pick<
  ModelCapabilityView,
  'authorization' | 'available' | 'unavailableReason' | 'configVersion'
> & { op: 'list' | 'check'; media?: [JmMediaRole, string][] }

type State = Omit<Input, 'op' | 'media'>
function modelFixtures(state: State) {
  const now = () => new Date('2026-01-01T00:00:00Z')
  const profile = {
    profileKey: 'film',
    purpose: 'video.generate',
    displayName: '合成模型',
    provider: 'fixture',
    modelId: 'v',
    capabilities: ['video.generate'],
    parameters: {},
    rateLimit: null,
    credentialAlias: 'private-marker',
    ...state,
  }
  const account = {
    model: 'v',
    unit: 'provider_fee_micros' as const,
    id: 'budget',
    workspaceId: 'space',
    workbench: 'jm',
    userId: 'author',
    createdAt: now(),
    limitAmount: 300,
    reservedAmount: 40,
    settledAmount: 90,
    reversedAmount: 10,
    version: 2,
    updatedAt: now(),
    ownerNamespace: 'team',
  }
  return { now, profile, account }
}

function modelPorts(state: State) {
  const { now, profile, account } = modelFixtures(state)
  let caller: unknown
  let scope: unknown
  const deps = fixture<JmOperationDeps>({
    now,
    models: fixture<JmOperationDeps['models']>({
      listCapabilities: async (actor: unknown) => {
        caller = actor
        return [profile]
      },
    }),
    budget: async () =>
      fixture<Awaited<ReturnType<JmOperationDeps['budget']>>>({
        budgetSummary: async (query: unknown) => {
          scope = query
          return { accounts: [account], reservations: [], ledgerEntries: [] }
        },
      }),
    store: fixture<JmOperationDeps['store']>({
      libraryById: async () =>
        fixture<JmLibraryRecord>({
          status: 'active',
          purpose: 'narration',
          authorization: { allowedProjects: ['garden'], externalTransmission: true, validUntil: null },
        }),
    }),
  })
  return { deps, recorded: () => ({ caller, scope }) }
}

await runAdapter(
  async ({
    op,
    media: copies = [
      ['person', 'pair'],
      ['voice', 'pair'],
    ],
    ...state
  }: Input) => {
    const { deps, recorded } = modelPorts(state)
    if (op === 'list') {
      const result = await listJmModels(deps, context)
      return { ...recorded(), result }
    }
    const task = fixture<JmTaskRecord>({
      id: 'task',
      kind: 'narration',
      script: '晨间播报',
      libraryId: 'pair',
      materialRevision: 'r1',
      modelProfileKey: 'film',
      modelConfigVersion: 7,
      modelParameters: {},
      segments: [],
    })
    const media = copies.map(([role, sourceLibraryId]) =>
      fixture<JmTaskMediaRecord>({ role, sourceLibraryId, taskId: 'task' }),
    )
    try {
      return await checkGenerationReady(deps, context, task, media)
    } catch (error) {
      if (
        error instanceof JmError &&
        [
          'JM_MATERIAL_REQUIRED',
          'JM_MATERIAL_UNAVAILABLE',
          'JM_AUTHORIZATION_REVOKED',
          'JM_AUTHORIZATION_EXPIRED',
          'JM_MODEL_DISABLED',
          'JM_MODEL_CONFIG_CHANGED',
        ].includes(error.code)
      )
        return { error: error.code }
      throw error
    }
  },
)
