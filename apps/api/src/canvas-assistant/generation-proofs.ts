import type { AssistantToolContext } from './types.js'
import { digest } from './turn-key.js'
import { isGenerationQuery } from './generation-query-tools.js'
export type Proof = { name: string; nodeId?: string; hash: string }
// 摘要和后续答复也可能包含查询结果。只保留校验指纹，不把订单或档案复制到授权记录。
export function queryProofs(previous: Proof[], results: AssistantToolContext['toolResults']) {
  const proofs = [...previous]
  for (const { name, result } of results) {
    if (!isGenerationQuery(name)) continue
    const nodeId = typeof result.nodeId === 'string' ? result.nodeId : undefined
    const hash = digest(result)
    if (!proofs.some((p) => p.name === name && p.nodeId === nodeId && p.hash === hash))
      proofs.push({ name, ...(nodeId ? { nodeId } : {}), hash })
  }
  return proofs.length ? { generationProofs: proofs } : {}
}
export function proofOf(data: object): Proof[] {
  return (Reflect.get(data, 'generationProofs') as Proof[] | undefined) ?? []
}
