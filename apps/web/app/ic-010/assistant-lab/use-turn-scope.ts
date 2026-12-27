import { useState } from 'react'
import type { CanvasProject, CanvasNode, CanvasEdge } from '../../../lib/canvas-archive-types.ts'
import type { AssistantGrant, TurnScope } from './assistant-types.ts'

export type ScopeContext = {
  canvas: CanvasProject | null
  grant: AssistantGrant | undefined
  readable: readonly string[]
}
type Option = { mode: TurnScope['mode']; label: string; hint: string }

function canGroup(tools: Set<string>, nodes: CanvasNode[]) {
  return (
    tools.has('create_group') && nodes.filter((n) => n.type !== 'group' && !n.metadata.groupId).length >= 2
  )
}

function canEdit(tools: Set<string>, nodes: CanvasNode[]) {
  return (
    tools.has('set_agent_state') ||
    tools.has('create_text_node') ||
    tools.has('create_primary_script_node') ||
    canGroup(tools, nodes) ||
    (tools.has('update_node') && nodes.length > 0) ||
    (tools.has('update_text_node') && nodes.some((node) => node.type === 'text')) ||
    (tools.has('create_connection') && nodes.length > 1)
  )
}

function authorizedGraph({ canvas, grant }: ScopeContext) {
  const tools = new Set(grant?.allowedTools)
  const allowed = new Set(grant?.allowedNodeIds)
  const nodes = canvas?.document.nodes.filter((node) => allowed.has(node.id)) ?? []
  const titles = new Map(nodes.map((node) => [node.id, node.title]))
  const edges =
    canvas?.document.edges.filter((edge) => titles.has(edge.fromNodeId) && titles.has(edge.toNodeId)) ?? []
  return { tools, nodes, titles, edges }
}

function choices(context: ScopeContext) {
  const { tools, nodes, titles, edges } = authorizedGraph(context)
  const { readable } = context
  const options: Option[] = [{ mode: 'read', label: '只读', hint: '仅使用已授权的读取工具。' }]
  if (canEdit(tools, nodes))
    options.push({
      mode: 'edit',
      label: '编辑',
      hint: '按授权记录会话阶段、创建或更新节点、新建连线，不删除或整理。',
    })
  if (tools.has('arrange_nodes') && nodes.length) {
    if (readable.some((id) => titles.has(id)))
      options.push({ mode: 'selected', label: '整理选中节点', hint: '' })
    options.push({ mode: 'all', label: '整理授权全图', hint: '仅整理授权范围内的画布，引用不限制整理范围。' })
  }
  if (tools.has('delete_node') && nodes.length)
    options.push({ mode: 'deleteNode', label: '删除指定节点', hint: '仅可删除所选节点。' })
  if (tools.has('delete_connection') && edges.length)
    options.push({ mode: 'deleteEdge', label: '删除指定连线', hint: '仅可删除所选连线。' })
  return { options, nodes, edges, titles }
}

function nodeImpact(canvas: CanvasProject, id: string, edges: CanvasEdge[]) {
  const linked = ({ fromNodeId, toNodeId }: CanvasEdge) => fromNodeId === id || toNodeId === id
  const total = canvas.document.edges.filter(linked).length
  const visible = edges.filter(linked).map((edge) => edge.id)
  const members = canvas.document.nodes.filter((node) => node.metadata.groupId === id).length
  const outside = total - visible.length
  return [
    `将同时移除 ${total} 条关联连线`,
    visible.join('、'),
    outside ? `含 ${outside} 条跨授权范围连线` : '',
    members ? `${members} 个成员将解除分组` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

function deletion(
  value: TurnScope,
  canvas: CanvasProject | null,
  { nodes, edges, titles }: ReturnType<typeof choices>,
) {
  if (!('id' in value) || !canvas) return null
  const targets =
    value.mode === 'deleteNode'
      ? nodes.map((node) => ({ id: node.id, label: node.title }))
      : edges.map((edge) => ({
          id: edge.id,
          label: `${titles.get(edge.fromNodeId)} → ${titles.get(edge.toNodeId)}`,
        }))
  const target = targets.find((item) => item.id === value.id)
  const impact =
    value.mode === 'deleteNode' ? nodeImpact(canvas, value.id, edges) : '仅移除此连线，保留两端节点。'
  return { targets, target, impact }
}

function selectionHint(count: number) {
  if (!count) return '请在本轮引用中至少勾选一个节点。'
  return `仅整理本轮勾选的 ${count} 个节点。`
}

function validTarget(value: TurnScope, count: number, targetId?: string) {
  if ('id' in value) return !!targetId
  return value.mode !== 'selected' || count > 0
}

export function useTurnScope(context: ScopeContext) {
  const [value, setValue] = useState<TurnScope>({ mode: 'read' })
  const [selectedNodeIds, setSelected] = useState<string[]>([])
  const available = choices(context)
  const { options, titles } = available
  const current = options.find((option) => option.mode === value.mode)
  const removal = deletion(value, context.canvas, available)
  const validSelection = selectedNodeIds.every((id) => context.readable.includes(id) && titles.has(id))
  const hint = value.mode === 'selected' ? selectionHint(selectedNodeIds.length) : current?.hint
  const ready = !!current && validSelection && validTarget(value, selectedNodeIds.length, removal?.target?.id)
  function choose(mode: string) {
    const next = options.find((item) => item.mode === mode)?.mode
    if (next)
      setValue(next === 'deleteNode' || next === 'deleteEdge' ? { mode: next, id: '' } : { mode: next })
  }
  function target(id: string) {
    if ('id' in value) setValue({ mode: value.mode, id })
  }
  function toggle(id: string) {
    setSelected((ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]))
  }
  function reset() {
    setValue({ mode: 'read' })
    setSelected([])
  }
  return {
    value,
    options,
    visible: !!context.grant,
    hint,
    ready,
    choose,
    reset,
    selectedNodeIds,
    toggle,
    removal,
    target,
  }
}
