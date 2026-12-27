import type { ToolMode } from './tool-mode.js'
import type { TurnScope } from './turn-scope.js'
import type { ModelInvocationInput } from '../mp-005-contract.js'

export type AssistantMessage = { role: 'user'; content: string }
export type ModelSelection = NonNullable<ModelInvocationInput['expectedModel']>
export type Compression = ModelSelection & { accepted: true; canvasVersion: number }
export type RunAssistantPayload = {
  systemSkill?: string
  toolMode?: ToolMode
  expectedModel?: ModelSelection
  compression?: Compression
  grantId?: string
  purpose: string
  profileKey: string
  previousTurnKey?: string
  choiceAnswers?: number[]
  approveState?: string
  selectedNodeIds?: string[]
  turnScope?: TurnScope
  idempotencyKey?: string
  parameters: Record<string, unknown>
  messages: [AssistantMessage]
}

function validAnswers(value: unknown): value is number[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 10 && value.every(Number.isSafeInteger)
}
function readOnly(input: RunAssistantPayload, raw: Record<string, unknown>) {
  return (
    input.previousTurnKey &&
    input.idempotencyKey &&
    input.grantId &&
    input.turnScope?.mode === 'read' &&
    !input.selectedNodeIds?.length &&
    raw.compression === undefined
  )
}
export function parseInteraction(raw: Record<string, unknown>, input: RunAssistantPayload) {
  const { choiceAnswers, approveState } = raw
  if (choiceAnswers === undefined && approveState === undefined) return true
  if (!readOnly(input, raw)) return false
  if (approveState !== undefined) {
    if (
      choiceAnswers !== undefined ||
      typeof approveState !== 'string' ||
      !approveState ||
      approveState.length > 128
    )
      return false
    input.approveState = approveState
  } else {
    if (!validAnswers(choiceAnswers)) return false
    input.choiceAnswers = choiceAnswers
  }
  return true
}
