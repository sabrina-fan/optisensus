import type { ImageProfile } from '../../image-creation-capabilities.ts'
import { nodeOrder } from './node-writeback.ts'
type NodeRun = {
  workspaceId: string
  canvas: { id: string; version: number }
  nodeId: string
  projectId: string
  profile: Pick<ImageProfile, 'modelId' | 'configVersion'>
  part?: object
  writeback?: boolean
}

export async function recordNode(
  run: NodeRun,
  plan: { kind: string; prompt: string },
  requestBody: Record<string, unknown>,
) {
  if (!run.writeback || plan.kind === 'text') return
  const { workspaceId, canvas, nodeId, projectId, profile } = run
  const { modelId, configVersion } = profile
  const parameters =
    run.part || plan.kind === 'video'
      ? { ...requestBody, expectedModel: { modelId, configVersion } }
      : requestBody
  await nodeOrder(workspaceId, canvas.id, {
    action: 'reserve',
    nodeId,
    projectId,
    kind: plan.kind,
    parameters,
    prompt: plan.prompt,
    sourceVersion: canvas.version,
  })
}
export async function resultOf(
  run: NodeRun,
  kind: string,
  result: { status: string; id: string; output: string },
) {
  if (run.writeback && !run.part && kind !== 'text' && result.status === 'succeeded') {
    const reply = await nodeOrder(run.workspaceId, run.canvas.id, { action: 'resume' })
    const saved = reply.results.find((item) => item.id === result.id)
    if (saved) return saved
    if (reply.errors.length) return { ...result, output: result.output + ' · ' + reply.errors.join('，') }
  }
  return result
}
