import { Inject, Injectable } from '@nestjs/common'
import { AccessError, type AccessResult } from '../access-policy.ts'
import { isTerminalTaskStatus } from '../task-records.ts'
import { TaskService, type TaskRoute } from '../task.service.ts'
import { isRecord } from './types.ts'

export type TaskSnapshot = {
  readonly id: string | null
  readonly status: string
  readonly output: unknown
  readonly error: unknown
  readonly progress: number
  readonly executionId: string | null
}

function taskSnapshotOf(result: AccessResult): TaskSnapshot {
  const body = result.body
  const task = isRecord(body) ? body.task : undefined
  if (!isRecord(task) || typeof task.id !== 'string' || typeof task.status !== 'string') {
    throw new Error('任务响应缺少任务对象')
  }
  return {
    id: task.id,
    status: task.status,
    output: task.output ?? null,
    error: task.error ?? null,
    progress: typeof task.progress === 'number' ? task.progress : 0,
    executionId: typeof task.executionId === 'string' ? task.executionId : null,
  }
}

function failureSnapshot(error: unknown, fallbackCode: string): TaskSnapshot {
  const code = error instanceof AccessError ? error.code : fallbackCode
  const message = error instanceof AccessError ? error.message : '任务调度失败'
  return {
    id: null,
    status: 'failed',
    output: null,
    error: { code, message },
    progress: 0,
    executionId: null,
  }
}

@Injectable()
export class WorkflowTaskRunner {
  constructor(@Inject(TaskService) private readonly tasks: TaskService) {}

  async start(input: { readonly route: TaskRoute; readonly body: unknown }): Promise<TaskSnapshot> {
    try {
      const created = taskSnapshotOf(await this.tasks.createTask(input.route, input.body))
      if (created.id === null || isTerminalTaskStatus(created.status)) return created
      return taskSnapshotOf(await this.tasks.reconcileTask(input.route, created.id))
    } catch (error) {
      return failureSnapshot(error, 'TASK_START_FAILED')
    }
  }

  async refresh(input: { readonly route: TaskRoute; readonly taskId: string }): Promise<TaskSnapshot> {
    try {
      return taskSnapshotOf(await this.tasks.reconcileTask(input.route, input.taskId))
    } catch (error) {
      return failureSnapshot(error, 'TASK_REFRESH_FAILED')
    }
  }
}
