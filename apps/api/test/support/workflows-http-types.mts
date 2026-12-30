import type { TestSpace } from '@optisensus/database'
import type { ApiResponse, RequestOptions } from './identity-http-client.mts'
import type { Mp003Simulator, SimulatedExecution } from './mp-003-simulator.mts'
import type { ActiveAccount } from './permissions-http-flow.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'

type WorkflowDefinitionView = {
  kind: string
  inputs: { name: string; type: string }[]
  steps: {
    id: string
    title: string
    type: string
    action: string
    dependsOn: string[]
    requires: string[]
  }[]
}

export type WorkflowView = {
  workflowId: string
  name: string
  kind: string
  workbench: string
  latestVersion: number
  definition: WorkflowDefinitionView
  definitionHash: string
  createdAt: string
  updatedAt: string
}

export type WorkflowSampleView = {
  workbench: string
  kind: string
  label: string
  title: string
  description: string
  name: string
  definition: WorkflowDefinitionView
  inputs: Record<string, unknown>
}

type StepAttemptView = {
  attempt: number
  taskId: string | null
  status: string
  taskStatus?: string
  output?: unknown
  error?: unknown
  startedAt: string
  completedAt: string | null
}

export type WorkflowStepView = {
  stepId: string
  title: string
  type: string
  action: string
  dependsOn: string[]
  requires: string[]
  status: string
  attempt: number
  taskId: string | null
  taskStatus: string | null
  output: unknown
  error: unknown
  decision: { decision: string; decidedBy: string; decidedAt: string } | null
  attempts: StepAttemptView[]
  startedAt: string | null
  completedAt: string | null
}

export type WorkflowRunView = {
  runId: string
  workflowId: string
  workflowVersion: number
  name: string
  kind: string
  workbench: string
  status: string
  inputs: Record<string, unknown>
  progress: {
    total: number
    succeeded: number
    running: number
    waitingConfirmation: number
    pending: number
    failed: number
  }
  steps: WorkflowStepView[]
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type TaskSummary = {
  id: string
  intentKey: string
  taskKind: string
  status: string
}

export type WorkflowScenario = {
  readonly group: SyntheticGroup
  readonly project: ProjectIdentity
}

export type WorkflowHarness = {
  readonly base: string
  readonly simulator: Mp003Simulator
  readonly space: TestSpace
  scenario(workbench: 'ic' | 'cy' | 'jm'): Promise<WorkflowScenario>
  newScenario(workbench: 'ic' | 'cy' | 'jm'): Promise<WorkflowScenario>
  createProject(sc: WorkflowScenario, name: string): Promise<ProjectIdentity>
  createWorkbenchProject(
    sc: WorkflowScenario,
    workbench: 'ic' | 'cy' | 'jm',
    name: string,
  ): Promise<ProjectIdentity>
  addMember(sc: WorkflowScenario): Promise<ActiveAccount>
  addViewer(sc: WorkflowScenario): Promise<ActiveAccount>
  request(path: string, options?: RequestOptions): Promise<ApiResponse>
  api(sc: WorkflowScenario, suffix: string, options?: RequestOptions): Promise<ApiResponse>
  samples(sc: WorkflowScenario): Promise<ApiResponse>
  createWorkflow(sc: WorkflowScenario, body: unknown): Promise<ApiResponse>
  listWorkflows(sc: WorkflowScenario): Promise<ApiResponse>
  getWorkflow(sc: WorkflowScenario, workflowId: string): Promise<ApiResponse>
  updateWorkflow(sc: WorkflowScenario, workflowId: string, body: unknown): Promise<ApiResponse>
  createRun(sc: WorkflowScenario, workflowId: string, inputs: unknown): Promise<ApiResponse>
  listRuns(sc: WorkflowScenario): Promise<ApiResponse>
  getRun(sc: WorkflowScenario, runId: string): Promise<ApiResponse>
  advance(sc: WorkflowScenario, runId: string): Promise<ApiResponse>
  resume(sc: WorkflowScenario, runId: string): Promise<ApiResponse>
  decide(sc: WorkflowScenario, runId: string, stepId: string, body: unknown): Promise<ApiResponse>
  listTasks(sc: WorkflowScenario): Promise<TaskSummary[]>
  execution(sc: WorkflowScenario, intentKey: string): SimulatedExecution | undefined
  restart(): Promise<void>
  close(): Promise<void>
}
