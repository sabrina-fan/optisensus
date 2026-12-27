import { runAdapter } from '../adapter.mts'
import type { JmOperationDeps, JmProjectContext } from '../../../apps/api/src/jm/ops-shared.ts'
import type { JmTaskRecord } from '../../../apps/api/src/jm/types.ts'
import type { JmTaskGenerationTx } from '../../../apps/api/src/jm-store-generation-types.ts'
import type { ModelInvocationView } from '../../../apps/api/src/mp-005-views.ts'
import type { PlatformCaller } from '../../../apps/api/src/platform-assets.client.ts'
const { recoverTaskGenerations } = await import('../../../apps/api/src/jm/generation-reconcile.ts')
const { submitGeneration } = await import('../../../apps/api/src/jm/generation-submit.ts')
const { hydrateLegacyGenerationTask } = await import('../../../apps/api/src/jm/generation-hydration.ts')
const { JmError } = await import('../../../apps/api/src/jm/errors.ts')

type Input = {
  task: JmTaskRecord
  context: JmProjectContext
  invocation: ModelInvocationView
  request: Parameters<typeof submitGeneration>[3]
}
await runAdapter(async (input: Input) => {
  let task = hydrateLegacyGenerationTask(input.task)
  const queries: string[][] = []
  const writes: unknown[] = []
  let submissions = 0
  const read = (method: string) => async (caller: PlatformCaller, key: string) => {
    queries.push([method, caller.actorId, caller.ownerNamespace, key])
    return input.invocation
  }
  const store: Pick<JmOperationDeps['store'], 'taskById' | 'withTaskGenerationLock'> = {
    taskById: async (id) => (id === task.id ? task : null),
    withTaskGenerationLock: async (_id, scope, run) => {
      const tx: Pick<JmTaskGenerationTx, 'readTask' | 'saveGenerationState'> = {
        readTask: async () => task,
        saveGenerationState: async (state) => {
          task = { ...task, generationState: state }
          for (const { invocationId, providerRequestId, status, errorCode } of state.records)
            writes.push({ projectId: scope.projectId, invocationId, providerRequestId, status, errorCode })
          return task
        },
      }
      return run(tx as JmTaskGenerationTx)
    },
  }
  const deps: {
    store: Partial<JmOperationDeps['store']>
    models: Partial<JmOperationDeps['models']>
    now: () => Date
  } = {
    store,
    now: () => new Date('2026-01-02T00:00:00Z'),
    models: {
      lookupInvocation: read('lookup'),
      getInvocation: read('get'),
      submitInvocation: async () => {
        submissions++
        throw new Error('离线恢复意外触发生成提交')
      },
    },
  }
  const ports = deps as JmOperationDeps
  await recoverTaskGenerations(ports, task)
  await recoverTaskGenerations(ports, task)
  let blocked = null
  try {
    await submitGeneration(ports, input.context, task.id, input.request)
  } catch (error) {
    if (
      !(error instanceof JmError) ||
      !['JM_GENERATION_IN_PROGRESS', 'JM_GENERATION_STOPPED'].includes(error.code)
    )
      throw error
    blocked = error.code
  }
  return { queries, writes, submissions, blocked }
})
