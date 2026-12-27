import type { TaskBody, TaskEvent, TaskHarness, TaskScenario, TaskView } from './tasks-http-harness.mts'
import { taskOf } from './tasks-http-harness.mts'
import {
  readTaskWorkerState,
  type TaskWorkerProbe,
} from '../../../../infrastructure/database/support/worker-probe.mts'
import { waitFor } from './worker-process.mts'
import { deferred } from './worker-platform-proxy.mts'

export async function beginHeldSubmit(h: TaskHarness, sc: TaskScenario, taskId: string) {
  const arrived = deferred()
  const held = deferred()
  h.simulator.holdNextSubmitBeforePersist(() => {
    arrived.resolve()
    return held.promise
  })
  const request = h.postAction(sc, taskId, 'reconcile')
  await arrived.promise
  return { request, release: held.resolve }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms))
}

export async function taskState(h: TaskHarness, sc: TaskScenario, taskId: string): Promise<TaskView> {
  return taskOf(await h.getTask(sc, taskId), 200)
}

export async function waitTask(
  h: TaskHarness,
  sc: TaskScenario,
  taskId: string,
  predicate: (task: TaskView) => boolean,
  label: string,
): Promise<TaskView> {
  return waitFor(
    async () => {
      const task = await taskState(h, sc, taskId)
      return predicate(task) ? task : undefined
    },
    { label, timeoutMs: 15_000 },
  )
}

export function eventTypes(events: readonly TaskEvent[]): string[] {
  return events.map((event) => event.type)
}

export function countEvents(events: readonly TaskEvent[], type: string): number {
  return events.filter((event) => event.type === type).length
}

export function lookupKey(
  h: TaskHarness,
  sc: TaskScenario,
  intentKey: string,
): ReturnType<TaskHarness['simulator']['lookupByKey']> {
  return h.simulator.lookupByKey(
    {
      clientId: 'client-synthetic',
      environment: 'test',
      tenantId: 'tenant-synthetic',
      ownerNamespace: sc.group.namespace,
    },
    intentKey,
  )
}

export async function waitDispatching(
  h: TaskHarness,
  taskId: string,
  label: string,
): Promise<TaskWorkerProbe> {
  return waitFor(
    async () => {
      const state = await readTaskWorkerState(h.adminUrl, taskId)
      return state.status === 'dispatching' && state.localAttempts === 1 ? state : undefined
    },
    { label, timeoutMs: 10_000, intervalMs: 20 },
  )
}

export function submissionsFor(h: TaskHarness, body: TaskBody): number {
  return h.simulator.submissionsFor(body.intentKey).length
}
