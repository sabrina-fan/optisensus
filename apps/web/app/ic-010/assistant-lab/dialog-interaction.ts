import { asRecord } from '../../../lib/identity-client.ts'

export type Choice = { question: string; options: string[] }
type Approval = { approvedPlan?: string; approvedNodeIds?: string[] }
export type CreationState = Approval & {
  phase: string
  brief?: string
  targetDurationSeconds?: number
  referenceNodeIds?: string[]
}
export type Interaction = {
  questions?: Choice[]
  agentState?: CreationState
  pendingApproval?: Approval & { id: string }
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}
function approvalOf(record: Record<string, unknown>): Approval {
  const { approvedPlan, approvedNodeIds } = record
  if (approvedPlan !== undefined && typeof approvedPlan !== 'string') throw Error()
  if (approvedNodeIds !== undefined && !strings(approvedNodeIds)) throw Error()
  return { ...(approvedPlan ? { approvedPlan } : {}), ...(approvedNodeIds ? { approvedNodeIds } : {}) }
}
function durationOf(targetDurationSeconds: unknown) {
  if (targetDurationSeconds === undefined) return {}
  if (typeof targetDurationSeconds !== 'number' || targetDurationSeconds < 1) throw Error()
  return { targetDurationSeconds }
}
function readState(value: unknown): CreationState {
  const data = asRecord(value)
  if (!data || typeof data.phase !== 'string') throw Error()
  const { brief, targetDurationSeconds, referenceNodeIds } = data
  if (brief !== undefined && typeof brief !== 'string') throw Error()
  if (referenceNodeIds !== undefined && !strings(referenceNodeIds)) throw Error()
  return {
    phase: data.phase,
    ...approvalOf(data),
    ...(brief ? { brief } : {}),
    ...durationOf(targetDurationSeconds),
    ...(referenceNodeIds ? { referenceNodeIds } : {}),
  }
}
function readQuestion(value: unknown) {
  const data = asRecord(value)
  if (!data || typeof data.question !== 'string' || !strings(data.options) || data.options.length < 2)
    throw Error()
  return { question: data.question, options: data.options }
}
export function interactionOf(data: Record<string, unknown>): Interaction {
  const result: Interaction = {}
  if (data.questions !== undefined) {
    if (!Array.isArray(data.questions) || !data.questions.length) throw Error()
    result.questions = data.questions.map(readQuestion)
  }
  if (data.agentState !== undefined) result.agentState = readState(data.agentState)
  if (data.pendingApproval !== undefined) {
    const record = asRecord(data.pendingApproval)
    if (!record || typeof record.id !== 'string' || !record.id) throw Error()
    result.pendingApproval = { id: record.id, ...approvalOf(record) }
  }
  return result
}

export function toolLabel(result: { name: string; kind: string }) {
  if (result.name === 'set_agent_state') return '会话记录'
  if (result.name === 'present_choices') return '会话选择'
  return result.kind === 'read' ? '读取' : '写入提案'
}

export function submittedText(
  questions: Choice[] | undefined,
  answers: number[] | undefined,
  message: string,
) {
  if (!questions) return answers ? '' : message.trim()
  if (!answers || answers.length !== questions.length) return ''
  const values = questions.map((question, index) => question.options[answers[index] ?? -1])
  return values.every(Boolean) ? values.join('\n') : ''
}
