import { Inject, Injectable } from '@nestjs/common'
import { WorkflowDatabaseService } from '../workflow-database.service.ts'
import type { WorkflowStore } from '../workflow-store.ts'
import type { WorkflowAdapter } from './adapters/contract.ts'
import { adapterForRun } from './adapters/registry.ts'
import { buildWorkflowTaskRequest, workflowTaskIntentKey } from './task-request.ts'
import { mediaSourceOf, parseWorkflowDefinition } from './workflow-definition.ts'
import { dependentIds, requireAcyclic } from './workflow-graph.ts'
import { resumeResetIds, runStatusOf, stringList } from './workflow-state.ts'
import { WorkflowTaskRunner, type TaskSnapshot } from './workflow-task-runner.ts'
import type { StepUpdateData } from './workflow-store-codec.ts'
import {
  WorkflowError,
  isRecord,
  type StepAttempt,
  type StepDecision,
  type WorkflowDefinition,
  type WorkflowRoute,
  type WorkflowRunRecord,
  type WorkflowScope,
  type WorkflowStepRecord,
  type WorkflowStepStatus,
} from './types.ts'

type RunContext = {
  readonly store: WorkflowStore
  readonly route: WorkflowRoute
  readonly scope: WorkflowScope
  readonly adapter: WorkflowAdapter
  readonly definition: WorkflowDefinition
  run: WorkflowRunRecord
  steps: WorkflowStepRecord[]
}

export type WorkflowRunResult = {
  readonly run: WorkflowRunRecord
  readonly steps: WorkflowStepRecord[]
  readonly definition: WorkflowDefinition
}

type Outcome = {
  readonly status: WorkflowStepStatus
  readonly output: unknown
  readonly error: unknown
}

function taskOutcome(snapshot: TaskSnapshot): Outcome {
  if (snapshot.status === 'succeeded') {
    return { status: 'succeeded', output: snapshot.output ?? null, error: null }
  }
  if (snapshot.status === 'authorization_blocked') {
    return {
      status: 'failed',
      output: null,
      error: snapshot.error ?? { code: 'AUTHORIZATION_EXPIRED', message: '媒体授权已失效，步骤无法继续' },
    }
  }
  if (snapshot.status === 'failed' || snapshot.status === 'cancelled') {
    const fallback = {
      code: snapshot.status === 'cancelled' ? 'TASK_CANCELLED' : 'TASK_FAILED',
      message: '任务执行失败',
    }
    return { status: 'failed', output: null, error: snapshot.error ?? fallback }
  }
  return { status: 'running', output: null, error: null }
}

function attemptsOf(value: unknown): StepAttempt[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is StepAttempt => isRecord(item) && typeof item.attempt === 'number')
}

function mergeAttempt(input: {
  readonly attempts: readonly StepAttempt[]
  readonly attemptNumber: number
  readonly snapshot: TaskSnapshot
  readonly outcome: Outcome
  readonly now: Date
}): StepAttempt[] {
  const { attempts, attemptNumber, snapshot, outcome, now } = input
  const index = attempts.findIndex((entry) => entry.attempt === attemptNumber)
  const previous = attempts[index]
  const next: StepAttempt = {
    attempt: attemptNumber,
    startedAt: previous?.startedAt ?? now.toISOString(),
    taskId: snapshot.id ?? previous?.taskId ?? null,
    status: outcome.status,
    taskStatus: snapshot.status,
    ...(outcome.status === 'succeeded' ? { output: outcome.output } : {}),
    ...(outcome.status === 'failed' ? { error: outcome.error } : {}),
    completedAt: outcome.status === 'running' ? null : now.toISOString(),
  }
  if (index < 0) return [...attempts, next]
  return attempts.map((entry, position) => (position === index ? next : entry))
}

function parseDecisionBody(body: unknown): 'approve' | 'reject' {
  if (!isRecord(body) || Object.keys(body).some((key) => key !== 'decision')) {
    throw new WorkflowError('INVALID_INPUT', '请求参数不合法')
  }
  if (body.decision !== 'approve' && body.decision !== 'reject') {
    throw new WorkflowError('INVALID_INPUT', '请求参数不合法')
  }
  return body.decision
}

function stateSnapshot(error: { code: string; message: string }): TaskSnapshot {
  return { id: null, status: 'failed', output: null, error, progress: 0, executionId: null }
}

@Injectable()
export class WorkflowAdvancer {
  constructor(
    @Inject(WorkflowDatabaseService) private readonly database: WorkflowDatabaseService,
    @Inject(WorkflowTaskRunner) private readonly runner: WorkflowTaskRunner,
  ) {}

  private findStep(ctx: RunContext, stepId: string): WorkflowStepRecord | undefined {
    return ctx.steps.find((step) => step.stepId === stepId)
  }

  private async updateStep(
    ctx: RunContext,
    stepId: string,
    data: StepUpdateData,
    now: Date,
  ): Promise<WorkflowStepRecord> {
    const updated = await ctx.store.updateStep({
      runId: ctx.run.id,
      stepId,
      scope: ctx.scope,
      data,
      now,
    })
    if (updated === null) throw new WorkflowError('WORKFLOW_STEP_NOT_FOUND', '工作流步骤不存在')
    ctx.steps = ctx.steps.map((step) => (step.stepId === stepId ? updated : step))
    return updated
  }

  private async updateRun(ctx: RunContext, data: Record<string, unknown>, now: Date): Promise<void> {
    const updated = await ctx.store.updateRun({ runId: ctx.run.id, scope: ctx.scope, data, now })
    if (updated === null) throw new WorkflowError('WORKFLOW_RUN_NOT_FOUND', '工作流运行不存在')
    ctx.run = updated
  }

  private async load(route: WorkflowRoute, scope: WorkflowScope, runId: string): Promise<RunContext> {
    const store = await this.database.store()
    const run = await store.findRun(scope, runId)
    if (run === null) throw new WorkflowError('WORKFLOW_RUN_NOT_FOUND', '工作流运行不存在')
    const adapter = adapterForRun(run)
    const definition = parseWorkflowDefinition(run.definitionJson, adapter)
    const steps = await store.listSteps(scope, runId)
    return { store, route, scope, adapter, definition, run, steps }
  }

  private async applySnapshot(
    ctx: RunContext,
    step: WorkflowStepRecord,
    attemptNumber: number,
    snapshot: TaskSnapshot,
    now: Date,
  ): Promise<void> {
    const outcome = taskOutcome(snapshot)
    const attemptsJson = mergeAttempt({
      attempts: attemptsOf(step.attemptsJson),
      attemptNumber,
      snapshot,
      outcome,
      now,
    })
    const data: StepUpdateData = {
      status: outcome.status,
      attempt: attemptNumber,
      taskId: snapshot.id ?? step.taskId,
      taskStatus: snapshot.status,
      outputJson: outcome.output,
      errorJson: outcome.error,
      attemptsJson,
      startedAt: step.startedAt ?? now,
      completedAt: outcome.status === 'running' ? null : now,
    }
    await this.updateStep(ctx, step.stepId, data, now)
    if (outcome.status === 'failed') await this.propagateFailure(ctx, [step.stepId], now)
  }

  private async resetStep(
    ctx: RunContext,
    step: WorkflowStepRecord,
    status: WorkflowStepStatus,
    now: Date,
  ): Promise<void> {
    const data: StepUpdateData = {
      status,
      taskId: null,
      taskStatus: null,
      outputJson: null,
      errorJson: null,
      decisionJson: null,
      startedAt: status === 'waiting_confirmation' ? now : null,
      completedAt: null,
    }
    await this.updateStep(ctx, step.stepId, data, now)
  }

  private async propagateFailure(ctx: RunContext, roots: readonly string[], now: Date): Promise<void> {
    const nodes = ctx.steps.map((step) => ({
      stepId: step.stepId,
      dependsOn: stringList(step.dependsOnJson),
    }))
    const affected = dependentIds(nodes, roots)
    for (const stepId of affected) {
      const step = this.findStep(ctx, stepId)
      if (step === undefined || step.status === 'succeeded' || step.status === 'failed') continue
      await this.resetStep(ctx, step, 'pending', now)
    }
  }

  private async refreshRunning(ctx: RunContext, now: Date): Promise<void> {
    const ids = ctx.steps.filter((step) => step.status === 'running').map((step) => step.stepId)
    for (const stepId of ids) {
      const step = this.findStep(ctx, stepId)
      if (step === undefined || step.status !== 'running') continue
      const snapshot =
        step.taskId === null
          ? stateSnapshot({ code: 'TASK_ID_MISSING', message: '步骤缺少任务记录' })
          : await this.runner.refresh({ route: ctx.route, taskId: step.taskId })
      await this.applySnapshot(ctx, step, step.attempt, snapshot, now)
    }
  }

  private async openGate(ctx: RunContext, step: WorkflowStepRecord, now: Date): Promise<void> {
    await this.updateStep(
      ctx,
      step.stepId,
      {
        status: 'waiting_confirmation',
        startedAt: step.startedAt ?? now,
        errorJson: null,
        completedAt: null,
      },
      now,
    )
  }

  private async startExecute(ctx: RunContext, step: WorkflowStepRecord, now: Date): Promise<void> {
    const attemptNumber = step.attempt + 1
    const definitionStep = ctx.definition.steps.find((item) => item.id === step.stepId)
    const recipe = definitionStep ? ctx.adapter.executeActions[definitionStep.action] : undefined
    if (recipe === undefined) {
      await this.applySnapshot(
        ctx,
        step,
        attemptNumber,
        stateSnapshot({ code: 'WORKFLOW_ACTION_UNRESOLVED', message: '无法解析步骤动作' }),
        now,
      )
      return
    }
    let source
    try {
      source = mediaSourceOf(ctx.run.inputsJson)
    } catch {
      await this.applySnapshot(
        ctx,
        step,
        attemptNumber,
        stateSnapshot({ code: 'WORKFLOW_INPUT_INVALID', message: '运行输入无法交给任务调度' }),
        now,
      )
      return
    }
    const intentKey = workflowTaskIntentKey(ctx.run.id, step.stepId, attemptNumber)
    const body = buildWorkflowTaskRequest({ recipe, source, intentKey })
    const snapshot = await this.runner.start({ route: ctx.route, body })
    await this.applySnapshot(ctx, step, attemptNumber, snapshot, now)
  }

  private async scheduleReady(ctx: RunContext, now: Date): Promise<void> {
    const order = requireAcyclic(ctx.definition)
    for (const stepId of order) {
      const step = this.findStep(ctx, stepId)
      if (step === undefined || step.status !== 'pending') continue
      const deps = stringList(step.dependsOnJson)
      const ready = deps.every((dep) => this.findStep(ctx, dep)?.status === 'succeeded')
      if (!ready) continue
      if (step.stepType === 'confirm') await this.openGate(ctx, step, now)
      else await this.startExecute(ctx, step, now)
    }
  }

  private async persistStatus(ctx: RunContext, now: Date): Promise<void> {
    const status = runStatusOf(ctx.steps)
    const terminal = status === 'succeeded' || status === 'failed'
    const completedAt = terminal ? (ctx.run.completedAt ?? now) : null
    const sameCompleted = (ctx.run.completedAt?.getTime() ?? null) === (completedAt?.getTime() ?? null)
    if (ctx.run.status === status && sameCompleted) return
    await this.updateRun(ctx, { status, completedAt }, now)
  }

  async advance(route: WorkflowRoute, scope: WorkflowScope, runId: string): Promise<WorkflowRunResult> {
    const ctx = await this.load(route, scope, runId)
    const now = new Date()
    await this.refreshRunning(ctx, now)
    if (ctx.run.status !== 'failed') await this.scheduleReady(ctx, now)
    await this.persistStatus(ctx, now)
    return { run: ctx.run, steps: ctx.steps, definition: ctx.definition }
  }

  async decide(input: {
    readonly route: WorkflowRoute
    readonly scope: WorkflowScope
    readonly runId: string
    readonly stepId: string
    readonly body: unknown
    readonly userId: string
  }): Promise<WorkflowRunResult> {
    const ctx = await this.load(input.route, input.scope, input.runId)
    const decisionValue = parseDecisionBody(input.body)
    const step = this.findStep(ctx, input.stepId)
    if (step === undefined) throw new WorkflowError('WORKFLOW_STEP_NOT_FOUND', '工作流步骤不存在')
    if (step.stepType !== 'confirm' || step.status !== 'waiting_confirmation') {
      throw new WorkflowError('WORKFLOW_STEP_NOT_WAITING', '当前步骤不在等待确认状态')
    }
    const now = new Date()
    const decision: StepDecision = {
      decision: decisionValue,
      decidedBy: input.userId,
      decidedAt: now.toISOString(),
    }
    if (decisionValue === 'approve') {
      await this.updateStep(
        ctx,
        step.stepId,
        { status: 'succeeded', decisionJson: decision, errorJson: null, completedAt: now },
        now,
      )
      return this.advance(input.route, input.scope, input.runId)
    }
    await this.updateStep(
      ctx,
      step.stepId,
      {
        status: 'failed',
        decisionJson: decision,
        errorJson: { code: 'WORKFLOW_CONFIRM_REJECTED', message: '确认步骤被退回' },
        completedAt: now,
      },
      now,
    )
    await this.propagateFailure(ctx, [step.stepId], now)
    await this.updateRun(ctx, { status: 'failed', completedAt: now }, now)
    return this.advance(input.route, input.scope, input.runId)
  }

  async resume(route: WorkflowRoute, scope: WorkflowScope, runId: string): Promise<WorkflowRunResult> {
    const ctx = await this.load(route, scope, runId)
    if (ctx.run.status !== 'failed') {
      throw new WorkflowError('WORKFLOW_RUN_NOT_FAILED', '仅失败的工作流运行可以恢复')
    }
    const now = new Date()
    for (const stepId of resumeResetIds(ctx.steps)) {
      const step = this.findStep(ctx, stepId)
      if (step === undefined) continue
      // 续权作用于原任务。保留任务和尝试编号，让推进流程重新核对授权结果。
      if (step.taskStatus === 'authorization_blocked' && step.taskId !== null) {
        await this.updateStep(ctx, stepId, { status: 'running', errorJson: null, completedAt: null }, now)
        continue
      }
      const target: WorkflowStepStatus =
        step.status === 'failed' && step.stepType === 'confirm' ? 'waiting_confirmation' : 'pending'
      await this.resetStep(ctx, step, target, now)
    }
    await this.updateRun(ctx, { status: 'pending', completedAt: null }, now)
    return this.advance(route, scope, runId)
  }
}
