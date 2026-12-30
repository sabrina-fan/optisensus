import { randomUUID } from 'node:crypto'
import {
  connectGeneratedClient,
  type BusinessModels,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import type {
  WorkflowDefinition,
  WorkflowRecord,
  WorkflowRunRecord,
  WorkflowScope,
  WorkflowStepRecord,
  WorkflowVersionRecord,
} from './workflows/types.ts'
import {
  runCreateData,
  stepCreateData,
  toRun,
  toStep,
  toVersion,
  toWorkflow,
  workflowCreateRows,
  workflowScopeWhere,
  type Row,
  type StepUpdateData,
} from './workflows/workflow-store-codec.ts'

type CreateWorkflowInput = {
  readonly workflowId: string
  readonly versionId: string
  readonly scope: WorkflowScope
  readonly kind: string
  readonly name: string
  readonly userId: string
  readonly definition: WorkflowDefinition
  readonly definitionHash: string
  readonly now: Date
}

type UpdateWorkflowInput = {
  readonly workflowId: string
  readonly expectedVersion: number
  readonly versionId: string
  readonly scope: WorkflowScope
  readonly definition: WorkflowDefinition
  readonly definitionHash: string
  readonly userId: string
  readonly now: Date
}

type CreateRunInput = {
  readonly runId: string
  readonly workflowId: string
  readonly workflowVersion: number
  readonly scope: WorkflowScope
  readonly kind: string
  readonly name: string
  readonly userId: string
  readonly definition: WorkflowDefinition
  readonly inputs: unknown
  readonly now: Date
}

export type WorkflowStore = {
  createWorkflow(
    input: CreateWorkflowInput,
  ): Promise<{ workflow: WorkflowRecord; version: WorkflowVersionRecord }>
  findWorkflow(scope: WorkflowScope, workflowId: string): Promise<WorkflowRecord | null>
  listWorkflows(scope: WorkflowScope): AsyncIterable<{ workflow: WorkflowRecord; definitionJson: unknown }>
  findVersion(
    scope: WorkflowScope,
    workflowId: string,
    version: number,
  ): Promise<WorkflowVersionRecord | null>
  updateWorkflow(
    input: UpdateWorkflowInput,
  ): Promise<{ workflow: WorkflowRecord; version: WorkflowVersionRecord } | null>
  createRun(input: CreateRunInput): Promise<WorkflowRunRecord>
  findRun(scope: WorkflowScope, runId: string): Promise<WorkflowRunRecord | null>
  listRuns(scope: WorkflowScope): Promise<WorkflowRunRecord[]>
  listSteps(scope: WorkflowScope, runId: string): Promise<WorkflowStepRecord[]>
  updateRun(input: {
    readonly runId: string
    readonly scope: WorkflowScope
    readonly data: Row
    readonly now: Date
  }): Promise<WorkflowRunRecord | null>
  updateStep(input: {
    readonly runId: string
    readonly stepId: string
    readonly scope: WorkflowScope
    readonly data: StepUpdateData
    readonly now: Date
  }): Promise<WorkflowStepRecord | null>
  disconnect(): Promise<void>
}

type WorkflowReadOps = Pick<WorkflowStore, 'findWorkflow' | 'listWorkflows' | 'findVersion'>
type RunOps = Pick<WorkflowStore, 'findRun' | 'listRuns' | 'listSteps' | 'updateRun' | 'updateStep'>

function workflowReadOps(client: BusinessModels): WorkflowReadOps {
  const workflows = client.workflow
  const versions = client.workflowVersion
  return {
    async findWorkflow(scope, workflowId) {
      const row = await workflows.findFirst({ where: { id: workflowId, ...workflowScopeWhere(scope) } })
      return row === null ? null : toWorkflow(row)
    },
    async *listWorkflows(scope) {
      const rows = await workflows.findMany({
        where: workflowScopeWhere(scope),
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      })
      // 按同一份目录快照分批取指定版本，避免逐条查询或混入历史版本。
      const batchSize = 100
      for (let start = 0; start < rows.length; start += batchSize) {
        const batch = rows.slice(start, start + batchSize).map(toWorkflow)
        const current = await versions.findMany({
          where: {
            ...workflowScopeWhere(scope),
            OR: batch.map(({ id, latestVersion }) => ({ workflowId: id, version: latestVersion })),
          },
          select: { workflowId: true, definitionJson: true },
        })
        const definitions = new Map(current.map((row) => [row.workflowId, row.definitionJson]))
        for (const workflow of batch) yield { workflow, definitionJson: definitions.get(workflow.id) }
      }
    },
    async findVersion(scope, workflowId, version) {
      const row = await versions.findFirst({
        where: { workflowId, version, ...workflowScopeWhere(scope) },
      })
      return row === null ? null : toVersion(row)
    },
  }
}

function runOps(client: BusinessModels): RunOps {
  const runs = client.workflowRun
  const steps = client.workflowStepRun
  return {
    async findRun(scope, runId) {
      const row = await runs.findFirst({ where: { id: runId, ...workflowScopeWhere(scope) } })
      return row === null ? null : toRun(row)
    },
    async listRuns(scope) {
      const rows = await runs.findMany({
        where: workflowScopeWhere(scope),
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      })
      return rows.map(toRun)
    },
    async listSteps(scope, runId) {
      const rows = await steps.findMany({
        where: { runId, ...workflowScopeWhere(scope) },
        orderBy: [{ createdAt: 'asc' }, { stepId: 'asc' }],
      })
      return rows.map(toStep)
    },
    async updateRun({ runId, scope, data, now }) {
      await runs.updateMany({
        where: { id: runId, ...workflowScopeWhere(scope) },
        data: { ...data, updatedAt: now },
      })
      const row = await runs.findFirst({ where: { id: runId, ...workflowScopeWhere(scope) } })
      return row === null ? null : toRun(row)
    },
    async updateStep({ runId, stepId, scope, data, now }) {
      const where = { runId, stepId, ...workflowScopeWhere(scope) }
      await steps.updateMany({ where, data: { ...data, updatedAt: now } })
      const row = await steps.findFirst({ where })
      return row === null ? null : toStep(row)
    },
  }
}

async function createWorkflow(
  client: ConnectedBusinessClient,
  input: CreateWorkflowInput,
): Promise<{ workflow: WorkflowRecord; version: WorkflowVersionRecord }> {
  const rows = workflowCreateRows(input)
  return client.$transaction(async (tx) => {
    const workflowRow = await tx.workflow.create({ data: rows.workflow })
    const versionRow = await tx.workflowVersion.create({ data: rows.version })
    return { workflow: toWorkflow(workflowRow), version: toVersion(versionRow) }
  })
}

async function updateWorkflow(
  client: ConnectedBusinessClient,
  input: UpdateWorkflowInput,
): Promise<{ workflow: WorkflowRecord; version: WorkflowVersionRecord } | null> {
  const scope = workflowScopeWhere(input.scope)
  return client.$transaction(async (tx) => {
    const updated = await tx.workflow.updateMany({
      where: { id: input.workflowId, ...scope, latestVersion: input.expectedVersion },
      data: { latestVersion: input.expectedVersion + 1, updatedAt: input.now },
    })
    if (updated.count === 0) return null
    await tx.workflowVersion.create({
      data: {
        id: input.versionId,
        workflowId: input.workflowId,
        ...scope,
        version: input.expectedVersion + 1,
        definitionJson: input.definition,
        definitionHash: input.definitionHash,
        createdByUserId: input.userId,
        createdAt: input.now,
      },
    })
    const workflowRow = await tx.workflow.findFirst({ where: { id: input.workflowId, ...scope } })
    const versionRow = await tx.workflowVersion.findFirst({
      where: { workflowId: input.workflowId, version: input.expectedVersion + 1, ...scope },
    })
    if (workflowRow === null || versionRow === null) throw new Error('工作流版本更新不完整')
    return { workflow: toWorkflow(workflowRow), version: toVersion(versionRow) }
  })
}

async function createRun(client: ConnectedBusinessClient, input: CreateRunInput): Promise<WorkflowRunRecord> {
  return client.$transaction(async (tx) => {
    const runRow = await tx.workflowRun.create({ data: runCreateData(input) })
    for (const step of input.definition.steps) {
      await tx.workflowStepRun.create({
        data: stepCreateData({
          rowId: `wfs_${randomUUID()}`,
          runId: input.runId,
          scope: input.scope,
          definitionStep: step,
          now: input.now,
        }),
      })
    }
    return toRun(runRow)
  })
}

function storeFromClient(client: ConnectedBusinessClient): WorkflowStore {
  const reads = workflowReadOps(client)
  const runs = runOps(client)
  return {
    createWorkflow: (input) => createWorkflow(client, input),
    findWorkflow: (scope, workflowId) => reads.findWorkflow(scope, workflowId),
    listWorkflows: (scope) => reads.listWorkflows(scope),
    findVersion: (scope, workflowId, version) => reads.findVersion(scope, workflowId, version),
    updateWorkflow: (input) => updateWorkflow(client, input),
    createRun: (input) => createRun(client, input),
    findRun: (scope, runId) => runs.findRun(scope, runId),
    listRuns: (scope) => runs.listRuns(scope),
    listSteps: (scope, runId) => runs.listSteps(scope, runId),
    updateRun: (input) => runs.updateRun(input),
    updateStep: (input) => runs.updateStep(input),
    async disconnect() {
      await client.$disconnect().catch(() => undefined)
    },
  }
}

export async function connectWorkflowStore(workflowsUrl: string): Promise<WorkflowStore> {
  const client = await connectGeneratedClient('business', workflowsUrl)
  return storeFromClient(client)
}
