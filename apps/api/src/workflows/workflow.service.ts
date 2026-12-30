import { createHash, randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { canManageWorkbench, type AccessResult } from '../access-policy.ts'
import { AccessGuard } from '../access-guard.ts'
import { WorkflowDatabaseService } from '../workflow-database.service.ts'
import type { WorkflowStore } from '../workflow-store.ts'
import { WorkbenchAccessService } from '../workbench-access.service.ts'
import type { WorkflowAdapter } from './adapters/contract.ts'
import { adapterForRun, adapterForWorkbench } from './adapters/registry.ts'
import { WORKFLOW_FAILURES } from './errors.ts'
import { parseRunInputs, parseWorkflowDefinition, parseWorkflowName } from './workflow-definition.ts'
import { requireAcyclic } from './workflow-graph.ts'
import { WorkflowAdvancer, type WorkflowRunResult } from './workflow-advance.ts'
import { workflowCatalog } from './workflow-catalog.ts'
import { runView, workflowView } from './workflow-state.ts'
import {
  WorkflowError,
  isRecord,
  type MediaSource,
  type WorkflowDefinition,
  type WorkflowRoute,
  type WorkflowScope,
} from './types.ts'

type Context = {
  readonly canManage: boolean
  readonly scope: WorkflowScope
  readonly userId: string
  readonly workbench: string
}

function exactBody(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!isRecord(value) || Object.keys(value).length !== keys.length) {
    throw new WorkflowError('INVALID_INPUT', '请求参数不合法')
  }
  if (keys.some((key) => !Object.hasOwn(value, key))) {
    throw new WorkflowError('INVALID_INPUT', '请求参数不合法')
  }
  return value
}

function hashDefinition(definition: WorkflowDefinition): string {
  return createHash('sha256').update(JSON.stringify(definition)).digest('hex')
}

function adapterOf(context: Context): WorkflowAdapter {
  const adapter = adapterForWorkbench(context.workbench)
  if (adapter === undefined) {
    throw new WorkflowError('WORKFLOW_KIND_MISMATCH', '当前工作台没有可用的工作流编排')
  }
  return adapter
}

function syntheticSource(workbench: string, now: Date): MediaSource {
  return {
    assetId: `ast_synthetic_${workbench}_1`,
    versionId: `av-synthetic-${workbench}-1`,
    sha256: 'a'.repeat(64),
    byteSize: 1024,
    objectVersion: 'synthetic-v1',
    authorizationExpiresAt: new Date(now.getTime() + 30 * 60 * 1000).toISOString(),
    width: 1920,
    height: 1080,
  }
}

function sampleInputs(definition: WorkflowDefinition, workbench: string, now: Date): Record<string, unknown> {
  const inputs: Record<string, unknown> = {}
  for (const spec of definition.inputs) {
    inputs[spec.name] = spec.type === 'media-source' ? syntheticSource(workbench, now) : '合成样例文本'
  }
  return inputs
}

function parseCreateBody(body: unknown): { name: unknown; definition: unknown } {
  const parsed = exactBody(body, ['name', 'definition'])
  return { name: parsed.name, definition: parsed.definition }
}

function parseUpdateBody(body: unknown): { expectedVersion: number; definition: unknown } {
  const parsed = exactBody(body, ['expectedVersion', 'definition'])
  const version = parsed.expectedVersion
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) {
    throw new WorkflowError('INVALID_INPUT', '请求参数不合法')
  }
  return { expectedVersion: version, definition: parsed.definition }
}

function parseRunBody(body: unknown): unknown {
  return exactBody(body, ['inputs']).inputs
}

function runResultView(result: WorkflowRunResult): Record<string, unknown> {
  return runView(result.run, result.steps, result.definition)
}

@Injectable()
export class WorkflowService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(WorkflowDatabaseService) private readonly database: WorkflowDatabaseService,
    @Inject(WorkflowAdvancer) private readonly advancer: WorkflowAdvancer,
  ) {}

  private async withScope(
    route: WorkflowRoute,
    action: string,
    writable: boolean,
    operation: (context: Context, store: WorkflowStore) => Promise<AccessResult>,
  ): Promise<AccessResult> {
    const authorized = await this.workbench.authorizeProject(
      {
        workspaceId: route.workspaceId,
        workbench: route.workbench,
        projectId: route.projectId,
        cookieHeader: route.cookieHeader,
      },
      action,
      writable,
    )
    const context: Context = {
      canManage: canManageWorkbench(authorized.role),
      scope: {
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        projectId: authorized.projectId,
        workbench: authorized.workbench,
      },
      userId: authorized.userId,
      workbench: authorized.workbench,
    }
    try {
      return await operation(context, await this.database.store())
    } catch (error) {
      if (!(error instanceof WorkflowError)) throw error
      const mapped = WORKFLOW_FAILURES[error.code]
      return this.guard.deny(
        action,
        'workflow_rule',
        {
          userId: context.userId,
          workspaceId: context.scope.workspaceId,
          workbench: context.scope.workbench,
          projectId: context.scope.projectId,
          code: error.code,
        },
        { code: error.code, status: mapped.status, message: error.message },
      )
    }
  }

  samples(route: WorkflowRoute): Promise<AccessResult> {
    return this.withScope(route, 'list_workflow_samples', false, async (context) => {
      const adapter = adapterOf(context)
      const definition = parseWorkflowDefinition(adapter.sample.definition, adapter)
      const now = new Date()
      return {
        status: 200,
        body: {
          status: 'ok',
          sample: {
            workbench: adapter.workbench,
            kind: adapter.kind,
            label: adapter.label,
            title: adapter.title,
            description: adapter.description,
            name: adapter.sample.name,
            definition,
            inputs: sampleInputs(definition, adapter.workbench, now),
          },
        },
      }
    })
  }

  createWorkflow(route: WorkflowRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'create_workflow', true, async (context, store) => {
      const adapter = adapterOf(context)
      const parsed = parseCreateBody(body)
      const name = parseWorkflowName(parsed.name)
      const definition = parseWorkflowDefinition(parsed.definition, adapter)
      const result = await store.createWorkflow({
        workflowId: `wf_${randomUUID()}`,
        versionId: `wfv_${randomUUID()}`,
        scope: context.scope,
        kind: adapter.kind,
        name,
        userId: context.userId,
        definition,
        definitionHash: hashDefinition(definition),
        now: new Date(),
      })
      return {
        status: 201,
        body: {
          status: 'ok',
          workflow: workflowView(result.workflow, result.version, definition),
        },
      }
    })
  }

  listWorkflows(route: WorkflowRoute, query: unknown): Promise<AccessResult> {
    return this.withScope(route, 'list_workflows', false, async (context, store) => {
      const workflows = await workflowCatalog(
        store.listWorkflows(context.scope),
        adapterOf(context),
        context.canManage,
        query,
      )
      return { status: 200, body: { status: 'ok', workflows } }
    })
  }

  getWorkflow(route: WorkflowRoute, workflowId: string): Promise<AccessResult> {
    return this.withScope(route, 'get_workflow', false, async (context, store) => {
      const adapter = adapterOf(context)
      const workflow = await store.findWorkflow(context.scope, workflowId)
      if (workflow === null) throw new WorkflowError('WORKFLOW_NOT_FOUND', '工作流不存在')
      const version = await store.findVersion(context.scope, workflowId, workflow.latestVersion)
      if (version === null) throw new WorkflowError('WORKFLOW_NOT_FOUND', '工作流不存在')
      const definition = parseWorkflowDefinition(version.definitionJson, adapter)
      if (!context.canManage) requireAcyclic(definition)
      return {
        status: 200,
        body: { status: 'ok', workflow: workflowView(workflow, version, definition) },
      }
    })
  }

  updateWorkflow(route: WorkflowRoute, workflowId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'update_workflow', true, async (context, store) => {
      const adapter = adapterOf(context)
      const parsed = parseUpdateBody(body)
      const definition = parseWorkflowDefinition(parsed.definition, adapter)
      const result = await store.updateWorkflow({
        workflowId,
        expectedVersion: parsed.expectedVersion,
        versionId: `wfv_${randomUUID()}`,
        scope: context.scope,
        definition,
        definitionHash: hashDefinition(definition),
        userId: context.userId,
        now: new Date(),
      })
      if (result === null) {
        throw new WorkflowError('WORKFLOW_VERSION_CONFLICT', '工作流版本冲突，请刷新后重试')
      }
      return {
        status: 200,
        body: {
          status: 'ok',
          workflow: workflowView(result.workflow, result.version, definition),
        },
      }
    })
  }

  createRun(route: WorkflowRoute, workflowId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'create_workflow_run', true, async (context, store) => {
      const adapter = adapterOf(context)
      const rawInputs = parseRunBody(body)
      const workflow = await store.findWorkflow(context.scope, workflowId)
      if (workflow === null) throw new WorkflowError('WORKFLOW_NOT_FOUND', '工作流不存在')
      const version = await store.findVersion(context.scope, workflowId, workflow.latestVersion)
      if (version === null) throw new WorkflowError('WORKFLOW_NOT_FOUND', '工作流不存在')
      const definition = parseWorkflowDefinition(version.definitionJson, adapter)
      requireAcyclic(definition)
      const inputs = parseRunInputs(definition, rawInputs)
      const run = await store.createRun({
        runId: `wfr_${randomUUID()}`,
        workflowId,
        workflowVersion: version.version,
        scope: context.scope,
        kind: definition.kind,
        name: workflow.name,
        userId: context.userId,
        definition,
        inputs,
        now: new Date(),
      })
      const result = await this.advancer.advance(route, context.scope, run.id)
      return { status: 201, body: { status: 'ok', run: runResultView(result) } }
    })
  }

  listRuns(route: WorkflowRoute): Promise<AccessResult> {
    return this.withScope(route, 'list_workflow_runs', false, async (context, store) => {
      const runs = await store.listRuns(context.scope)
      const views: Record<string, unknown>[] = []
      for (const run of runs) {
        const adapter = adapterForRun(run)
        const definition = parseWorkflowDefinition(run.definitionJson, adapter)
        const steps = await store.listSteps(context.scope, run.id)
        views.push(runView(run, steps, definition))
      }
      return { status: 200, body: { status: 'ok', runs: views } }
    })
  }

  getRun(route: WorkflowRoute, runId: string): Promise<AccessResult> {
    return this.withScope(route, 'get_workflow_run', false, async (context, store) => {
      const run = await store.findRun(context.scope, runId)
      if (run === null) throw new WorkflowError('WORKFLOW_RUN_NOT_FOUND', '工作流运行不存在')
      const adapter = adapterForRun(run)
      const definition = parseWorkflowDefinition(run.definitionJson, adapter)
      const steps = await store.listSteps(context.scope, runId)
      return { status: 200, body: { status: 'ok', run: runView(run, steps, definition) } }
    })
  }

  advanceRun(route: WorkflowRoute, runId: string): Promise<AccessResult> {
    return this.withScope(route, 'advance_workflow_run', true, async (context) => {
      const result = await this.advancer.advance(route, context.scope, runId)
      return { status: 200, body: { status: 'ok', run: runResultView(result) } }
    })
  }

  resumeRun(route: WorkflowRoute, runId: string): Promise<AccessResult> {
    return this.withScope(route, 'resume_workflow_run', true, async (context) => {
      const result = await this.advancer.resume(route, context.scope, runId)
      return { status: 200, body: { status: 'ok', run: runResultView(result) } }
    })
  }

  decideStep(route: WorkflowRoute, runId: string, stepId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'decide_workflow_step', true, async (context) => {
      const result = await this.advancer.decide({
        route,
        scope: context.scope,
        runId,
        stepId,
        body,
        userId: context.userId,
      })
      return { status: 200, body: { status: 'ok', run: runResultView(result) } }
    })
  }
}
