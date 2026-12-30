import { checkAssets } from './canvas-node-elements.ts'
import { readVideoElements } from '../../video-generation-task-parse.ts'
import { saveCanvasDocument } from '../../canvas-archive-client.ts'
import type { CanvasProject } from '../../canvas-archive-types.ts'
import { planNode } from './canvas-node-plan.ts'
import { nodeRequest } from './canvas-node-request.ts'
import {
  collectVideoGeneration,
  fetchVideoCreationModels,
  fetchVideoAssets,
  preflightVideoGeneration,
  confirmVideoGeneration,
  recoverVideoGeneration,
  submitVideoGeneration,
  videoPath,
} from '../../video-generation-client.ts'
import type { VideoGenerationRequestBody } from '../../video-generation-types.ts'
import type { ModelCapability } from '../../model-settings-types.ts'

export async function nodeVideo(
  run: { workspaceId: string; projectId: string; profile: ModelCapability },
  input: Record<string, unknown>,
  id: string | null,
  verify: () => Promise<void>,
) {
  const { workspaceId, projectId, profile } = run
  const { modelId, configVersion } = profile
  const body = { ...input, expectedModel: { modelId, configVersion } } as VideoGenerationRequestBody
  const path = videoPath(workspaceId, projectId)
  const send = async () => {
    const confirmation = await confirmVideoGeneration(path, body)
    if (body.shots || body.elements) await preflightVideoGeneration(workspaceId, projectId, body)
    await verify()
    return submitVideoGeneration(path, body, confirmation)
  }
  async function resume() {
    try {
      return await recoverVideoGeneration(path, body)
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'VIDEO_ORDER_NOT_FOUND')) throw error
      return send()
    }
  }
  const result = id ? await collectVideoGeneration(workspaceId, projectId, id) : await resume()
  const versions = result.registered.map((r) => r.version.versionId)
  const ok =
    result.generation?.kind === 'video' &&
    result.generation.artifacts.length === body.count &&
    versions.length === body.count
  return { invocation: result.invocation, output: ok ? versions.join('、') : '' }
}

export type EditScope = {
  workspaceId: string
  canvas: CanvasProject
  nodeId: string
  profile: ModelCapability
  projectId: string
}
export async function saveVideoField(run: EditScope, key: 'shots' | 'elements', value: unknown[]) {
  const { workspaceId, canvas, nodeId, profile } = run
  const models = await fetchVideoCreationModels(workspaceId)
  const current = models.find((p) => p.profileKey === profile.profileKey)
  if (!current || current.modelId !== profile.modelId || current.configVersion !== profile.configVersion)
    throw Error('授权或模型版本已变化，请刷新')
  if (!canvas.document.nodes.some((n) => n.id === nodeId)) throw Error('生成节点已删除')
  const nodes = canvas.document.nodes.map((n) => {
    if (n.id !== nodeId) return n
    const metadata: Record<string, unknown> = { ...n.metadata }
    if (value.length) {
      metadata[key] = value
      nodeRequest(planNode(canvas.document, nodeId), metadata, current)
    } else delete metadata[key]
    return { ...n, metadata }
  })
  if (key === 'elements' && value.length) {
    const elements = readVideoElements(value)
    if (!elements) throw Error('元素配置无效')
    checkAssets(elements, await fetchVideoAssets(workspaceId, run.projectId), current)
  }
  const saved = await saveCanvasDocument(workspaceId, canvas.id, canvas.version, {
    ...canvas.document,
    nodes,
  })
  if (!saved.ok) throw Error(saved.error.message)
  return saved.value
}
