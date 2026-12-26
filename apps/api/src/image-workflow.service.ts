import { IdentityService } from './identity.service.js'
import { collectItem, cancelRemote } from './image-workflows/generation.js'
import { AccessDatabaseService } from './access-database.service.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { startBatch } from './image-workflows/start.js'
import { draftWorkflow } from './image-workflows/planning.js'
import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { accessFail, type AccessResult } from './access-policy.js'
import { BudgetedCallService } from './budgeted-call.service.js'
import { PlatformGatewayService } from './platform-gateway.service.js'
import { canDispatch, retryFailed, recoverInvocation, submitItem } from './image-workflows/recovery.js'
import { CanvasDatabaseService } from './canvas-database.service.js'
import type { CanvasDocument } from './canvas/index.js'
import { authorizeImageWorkflow, type ImageWorkflowRoute } from './image-workflows/access.js'
import { parseImageWorkflowConfig } from './image-workflows/config.js'
import {
  ImageWorkflowError,
  parseImageWorkflowTemplate,
  type ImageWorkflowConfig,
} from './image-workflows/domain.js'
import { mapImageWorkflowError, parseInput } from './image-workflows/error-map.js'
import { parseActionBody, parseBindingBody } from './image-workflows/policy.js'
import {
  invocationPatch,
  isFinalItem,
  requireItem,
  requireRun,
  summarizeRun,
  withBindingMetadata,
  type ImageWorkflowRuntime,
} from './image-workflows/runtime.js'
import { bindingView, runView } from './image-workflows/views.js'
import { ImageWorkflowDatabaseService } from './image-workflow-database.service.js'
import type { ImageWorkflowItemRecord, ImageWorkflowRunRecord } from './image-workflow-store.js'
import { ModelGatewayService } from './model-gateway.service.js'
import { TemplateDatabaseService } from './template-database.service.js'
import type { JsonValue } from './templates/types.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type { ImageWorkflowRoute } from './image-workflows/access.js'

type Runtime = ImageWorkflowRuntime

type BindingTemplate = {
  readonly templateId: string
  readonly version: number
  readonly name: string
  readonly snapshot: JsonValue
  readonly snapshotHash: string
}

type BindingCanvas = {
  readonly id: string
  readonly version: number
  readonly document: CanvasDocument
}

type PersistBindingInput = {
  readonly template: BindingTemplate
  readonly canvas: BindingCanvas
  readonly nodeId: string
  readonly config: ImageWorkflowConfig
  readonly expectedCanvasVersion: number
}

@Injectable()
export class ImageWorkflowService {
  @Inject(IdentityService) private readonly identity!: IdentityService
  @Inject(AccessDatabaseService) private readonly access!: AccessDatabaseService
  @Inject(AssetDatabaseService) private readonly assets!: AssetDatabaseService
  @Inject(PlatformGatewayService) private readonly gateway!: PlatformGatewayService
  @Inject(BudgetedCallService) private readonly budget!: BudgetedCallService

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(TemplateDatabaseService) private readonly templates: TemplateDatabaseService,
    @Inject(CanvasDatabaseService) private readonly canvases: CanvasDatabaseService,
    @Inject(ImageWorkflowDatabaseService) private readonly database: ImageWorkflowDatabaseService,
    @Inject(ModelGatewayService) private readonly models: ModelGatewayService,
  ) {}

  private async handle<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action()
    } catch (error) {
      return mapImageWorkflowError(error)
    }
  }

  private async authorize(route: ImageWorkflowRoute, action: string, writable: boolean): Promise<Runtime> {
    return authorizeImageWorkflow(this.workbench, route, action, writable)
  }

  async listBindings(route: ImageWorkflowRoute): Promise<AccessResult> {
    return this.handle(async () => {
      const runtime = await this.authorize(route, 'list_image_workflow_bindings', false)
      const store = await this.database.store()
      const bindings = await store.listBindings(runtime.scope)
      return { status: 200, body: { status: 'ok', bindings: bindings.map(bindingView) } }
    })
  }

  async bindConfigNode(route: ImageWorkflowRoute, body: unknown): Promise<AccessResult> {
    return this.handle(async () => {
      const runtime = await this.authorize(route, 'bind_image_workflow', true)
      const input = parseInput(parseBindingBody(body))
      const templateStore = await this.templates.store()
      const template = await templateStore.read({
        scope: {
          workspaceId: runtime.scope.workspaceId,
          ownerNamespace: runtime.scope.ownerNamespace,
          workbench: 'ic',
        },
        kind: 'workflow',
        templateId: input.templateId,
        version: input.templateVersion,
        purpose: 'new-run',
      })
      parseImageWorkflowTemplate(template.snapshot)
      const canvasStore = await this.canvases.store()
      const canvasScope = {
        workspaceId: runtime.scope.workspaceId,
        ownerNamespace: runtime.scope.ownerNamespace,
        workbench: 'ic' as const,
      }
      const canvas = await canvasStore.open({ scope: canvasScope, projectId: input.canvasId })
      if (canvas.version !== input.expectedCanvasVersion) {
        accessFail('CANVAS_VERSION_CONFLICT', '画布项目版本已变化', 412, 'canvas_version_conflict')
      }
      const node = canvas.document.nodes.find((entry) => entry.id === input.nodeId)
      if (!node) throw new ImageWorkflowError('IMAGE_WORKFLOW_NODE_NOT_FOUND', '画布节点不存在')
      if (node.type !== 'config') {
        throw new ImageWorkflowError('IMAGE_WORKFLOW_NODE_NOT_CONFIG', '绑定的画布节点必须是配置节点')
      }
      const config = parseImageWorkflowConfig(node.metadata.imageWorkflowConfig)
      return this.persistBinding(runtime, canvasScope, {
        template,
        canvas,
        nodeId: node.id,
        config,
        expectedCanvasVersion: input.expectedCanvasVersion,
      })
    })
  }

  private async persistBinding(
    runtime: Runtime,
    canvasScope: {
      readonly workspaceId: string
      readonly ownerNamespace: string
      readonly workbench: 'ic'
    },
    input: PersistBindingInput,
  ): Promise<AccessResult> {
    const now = new Date().toISOString()
    const bindingId = `iwb_${randomUUID()}`
    const record = {
      id: bindingId,
      ...runtime.scope,
      canvasId: input.canvas.id,
      nodeId: input.nodeId,
      templateId: input.template.templateId,
      templateVersion: input.template.version,
      templateName: input.template.name,
      templateSnapshot: input.template.snapshot,
      templateSnapshotHash: input.template.snapshotHash,
      config: input.config,
      canvasVersion: input.canvas.version + 1,
      createdByUserId: runtime.userId,
      createdAt: now,
    }
    const store = await this.database.store()
    await store.createBinding(record)
    const document = withBindingMetadata(input.canvas.document, input.nodeId, {
      bindingId,
      templateId: input.template.templateId,
      templateVersion: input.template.version,
      templateSnapshotHash: input.template.snapshotHash,
    })
    try {
      const canvasStore = await this.canvases.store()
      const saved = await canvasStore.saveDocument({
        scope: canvasScope,
        projectId: input.canvas.id,
        expectedVersion: input.expectedCanvasVersion,
        document,
      })
      return {
        status: 201,
        body: { status: 'ok', binding: bindingView({ ...record, canvasVersion: saved.version }) },
      }
    } catch (error) {
      await store.deleteBinding(runtime.scope, bindingId).catch(() => undefined)
      throw error
    }
  }

  async listRuns(route: ImageWorkflowRoute): Promise<AccessResult> {
    return this.handle(async () => {
      const runtime = await this.authorize(route, 'list_image_workflow_runs', false)
      const store = await this.database.store()
      const runs = await store.listRuns(runtime.scope)
      const views = []
      for (const run of runs) {
        views.push(runView(run, await store.listItems(runtime.scope, run.id)))
      }
      return { status: 200, body: { status: 'ok', runs: views } }
    })
  }

  async getRun(route: ImageWorkflowRoute, runId: string): Promise<AccessResult> {
    return this.handle(async () => {
      const runtime = await this.authorize(route, 'get_image_workflow_run', false)
      const store = await this.database.store()
      const run = await requireRun(store, runtime.scope, runId)
      const items = await store.listItems(runtime.scope, run.id)
      return { status: 200, body: { status: 'ok', run: runView(run, items) } }
    })
  }

  private async prompts(runtime: Runtime) {
    return (await this.access.store()).icSystemPrompts.read({ ...runtime.scope, workbench: 'ic' })
  }

  private get workflowModels() {
    return { models: this.models, gateway: this.gateway, assets: this.assets, identity: this.identity }
  }

  async draft(route: ImageWorkflowRoute, body: unknown): Promise<AccessResult> {
    return this.handle(async () => {
      const runtime = await this.authorize(route, 'draft_image_workflow', true)
      return draftWorkflow(
        this.workflowModels,
        await this.database.store(),
        runtime,
        body,
        await this.prompts(runtime),
      )
    })
  }

  async createRun(route: ImageWorkflowRoute, body: unknown, preview = false): Promise<AccessResult> {
    return this.handle(async () => {
      const runtime = await this.authorize(
        route,
        preview ? 'preview_image_workflow_run' : 'create_image_workflow_run',
        true,
      )
      const store = await this.database.store()
      return startBatch({
        runtime,
        store,
        models: this.workflowModels,
        body,
        preview,
        prompts: () => this.prompts(runtime),
        sync: (run, item) => this.syncItem(runtime, store, run, item),
      })
    })
  }

  async refreshRun(route: ImageWorkflowRoute, runId: string): Promise<AccessResult> {
    return this.handle(async () => {
      const runtime = await this.authorize(route, 'refresh_image_workflow_run', true)
      const store = await this.database.store()
      const run = await requireRun(store, runtime.scope, runId)
      const items = await store.listItems(runtime.scope, run.id)
      for (const item of items) {
        if (!isFinalItem(item.status)) await this.syncItem(runtime, store, run, item)
      }
      const summary = await summarizeRun(store, runtime, run)
      return { status: 200, body: { status: 'ok', run: runView(summary.run, summary.items) } }
    })
  }

  async checkItem(route: ImageWorkflowRoute, runId: string, itemId: string): Promise<AccessResult> {
    return this.handle(async () => {
      const runtime = await this.authorize(route, 'check_image_workflow_item', true)
      const store = await this.database.store()
      const run = await requireRun(store, runtime.scope, runId)
      const item = await requireItem(store, runtime, run.id, itemId)
      const replayed = isFinalItem(item.status)
      if (!replayed) await this.syncItem(runtime, store, run, item)
      const summary = await summarizeRun(store, runtime, run)
      return {
        status: 200,
        body: { status: 'ok', replayed, run: runView(summary.run, summary.items) },
      }
    })
  }

  async retryItem(
    route: ImageWorkflowRoute,
    runId: string,
    itemId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return this.handle(async () => {
      const runtime = await this.authorize(route, 'retry_image_workflow_item', true)
      if (!parseActionBody(body))
        throw new ImageWorkflowError('INVALID_IMAGE_WORKFLOW_INPUT', '请求参数不合法')
      const result = await retryFailed(
        this.workflowModels,
        runtime,
        await this.database.store(),
        runId,
        itemId,
      )
      return { status: 200, body: { status: 'ok', run: runView(result.run, result.items) } }
    })
  }

  async cancelItem(
    route: ImageWorkflowRoute,
    runId: string,
    itemId: string,
    body?: unknown,
  ): Promise<AccessResult> {
    return this.handle(async () => {
      const runtime = await this.authorize(route, 'cancel_image_workflow_item', true)
      if (!parseActionBody(body)) {
        throw new ImageWorkflowError('INVALID_IMAGE_WORKFLOW_INPUT', '请求参数不合法')
      }
      const store = await this.database.store()
      const run = await requireRun(store, runtime.scope, runId)
      const item = await requireItem(store, runtime, run.id, itemId)
      if (item.status === 'cancelled') {
        const items = await store.listItems(runtime.scope, run.id)
        return { status: 200, body: { status: 'ok', replayed: true, run: runView(run, items) } }
      }
      if (item.status !== 'pending' && item.status !== 'running') {
        throw new ImageWorkflowError('IMAGE_WORKFLOW_ITEM_NOT_CANCELLABLE', '该运行项已结束，无法取消')
      }
      const updated = await this.cancelInvocation(runtime, store, run, item)
      if (!updated) {
        const items = await store.listItems(runtime.scope, run.id)
        const current = items.find((entry) => entry.id === item.id)
        if (current && isFinalItem(current.status)) {
          return { status: 200, body: { status: 'ok', replayed: true, run: runView(run, items) } }
        }
        throw new ImageWorkflowError('IMAGE_WORKFLOW_ITEM_NOT_CANCELLABLE', '运行项状态已变化，请稍后查单')
      }
      const summary = await summarizeRun(store, runtime, run)
      return {
        status: 200,
        body: { status: 'ok', replayed: false, run: runView(summary.run, summary.items) },
      }
    })
  }

  private lookup(runtime: Runtime, run: ImageWorkflowRunRecord, item: ImageWorkflowItemRecord) {
    return recoverInvocation({ gateway: this.gateway, budget: this.budget }, runtime, run, item)
  }

  private async syncItem(
    runtime: Runtime,
    store: Awaited<ReturnType<ImageWorkflowDatabaseService['store']>>,
    run: ImageWorkflowRunRecord,
    item: ImageWorkflowItemRecord,
  ): Promise<void> {
    const id = item.invocationId ?? (await this.lookup(runtime, run, item))
    if (id === null) {
      await submitItem(this.workflowModels, runtime, store, run, item)
      return
    }
    const now = new Date().toISOString()
    const body = await collectItem(this.workflowModels, runtime, run, item, id)
    await store.updateItem(item, invocationPatch(body, now, item.submittedAt ?? now))
  }

  private async cancelInvocation(
    runtime: Runtime,
    store: Awaited<ReturnType<ImageWorkflowDatabaseService['store']>>,
    run: ImageWorkflowRunRecord,
    item: ImageWorkflowItemRecord,
  ): Promise<boolean> {
    const id = item.invocationId ?? (await this.lookup(runtime, run, item))
    if (id === null && !canDispatch(item)) {
      throw new ImageWorkflowError('IMAGE_WORKFLOW_ITEM_NOT_CANCELLABLE', '提交结果尚未确认，请稍后查单')
    }
    const body = id === null ? null : await cancelRemote(this.workflowModels, runtime, run, item, id)
    const now = new Date().toISOString()
    const patch = body
      ? invocationPatch(body, now, item.submittedAt ?? now)
      : {
          status: 'cancelled' as const,
          error: { code: 'MODEL_INVOCATION_CANCELLED', message: '模型调用已取消' },
          completedAt: now,
          updatedAt: now,
        }
    return store.updateItem(item, patch)
  }
}
