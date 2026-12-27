import type { QueryDependencies } from './generation-query-deps.js'
import type { AssistantScope, AssistantGrantRecord } from './types.js'
import type { CanvasProject } from '../canvas/index.js'
import { generationTask } from './generation-task.js'
import { generationConfig } from './generation-config.js'
import { digest } from './turn-key.js'
import { assistantFail } from './errors.js'
import { proofOf, type Proof } from './generation-proofs.js'

type Target = { scope: AssistantScope; grant: AssistantGrantRecord | null; canvas: CanvasProject }
function denied(): never {
  return assistantFail('ASSISTANT_TARGET_FORBIDDEN', '生成查询的授权或回执已变化，请另起对话')
}

export async function verifyQueries(deps: QueryDependencies, turn: Target, proofs: Proof[]) {
  const hashes = new Map<string, string>()
  for (const { name, nodeId, hash } of proofs) {
    if (turn.grant?.status !== 'active' || !turn.grant.allowedTools.includes(name)) return denied()
    const key = nodeId ?? ''
    if (!hashes.has(key)) hashes.set(key, await currentHash(deps, turn, key))
    if (hashes.get(key) !== hash) return denied()
  }
}

async function currentHash(deps: QueryDependencies, turn: Target, nodeId: string) {
  if (!nodeId) return digest(await generationConfig(deps.gateway, turn.scope))
  const node = turn.canvas.document.nodes.find((n) => n.id === nodeId)
  if (!node || !turn.grant?.allowedNodeIds.includes(nodeId)) return denied()
  return digest(await generationTask(deps, turn.scope, node))
}
export function historyCheck(deps: QueryDependencies, scope: AssistantScope, canvas: CanvasProject) {
  return async (data: object, grantId: string | null) => {
    const proofs = proofOf(data)
    if (!proofs.length) return
    if (!grantId) return denied()
    const grant = await (await deps.assistants.store()).getGrant({ scope, canvasId: deps.canvasId, grantId })
    await verifyQueries(deps, { canvas, scope, grant }, proofs)
  }
}
