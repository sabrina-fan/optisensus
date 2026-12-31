import { runAdapter } from '../adapter.mts'
import type { JmOperationDeps, JmProjectContext } from '../../../apps/api/src/jm/ops-shared.ts'
import type {
  JmAuthorization,
  JmLibraryRecord,
  JmLibraryAssetRecord,
  JmLibraryStatus,
  JmMediaRole,
  JmPurpose,
  JmTaskRecord,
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
const { activeLibrary } = await import('../../../apps/api/src/jm/ops-shared.ts')
const { applyLibraryCore } = await import('../../../apps/api/src/jm/task.ops.ts')
type Input = JmAuthorization & { purpose: JmPurpose; status: JmLibraryStatus; roles: JmMediaRole[] }

const { taskEditOperations } = await import('../../../apps/api/src/jm-store-task-crud.ts')
type Client = Parameters<typeof taskEditOperations>[0]
type Tx = Parameters<Parameters<Client['$transaction']>[0]>[0]
type Row = Record<string, unknown>
const createdAt = new Date('2025-12-31T00:00:00Z')

function initialTask() {
  return {
    ...context.scope,
    id: 'task',
    name: '合成任务',
    kind: 'narration',
    script: '播报',
    scene: '花园',
    speed: 1,
    budget: 300,
    spent: 0,
    segments: [],
    modelParameters: {},
    createdByUserId: context.userId,
    createdAt,
    updatedAt: createdAt,
    version: 3,
  }
}

function databaseFixture() {
  const dbNull = Object.freeze({})
  const task = initialTask()
  let expectedVersion: unknown
  const copies: Row[] = []
  const outbox = new Set<unknown>()
  const jmHoldOutbox = fixture<Tx['jmHoldOutbox']>({
    findFirst: async () => null,
    create: async ({ data }) => {
      outbox.add(data.id)
      return data
    },
    updateMany: async () => ({ count: outbox.size }),
    deleteMany: async () => {
      const count = outbox.size
      outbox.clear()
      return { count }
    },
  })
  const tx = fixture<Tx>({
    $queryRaw: async <T,>() => [] as T,
    jmHoldOutbox,
    jmTask: fixture<Tx['jmTask']>({
      findFirst: async () => task,
      updateMany: async ({ where, data }) => {
        expectedVersion = where.version
        if (where.id !== task.id || expectedVersion !== task.version) return { count: 0 }
        // Prisma 的 DbNull 写入后读取为 null，保留其他 JSON 对象的原值。
        const row = Object.fromEntries(
          Object.entries(data).map(([key, value]) => [key, value === dbNull ? null : value]),
        )
        Object.assign(task, row, { version: task.version + 1 })
        return { count: 1 }
      },
    }),
    jmLibrary: fixture<Tx['jmLibrary']>({
      findUnique: async () => ({ ...context.scope, id: 'pair', status: 'active', assetRevision: 2 }),
    }),
    jmTaskMedia: fixture<Tx['jmTaskMedia']>({
      findMany: async () => [...copies],
      create: async ({ data }) => {
        copies.push(data)
        return data
      },
    }),
  })
  const client = fixture<Client>({ jmHoldOutbox, $transaction: async (run) => run(tx) })
  return { operations: taskEditOperations(client, dbNull), version: () => expectedVersion }
}

function scenario({ purpose, status, roles, ...authorization }: Input, holds: string[], writes: unknown[]) {
  const { operations, version } = databaseFixture()
  const versions = { person: 'face-v1', voice: 'voice-v2' }
  return fixture<JmOperationDeps>({
    now: () => new Date('2025-12-31T23:59:59Z'),
    platform: fixture<JmOperationDeps['platform']>({
      acquireHold: async (_caller: unknown, version: string) => {
        holds.push(version)
      },
    }),
    store: fixture<JmOperationDeps['store']>({
      libraryById: async () =>
        fixture<JmLibraryRecord>({
          id: 'pair',
          name: '合成组合',
          status,
          purpose,
          authorization,
          assetRevision: 2,
        }),
      assetsForLibraries: async () =>
        roles.map((role) =>
          fixture<JmLibraryAssetRecord>({
            role,
            platformVersionId: versions[role],
            fileName: role === 'person' ? 'test.png' : 'test.wav',
            contentType: role === 'person' ? 'image/png' : 'audio/wav',
            byteSize: 64,
            sha256: '1'.repeat(64),
          }),
        ),
      taskMediaFor: async () => [],
      pendingOutbox: async () => [],
      applyLibraryToTask: async (input) => {
        const result = await operations.applyLibraryToTask(input)
        writes.push({
          taskId: result.task.id,
          expectedTaskVersion: version(),
          libraryId: result.task.libraryId,
          libraryRevision: result.media[0]?.sourceLibraryRevision,
          media: result.media.map((item) => [item.role, item.platformVersionId]),
        })
        return result
      },
    }),
  })
}

await runAdapter(async (input: Input) => {
  const holds: string[] = []
  const writes: unknown[] = []
  const task = fixture<JmTaskRecord>({ id: 'task', kind: 'narration', version: 3, spent: 0, segments: [] })
  const deps = scenario(input, holds, writes)
  try {
    const library = await activeLibrary(deps.store, 'pair', context.scope)
    await applyLibraryCore(deps, context, task, library)
    return { holds, writes }
  } catch (error) {
    if (
      error instanceof JmError &&
      [
        'JM_LIBRARY_DELETED',
        'JM_PURPOSE_MISMATCH',
        'JM_AUTHORIZATION_DENIED',
        'JM_AUTHORIZATION_EXPIRED',
        'JM_LIBRARY_NOT_READY',
      ].includes(error.code)
    )
      return { error: error.code, holds, writes }
    throw error
  }
})
