import { randomUUID } from 'node:crypto'
import { assistantFail } from './errors.js'
import type { AssistantToolCall, AssistantToolDefinition, AssistantGrantRecord } from './types.js'
import type { CanvasDocument } from '../canvas/index.js'

const phases = [
  'intake',
  'concept',
  'script',
  'breakdown',
  'references',
  'storyboard',
  'video',
  'audio',
  'review',
  'complete',
]
const ids = { type: 'array', items: { type: 'string' }, maxItems: 120 }
const stateFields = {
  phase: { type: 'string', enum: phases },
  brief: { type: 'string', maxLength: 2000 },
  targetDurationSeconds: { type: 'number', minimum: 1 },
  approvedPlan: { type: 'string', maxLength: 2000 },
  approvedNodeIds: ids,
  referenceNodeIds: ids,
}
const definitions: AssistantToolDefinition[] = [
  {
    name: 'present_choices',
    kind: 'read',
    description:
      '只在下一步确实需要用户做选择时调用。一次提交一道或多道单选题。单独调用后等待作答。答案不能批准画布操作或费用。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['questions'],
      properties: {
        questions: {
          type: 'array',
          maxItems: 10,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['question', 'options'],
            properties: {
              question: { type: 'string' },
              options: { type: 'array', items: { type: 'string' } },
            },
          },
        },
      },
    },
  },
  {
    name: 'set_agent_state',
    kind: 'write',
    description:
      '保存当前创作阶段、已确认方案和正式参考，供刷新后继续。单独调用，仅恢复本会话；批准方案及节点不授予操作权限，也不能代替实际写入或单独确认。',
    parameters: { type: 'object', additionalProperties: false, properties: stateFields, required: ['phase'] },
  },
]
export function isDialogTool(name: string) {
  return definitions.some((tool) => tool.name === name)
}
export function dialogTools(allowed: readonly string[]) {
  return definitions.filter((tool) => allowed.includes(tool.name))
}

type Question = { question: string; options: string[] }
type Approval = { approvedPlan?: string; approvedNodeIds?: string[] }
export type DialogExtras = {
  questions?: Question[]
  agentState?: Approval & {
    phase: string
    brief?: string
    targetDurationSeconds?: number
    referenceNodeIds?: string[]
  }
  pendingApproval?: Approval & { id: string }
}

function invalid(): never {
  return assistantFail('ASSISTANT_TOOL_ARGUMENTS_INVALID', '会话工具参数不合法')
}
function text(value: unknown, max: number) {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (trimmed.length > max || Array.from(trimmed).some((c) => c < ' ' && !'\r\n\t'.includes(c))) invalid()
  return trimmed
}
function questionOf(item: unknown): Question[] {
  if (!item || typeof item !== 'object') return []
  const question = text(Reflect.get(item, 'question'), 400)
  const raw: unknown = Reflect.get(item, 'options')
  if (!question || !Array.isArray(raw)) return []
  if (raw.length > 20) invalid()
  const options = [...new Set(raw.map((option) => text(option, 300)).filter(Boolean))]
  if (options.some((value) => /[\r\n]/u.test(value))) invalid()
  return options.length >= 2 ? [{ question, options }] : []
}
function choices(args: Record<string, unknown>) {
  if (Object.keys(args).length !== 1 || !Array.isArray(args.questions) || args.questions.length > 10)
    invalid()
  const questions = args.questions.flatMap(questionOf)
  if (!questions.length) invalid()
  return { questions }
}
function nodeIds(value: unknown, allowed: Set<string>) {
  if (!Array.isArray(value) || value.length > 120) invalid()
  const validated = value.map((id: unknown) => {
    if (typeof id !== 'string' || !allowed.has(id))
      return assistantFail('ASSISTANT_TARGET_FORBIDDEN', '节点不在会话可读范围')
    return id
  })
  return [...new Set(validated)]
}
function optionalText(value: unknown) {
  if (value === undefined) return undefined
  const clean = text(value, 2000)
  if (!clean) invalid()
  return clean
}
function pending(args: Record<string, unknown>, allowed: Set<string>) {
  const approvedPlan = optionalText(args.approvedPlan)
  const approvedNodeIds =
    args.approvedNodeIds === undefined ? undefined : nodeIds(args.approvedNodeIds, allowed)
  if (!approvedPlan && !approvedNodeIds) return {}
  return {
    pendingApproval: {
      id: randomUUID(),
      ...(approvedPlan ? { approvedPlan } : {}),
      ...(approvedNodeIds ? { approvedNodeIds } : {}),
    },
  }
}
function duration(value: unknown) {
  if (value === undefined) return {}
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1) invalid()
  return { targetDurationSeconds: value }
}
function statePatch(args: Record<string, unknown>, allowed: Set<string>): DialogExtras {
  if (Object.keys(args).some((key) => !Object.hasOwn(stateFields, key))) invalid()
  const { phase, referenceNodeIds } = args
  if (typeof phase !== 'string' || !phases.includes(phase)) invalid()
  const brief = optionalText(args.brief)
  return {
    agentState: {
      phase,
      ...(brief ? { brief } : {}),
      ...duration(args.targetDurationSeconds),
      ...(referenceNodeIds !== undefined ? { referenceNodeIds: nodeIds(referenceNodeIds, allowed) } : {}),
    },
    ...pending(args, allowed),
  }
}

function readable(document: CanvasDocument, grant: AssistantGrantRecord) {
  const canRead = grant.allowedTools.some((name) =>
    ['get_node', 'get_canvas_summary', 'query_canvas_nodes'].includes(name),
  )
  const allowed = new Set(canRead ? grant.allowedNodeIds : [])
  return new Set(document.nodes.filter((n) => allowed.has(n.id)).map((n) => n.id))
}
export function planDialog(
  calls: readonly AssistantToolCall[],
  tools: readonly { name: string }[],
  grant: AssistantGrantRecord | null,
  document: CanvasDocument,
) {
  if (!calls.some((c) => isDialogTool(c.name))) return undefined
  const call = calls[0]
  if (!call || calls.length !== 1) invalid()
  if (!grant || !tools.some((t) => t.name === call.name))
    return assistantFail('ASSISTANT_TOOL_UNAUTHORIZED', '会话工具未获本轮授权')
  const ask = call.name === 'present_choices'
  const extras: DialogExtras = ask
    ? choices(call.arguments)
    : statePatch(call.arguments, readable(document, grant))
  const result = { ok: true, ...(extras.pendingApproval ? { awaitingUserConfirmation: true } : {}) }
  return {
    extras,
    entry: { name: call.name, callId: call.id, kind: ask ? ('read' as const) : ('write' as const), result },
  }
}
