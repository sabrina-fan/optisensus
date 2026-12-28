import { isRecord } from '../mp-003-validation-common.ts'
import { LAYOUT_KEYS } from './layouts.ts'
import type { LayoutKey } from './types.ts'

const KEY_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u
const CONTENT_KEYS = [
  'frame',
  'title',
  'summary',
  'layoutKey',
  'palette',
  'typography',
  'motionNotes',
  'citations',
] as const

function validKey(value: unknown): value is string {
  return typeof value === 'string' && KEY_PATTERN.test(value)
}

function presentKeys(record: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(record).every((key) => allowed.includes(key))
}

function hasEveryKey(record: Record<string, unknown>, keys: readonly string[]): boolean {
  return keys.every((key) => Object.hasOwn(record, key))
}

function optionalKeyValid(record: Record<string, unknown>, field: string): boolean {
  return !Object.hasOwn(record, field) || validKey(record[field])
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function keyPairValid(assetId: unknown, versionId: unknown): boolean {
  return validKey(assetId) && validKey(versionId)
}

function intervalNumbersValid(record: Record<string, unknown>): boolean {
  return finiteNumber(record.startSeconds) && finiteNumber(record.endSeconds)
}

export type AnalysisInput = {
  sampling?: 'proposal'
  assetId: string
  versionId: string
  startSeconds: number
  endSeconds: number
  requestKey?: string
}

const ANALYSIS_KEYS = ['assetId', 'versionId', 'startSeconds', 'endSeconds', 'requestKey', 'sampling']
const ANALYSIS_REQUIRED = ['assetId', 'versionId', 'startSeconds', 'endSeconds']

function optionalKeyOf(record: Record<string, unknown>, field: string): string | undefined {
  return typeof record[field] === 'string' ? record[field] : undefined
}

function validSampling(body: Record<string, unknown>) {
  return !Object.hasOwn(body, 'sampling') || body.sampling === 'proposal'
}
export function parseAnalysisBody(body: unknown): AnalysisInput | undefined {
  if (!isRecord(body) || !presentKeys(body, ANALYSIS_KEYS) || !hasEveryKey(body, ANALYSIS_REQUIRED)) {
    return undefined
  }
  if (!keyPairValid(body.assetId, body.versionId) || !intervalNumbersValid(body)) return undefined
  if (!optionalKeyValid(body, 'requestKey')) return undefined
  if (!validSampling(body)) return undefined
  const requestKey = optionalKeyOf(body, 'requestKey')
  return {
    ...(body.sampling === 'proposal' ? { sampling: 'proposal' as const } : {}),
    assetId: body.assetId as string,
    versionId: body.versionId as string,
    startSeconds: body.startSeconds as number,
    endSeconds: body.endSeconds as number,
    ...(requestKey === undefined ? {} : { requestKey }),
  }
}

export type ProposalInput = {
  profileKey: string
  parameters: Record<string, unknown>
  idempotencyKey?: string
}

export function parseProposalBody(body: unknown): ProposalInput | undefined {
  if (!isRecord(body)) return undefined
  if (!presentKeys(body, ['profileKey', 'parameters', 'idempotencyKey'])) return undefined
  if (!validKey(body.profileKey)) return undefined
  if (Object.hasOwn(body, 'parameters') && !isRecord(body.parameters)) return undefined
  if (Object.hasOwn(body, 'idempotencyKey') && !validKey(body.idempotencyKey)) return undefined
  const idempotencyKey = optionalKeyOf(body, 'idempotencyKey')
  return {
    profileKey: body.profileKey,
    parameters: isRecord(body.parameters) ? body.parameters : {},
    ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
  }
}

function validOptionalFrame(value: Record<string, unknown>) {
  return (
    !Object.hasOwn(value, 'frame') ||
    (typeof value.frame === 'number' && Number.isSafeInteger(value.frame) && value.frame >= 0)
  )
}

export type LayoutProposalInput = {
  frame?: number
  layoutKey: LayoutKey
  requestKey?: string
}

export function parseLayoutBody(body: unknown): LayoutProposalInput | undefined {
  const source = body === undefined || body === null ? {} : body
  if (!isRecord(source)) return undefined
  if (!presentKeys(source, ['layoutKey', 'requestKey', 'frame']) || !validOptionalFrame(source))
    return undefined
  const layoutKey = source.layoutKey === undefined ? LAYOUT_KEYS[0]! : source.layoutKey
  if (!LAYOUT_KEYS.includes(layoutKey as LayoutKey)) return undefined
  if (!optionalKeyValid(source, 'requestKey')) return undefined
  const requestKey = optionalKeyOf(source, 'requestKey')
  return {
    layoutKey: layoutKey as LayoutKey,
    ...(typeof source.frame === 'number' ? { frame: source.frame } : {}),
    ...(requestKey === undefined ? {} : { requestKey }),
  }
}

export type EditInput = {
  expectedRevision: number
  changes: Record<string, unknown>
}

function validRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

function validChanges(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false
  return Object.keys(value).length > 0 && presentKeys(value, CONTENT_KEYS) && validOptionalFrame(value)
}

export function parseEditBody(body: unknown): EditInput | undefined {
  if (!isRecord(body) || !presentKeys(body, ['expectedRevision', 'changes'])) return undefined
  if (!hasEveryKey(body, ['expectedRevision', 'changes'])) return undefined
  if (!validRevision(body.expectedRevision) || !validChanges(body.changes)) return undefined
  return { expectedRevision: body.expectedRevision, changes: body.changes }
}

export function parseActivateBody(body: unknown): boolean {
  return body === undefined || body === null || (isRecord(body) && Object.keys(body).length === 0)
}
