import { validMode, type ToolMode } from './tool-mode.js'
import type { TurnScope } from './turn-scope.js'
import { isJsonValue, type ModelInvocationInput } from '../mp-005-contract.js'

export type AssistantMessage = { role: 'user'; content: string }
export type ModelSelection = NonNullable<ModelInvocationInput['expectedModel']>
export type Compression = ModelSelection & { accepted: true; canvasVersion: number }
export type RunAssistantPayload = {
  systemSkill?: string | string[]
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

// 这些字段只由服务端根据当前授权和历史回执构造。
const protocolFields = new Set([
  'toolmode',
  'responseformat',
  'tools',
  'toolchoice',
  'toolcalls',
  'messages',
  'system',
  'systemprompt',
  'instructions',
  'canvascontext',
  'functions',
  'functioncall',
  'model',
  'input',
])

export function parseRunParameters(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  if (!isJsonValue(value)) return undefined
  const record = value as Record<string, unknown>
  if (Object.keys(record).some((name) => protocolFields.has(name.toLowerCase().replaceAll('_', ''))))
    return undefined
  if (JSON.stringify(record).length > 16_384) return undefined
  return record
}

export function parseToolMode(record: Record<string, unknown>, value: RunAssistantPayload) {
  if (record.toolMode !== undefined) {
    if (!validMode(record.toolMode)) return false
    if (record.toolMode !== 'native') value.toolMode = record.toolMode
  }
  return true
}
function validSelections(value: unknown): value is string | string[] {
  const list: unknown[] = Array.isArray(value) ? value : [value]
  return (
    list.length > 0 &&
    list.length <= 5 &&
    new Set(list).size === list.length &&
    list.every(
      (item) =>
        typeof item === 'string' &&
        /^(?:[a-f0-9]{64}|cae_[a-f0-9-]{36}@\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)$/u.test(item),
    )
  )
}

export function parseSystemSkill(record: Record<string, unknown>, value: RunAssistantPayload) {
  if (record.systemSkill !== undefined) {
    const selection = record.systemSkill
    if (
      !validSelections(selection) ||
      !value.grantId ||
      value.approveState !== undefined ||
      value.choiceAnswers !== undefined ||
      (value.turnScope && value.turnScope.mode !== 'read') ||
      record.compression !== undefined
    )
      return false
    value.systemSkill = selection
  }
  return true
}
