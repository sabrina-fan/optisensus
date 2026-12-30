import { fields, identifier, invalid } from './policy.js'

function text(value: unknown, limit: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit || /[\0\p{Surrogate}]/u.test(value))
    invalid()
  return value.trim()
}
function visible(value: unknown, limit: number) {
  const label = text(value, limit)
  if (/[/\\]|(?:file|data|blob|https?):|(?:token|signature|authorization|sig)=/iu.test(label)) invalid()
  return label
}
function link(value: unknown) {
  const raw = text(value, 2048)
  if (!/^https?:\/\//iu.test(raw) || /\s/u.test(raw) || !URL.canParse(raw)) invalid()
  const parsed = new URL(raw)
  if (parsed.username || parsed.password) invalid()
  return raw
}
function collected(value: unknown) {
  const raw = text(value, 40)
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(Z|[+-]\d\d:\d\d)$/u.test(raw) ||
    !Number.isFinite(Date.parse(raw))
  )
    invalid()
  const date = raw.slice(0, 10)
  if (new Date(date).toISOString().slice(0, 10) !== date) invalid()
  return new Date(raw).toISOString()
}
function checkScope(data: Record<string, unknown>): 'private' | 'summary' {
  const scope = data.scope === undefined ? 'private' : data.scope
  if (scope !== 'private' && scope !== 'summary') invalid()
  if (data.pendingVerification !== undefined && data.pendingVerification !== true) invalid()
  if (data.sourceUrl === undefined && data.text === undefined && data.mediaEntryId === undefined) invalid()
  return scope
}
export function parseReferenceInput(value: unknown) {
  const data = fields(value, [
    'referenceId',
    'title',
    'summary',
    'sourceLabel',
    'scope',
    'collectedAt',
    'usage',
    'pendingVerification',
    'sourceUrl',
    'text',
    'mediaEntryId',
  ])
  const scope = checkScope(data)
  return {
    requestId: identifier(data.requestId),
    referenceId: identifier(data.referenceId),
    title: visible(data.title, 200),
    summary: visible(data.summary, 2000),
    sourceLabel: visible(data.sourceLabel, 120),
    scope,
    usage: text(data.usage, 200),
    collectedAt: collected(data.collectedAt),
    pendingVerification: true,
    ...(data.sourceUrl === undefined ? {} : { sourceUrl: link(data.sourceUrl) }),
    ...(data.text === undefined ? {} : { text: text(data.text, 20000) }),
    ...(data.mediaEntryId === undefined ? {} : { mediaEntryId: identifier(data.mediaEntryId) }),
  } as const
}
export type ReferenceInput = ReturnType<typeof parseReferenceInput>
