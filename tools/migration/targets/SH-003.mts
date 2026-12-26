import { runAdapter } from '../adapter.mts'
import { access, namespaces, type Bench } from '../workbench-fixture.mts'
import type { TaskRecord, TaskScope } from '../../../apps/api/src/task-records.ts'
import type { TaskRuntime } from '../../../apps/api/src/task-service-shared.ts'
import type { TaskDatabaseService } from '../../../apps/api/src/task-database.service.ts'
import type { ObservabilityRecorder } from '../../../apps/api/src/observability-recorder.ts'
const { syncExecution } = await import('../../../apps/api/src/task-execution.ts')
const { performCancel } = await import('../../../apps/api/src/task-cancel.ts')
const { TaskService } = await import('../../../apps/api/src/task.service.ts')

type Input = { workbench: Bench; taskKind: string; status: string } & (
  | { cancel: number }
  | { progress: number; reports: [number, number][] }
)
const now = new Date('2026-12-01T00:00:00Z')
function syntheticTask(input: Input) {
  const { workbench, taskKind, status } = input
  const scope = { workbench, ownerNamespace: namespaces[workbench], workspaceId: 'ws', projectId: 'p' }
  const task = {
    ...scope,
    id: 'job',
    taskKind,
    status,
    version: 1,
    progress: 'progress' in input ? input.progress : 0,
    executionId: 'cancel' in input ? null : 'exec',
    lastPlatformSeq: 1,
    localAttempts: 'cancel' in input ? 0 : 1,
    submissionUnknown: false,
    cancelState: null,
    cancelRequested: false,
    terminalAt: status === 'succeeded' ? now : null,
  } as TaskRecord
  const submit = { id: 'send', status: 'pending' }
  const release: string[] = []
  const history = [{ seq: 1, type: 'task.created', createdAt: now }]
  const tx = {
    claimTask: (id: string, version: number, data: object) =>
      id === task.id && version === task.version ? Object.assign(task, data, { version: version + 1 }) : null,
    findOutbox: (id: string, op: string) => (id === task.id && op === 'submit' ? submit : null),
    updateOutbox: (id: string, data: object) => {
      if (id === submit.id) Object.assign(submit, data)
    },
    releaseBudget: (id: string) => {
      release.push(id)
      return []
    },
    insertEvent: (target: TaskScope, id: string, type: string) => {
      if (id !== task.id || target.ownerNamespace !== scope.ownerNamespace) throw new Error('事件归属不符')
      history.push({ seq: history.length + 1, type, createdAt: now })
    },
  }
  const store = {
    transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    findTask: (target: TaskScope, id: string) =>
      target.ownerNamespace === scope.ownerNamespace && id === task.id ? task : null,
    listEvents: (_scope: TaskScope, _id: string, after: number) =>
      history.filter((event) => event.seq > after),
  }
  const gateway = {
    get: () => ({
      kind: 'found',
      execution: { executionId: 'exec', status: 'running', progress: 10, usageId: null },
    }),
    events: () => ({
      kind: 'events',
      events:
        'reports' in input
          ? input.reports.map(([seq, progress]) => ({ seq, type: 'progress', payload: { progress } }))
          : [],
    }),
  }
  const runtime = { scope, store, gateway } as unknown as TaskRuntime
  return { scope, store, submit, task, runtime, release }
}
await runAdapter(async (input: Input) => {
  const { scope, store, submit, task, runtime, release } = syntheticTask(input)
  if ('cancel' in input) {
    for (let i = 0; i < input.cancel; i++) await performCancel(runtime, task, now)
  } else await syncExecution(runtime, task, now)

  // 从已读的创建事件后重连，读业务接口返回的状态和增量事件。
  const { service, identity } = access('member', [{ ...scope, id: 'p', version: 1 }])
  const tasks = new TaskService(
    service,
    { store: () => store } as unknown as TaskDatabaseService,
    identity,
    {} as ObservabilityRecorder,
  )
  const result = await tasks.listEvents({ ...scope, cookieHeader: undefined }, task.id, {}, '1')
  const body = result.body as { task: { status: string; progress: number }; events: { type: string }[] }
  const common = { status: body.task.status, events: body.events.map((event) => event.type) }
  return 'cancel' in input
    ? {
        ...common,
        cancelState: task.cancelState,
        requested: task.cancelRequested,
        submit: submit.status,
        release,
      }
    : { ...common, progress: body.task.progress }
})
