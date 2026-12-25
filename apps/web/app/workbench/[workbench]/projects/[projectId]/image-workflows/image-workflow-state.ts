import { useCallback, useEffect, useState } from 'react'
import {
  ImageWorkflowClientError,
  cancelImageWorkflowItem,
  checkImageWorkflowItem,
  createImageWorkflowBinding,
  createImageWorkflowRun,
  fetchImageWorkflowBindings,
  fetchImageWorkflowRuns,
  fetchTemplateVersion,
  fetchWorkflowCanvases,
  fetchWorkflowTemplates,
  openWorkflowCanvas,
  refreshImageWorkflowRun,
} from '../../../../../../lib/image-workflow-client.ts'
import type {
  CanvasDetail,
  CanvasSummary,
  DraftRunItem,
  ImageWorkflowBinding,
  ImageWorkflowRun,
  WorkflowTemplateDetail,
  WorkflowTemplateSummary,
} from '../../../../../../lib/image-workflow-types.ts'
import {
  firstBindingId,
  firstRunId,
  firstTemplateId,
  initialCanvasId,
  initialNodeId,
} from './image-workflow-selection.ts'
import {
  configNodesOf,
  defaultDraftItems,
  newDraftItem,
  newIdempotencyKey,
  statusLabel,
} from './image-format.ts'

type ImageWorkflowErrorView = { code: string; message: string }

export type ImageWorkflowUiState = {
  templates: WorkflowTemplateSummary[]
  canvases: CanvasSummary[]
  bindings: ImageWorkflowBinding[]
  runs: ImageWorkflowRun[]
  selectedTemplateId: string
  selectedCanvasId: string
  selectedNodeId: string
  selectedBindingId: string | null
  selectedRunId: string | null
  templateDetail: WorkflowTemplateDetail | null
  canvasDetail: CanvasDetail | null
  draftItems: DraftRunItem[]
  idempotencyKey: string
  loading: boolean
  busy: string | null
  error: ImageWorkflowErrorView | null
  notice: string | null
}

type WorkspaceInput = {
  base: string
  templatesBase: string
  canvasesBase: string
  canWrite: boolean
}

type Patch = (next: Partial<ImageWorkflowUiState>) => void
type RunTask = (key: string, task: () => Promise<void>) => Promise<void>
type ActionDeps = WorkspaceInput & { state: ImageWorkflowUiState; patch: Patch; runTask: RunTask }

function initialUiState(): ImageWorkflowUiState {
  return {
    templates: [],
    canvases: [],
    bindings: [],
    runs: [],
    selectedTemplateId: '',
    selectedCanvasId: '',
    selectedNodeId: '',
    selectedBindingId: null,
    selectedRunId: null,
    templateDetail: null,
    canvasDetail: null,
    draftItems: defaultDraftItems(null),
    idempotencyKey: newIdempotencyKey(),
    loading: true,
    busy: null,
    error: null,
    notice: null,
  }
}

function errorOf(error: unknown): ImageWorkflowErrorView {
  if (error instanceof ImageWorkflowClientError) {
    return { code: error.code, message: error.message }
  }
  if (error instanceof Error && error.message.length > 0) {
    return { code: 'IMAGE_WORKFLOW_REQUEST_FAILED', message: error.message }
  }
  return { code: 'IMAGE_WORKFLOW_REQUEST_FAILED', message: '图片工作流请求失败，请稍后重试' }
}

function upsertRun(runs: ImageWorkflowRun[], next: ImageWorkflowRun): ImageWorkflowRun[] {
  return runs.some((run) => run.runId === next.runId)
    ? runs.map((run) => (run.runId === next.runId ? next : run))
    : [next, ...runs]
}

function runPatch(
  state: ImageWorkflowUiState,
  run: ImageWorkflowRun,
  notice: string,
): Partial<ImageWorkflowUiState> {
  return { runs: upsertRun(state.runs, run), selectedRunId: run.runId, notice }
}

export function selectedBindingOf(state: ImageWorkflowUiState): ImageWorkflowBinding | null {
  return (
    state.bindings.find((binding) => binding.bindingId === state.selectedBindingId) ??
    state.bindings[0] ??
    null
  )
}

export function activeRunOf(state: ImageWorkflowUiState): ImageWorkflowRun | null {
  return state.runs.find((run) => run.runId === state.selectedRunId) ?? state.runs[0] ?? null
}

async function loadInitialData(base: string, templatesBase: string, canvasesBase: string) {
  const [templates, canvases, bindings, runs] = await Promise.all([
    fetchWorkflowTemplates(templatesBase),
    fetchWorkflowCanvases(canvasesBase),
    fetchImageWorkflowBindings(base),
    fetchImageWorkflowRuns(base),
  ])
  const binding = bindings[0] ?? null
  const canvas = canvases[0] ?? null
  const templateDetail = binding
    ? await fetchTemplateVersion(templatesBase, binding.templateId, binding.templateVersion)
    : null
  const canvasDetail = canvas ? await openWorkflowCanvas(canvasesBase, canvas.id) : null
  return { templates, canvases, bindings, runs, templateDetail, canvasDetail }
}

type InitialData = Awaited<ReturnType<typeof loadInitialData>>

function initialStateFrom(data: InitialData): ImageWorkflowUiState {
  return {
    ...initialUiState(),
    templates: data.templates,
    canvases: data.canvases,
    bindings: data.bindings,
    runs: data.runs,
    selectedTemplateId: firstTemplateId(data.templates),
    selectedCanvasId: initialCanvasId(data.canvasDetail, data.canvases),
    selectedNodeId: initialNodeId(data.canvasDetail),
    selectedBindingId: firstBindingId(data.bindings),
    selectedRunId: firstRunId(data.runs),
    templateDetail: data.templateDetail,
    canvasDetail: data.canvasDetail,
    draftItems: defaultDraftItems(data.templateDetail),
    loading: false,
  }
}

type BindReady = {
  template: WorkflowTemplateSummary
  canvas: CanvasDetail
  nodeId: string
}

function bindReady(state: ImageWorkflowUiState): BindReady | null {
  const template = state.templates.find((item) => item.templateId === state.selectedTemplateId)
  const canvas = state.canvasDetail
  if (!template || !canvas || !state.selectedNodeId) return null
  return { template, canvas, nodeId: state.selectedNodeId }
}

function boundPatch(
  state: ImageWorkflowUiState,
  input: {
    binding: ImageWorkflowBinding
    bindings: ImageWorkflowBinding[]
    nextCanvas: CanvasDetail
    detail: WorkflowTemplateDetail
  },
): Partial<ImageWorkflowUiState> {
  const nodes = configNodesOf(input.nextCanvas)
  const keepNode = nodes.some((node) => node.nodeId === state.selectedNodeId)
  return {
    bindings: input.bindings,
    selectedBindingId: input.binding.bindingId,
    templateDetail: input.detail,
    draftItems: defaultDraftItems(input.detail),
    canvases: state.canvases.map((canvas) =>
      canvas.id === input.nextCanvas.id
        ? { ...canvas, version: input.nextCanvas.version, updatedAt: input.nextCanvas.updatedAt }
        : canvas,
    ),
    canvasDetail: input.nextCanvas,
    selectedCanvasId: input.nextCanvas.id,
    selectedNodeId: keepNode ? state.selectedNodeId : (nodes[0]?.nodeId ?? ''),
    notice: `已绑定模板 ${input.binding.templateName} v${input.binding.templateVersion} 到配置节点 ${input.binding.nodeId}`,
  }
}

function draftPatch(
  state: ImageWorkflowUiState,
  index: number,
  update: (item: DraftRunItem) => DraftRunItem,
): Partial<ImageWorkflowUiState> {
  return {
    draftItems: state.draftItems.map((item, itemIndex) => (itemIndex === index ? update(item) : item)),
  }
}

function createSelectTemplate({ patch }: ActionDeps) {
  return (templateId: string) => {
    patch({ selectedTemplateId: templateId, error: null, notice: null })
  }
}

function createSelectCanvas({ canvasesBase, patch, runTask }: ActionDeps) {
  return (canvasId: string) => {
    void runTask('canvas', async () => {
      const detail = await openWorkflowCanvas(canvasesBase, canvasId)
      const nodes = configNodesOf(detail)
      patch({
        selectedCanvasId: detail.id,
        canvasDetail: detail,
        selectedNodeId: nodes[0]?.nodeId ?? '',
      })
    })
  }
}

function createSelectNode({ patch }: ActionDeps) {
  return (nodeId: string) => {
    patch({ selectedNodeId: nodeId, error: null })
  }
}

function createSelectBinding({ state, templatesBase, patch, runTask }: ActionDeps) {
  return (bindingId: string) => {
    const binding = state.bindings.find((entry) => entry.bindingId === bindingId)
    if (!binding) return
    void runTask('binding', async () => {
      const detail = await fetchTemplateVersion(templatesBase, binding.templateId, binding.templateVersion)
      patch({
        selectedBindingId: binding.bindingId,
        templateDetail: detail,
        draftItems: defaultDraftItems(detail),
      })
    })
  }
}

function createBindConfigNode({ base, templatesBase, canvasesBase, state, patch, runTask }: ActionDeps) {
  return () => {
    const ready = bindReady(state)
    if (!ready) {
      patch({
        notice: null,
        error: { code: 'IMAGE_WORKFLOW_INPUT_INVALID', message: '请选择可用模板、画布和配置节点' },
      })
      return
    }
    void runTask('bind', async () => {
      const binding = await createImageWorkflowBinding(base, {
        templateId: ready.template.templateId,
        templateVersion: ready.template.latestVersion,
        canvasId: ready.canvas.id,
        nodeId: ready.nodeId,
        expectedCanvasVersion: ready.canvas.version,
      })
      const [bindings, nextCanvas, detail] = await Promise.all([
        fetchImageWorkflowBindings(base),
        openWorkflowCanvas(canvasesBase, ready.canvas.id),
        fetchTemplateVersion(templatesBase, binding.templateId, binding.templateVersion),
      ])
      patch(boundPatch(state, { binding, bindings, nextCanvas, detail }))
    })
  }
}

function createSetItemLabel({ state, patch }: ActionDeps) {
  return (index: number, label: string) => {
    patch(draftPatch(state, index, (item) => ({ ...item, label })))
  }
}

function createSetItemVariable({ state, patch }: ActionDeps) {
  return (index: number, key: string, value: string) => {
    patch(draftPatch(state, index, (item) => ({ ...item, variables: { ...item.variables, [key]: value } })))
  }
}

function createAddItem({ canWrite, state, patch }: ActionDeps) {
  return () => {
    if (!canWrite || state.draftItems.length >= 8) return
    patch({ draftItems: [...state.draftItems, newDraftItem(state.templateDetail)] })
  }
}

function createRemoveItem({ canWrite, state, patch }: ActionDeps) {
  return (index: number) => {
    if (!canWrite || state.draftItems.length <= 2) return
    patch({ draftItems: state.draftItems.filter((_, itemIndex) => itemIndex !== index) })
  }
}

function createSubmitRun({ base, canWrite, state, patch, runTask }: ActionDeps) {
  return () => {
    const binding = selectedBindingOf(state)
    if (!canWrite || !binding) return
    const items = state.draftItems.map((item) => {
      const label = item.label.trim()
      return { ...(label.length > 0 ? { label } : {}), variables: item.variables }
    })
    void runTask('run', async () => {
      const result = await createImageWorkflowRun(base, {
        bindingId: binding.bindingId,
        idempotencyKey: state.idempotencyKey,
        items,
      })
      const notice = result.replayed ? '已按幂等键重放已有运行' : '批量运行已提交'
      patch({ ...runPatch(state, result.run, notice), idempotencyKey: newIdempotencyKey() })
    })
  }
}

function createSelectRun({ patch }: ActionDeps) {
  return (runId: string) => {
    patch({ selectedRunId: runId, error: null, notice: null })
  }
}

function createRefreshActive({ base, canWrite, state, patch, runTask }: ActionDeps) {
  return () => {
    const active = activeRunOf(state)
    if (!canWrite || !active) return
    void runTask('refresh', async () => {
      const run = await refreshImageWorkflowRun(base, active.runId)
      patch(runPatch(state, run, '已刷新运行查单'))
    })
  }
}

function createCheckItem({ base, canWrite, state, patch, runTask }: ActionDeps) {
  return (itemId: string) => {
    const active = activeRunOf(state)
    if (!canWrite || !active) return
    void runTask(`check-${itemId}`, async () => {
      const run = await checkImageWorkflowItem(base, active.runId, itemId)
      const item = run.items.find((entry) => entry.itemId === itemId)
      patch(runPatch(state, run, `运行项已查单：${statusLabel(item?.status ?? '')}`))
    })
  }
}

function createCancelItem({ base, canWrite, state, patch, runTask }: ActionDeps) {
  return (itemId: string) => {
    const active = activeRunOf(state)
    if (!canWrite || !active) return
    void runTask(`cancel-${itemId}`, async () => {
      const run = await cancelImageWorkflowItem(base, active.runId, itemId)
      patch(runPatch(state, run, '运行项已取消，已成功项保持不变'))
    })
  }
}

function useWorkspaceData(base: string, templatesBase: string, canvasesBase: string) {
  const [state, setState] = useState<ImageWorkflowUiState>(initialUiState)
  const patch = useCallback((next: Partial<ImageWorkflowUiState>) => {
    setState((current) => ({ ...current, ...next }))
  }, [])
  const runTask = useCallback<RunTask>(
    async (key, task) => {
      patch({ busy: key, error: null, notice: null })
      try {
        await task()
      } catch (error) {
        patch({ error: errorOf(error) })
      } finally {
        patch({ busy: null })
      }
    },
    [patch],
  )
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const data = await loadInitialData(base, templatesBase, canvasesBase)
        if (!cancelled) setState(initialStateFrom(data))
      } catch (error) {
        if (!cancelled) patch({ loading: false, error: errorOf(error) })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [base, templatesBase, canvasesBase, patch])
  return { state, patch, runTask }
}

export function useImageWorkflowWorkspace(input: WorkspaceInput) {
  const { state, patch, runTask } = useWorkspaceData(input.base, input.templatesBase, input.canvasesBase)
  const deps: ActionDeps = { ...input, state, patch, runTask }
  return {
    state,
    selectTemplate: createSelectTemplate(deps),
    selectCanvas: createSelectCanvas(deps),
    selectNode: createSelectNode(deps),
    selectBinding: createSelectBinding(deps),
    bindConfigNode: createBindConfigNode(deps),
    setItemLabel: createSetItemLabel(deps),
    setItemVariable: createSetItemVariable(deps),
    addItem: createAddItem(deps),
    removeItem: createRemoveItem(deps),
    submitRun: createSubmitRun(deps),
    selectRun: createSelectRun(deps),
    refreshActive: createRefreshActive(deps),
    checkItem: createCheckItem(deps),
    cancelItem: createCancelItem(deps),
  }
}

export type ImageWorkflowController = ReturnType<typeof useImageWorkflowWorkspace>
