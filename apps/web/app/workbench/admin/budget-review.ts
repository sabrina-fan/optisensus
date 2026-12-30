import { listWorkspaces } from '../../../lib/workspace-client.ts'
import { asRecord, readJsonRecord, type JsonRecord } from '../../../lib/identity-client.ts'
import {
  rawQuantity,
  reservationAmounts,
  feeUnit,
  usageUnit,
  usageText,
  type UsageAmount,
} from '../../../lib/usage-amount.ts'
import { parseCnyInput } from '../../../lib/cny.ts'

export const decisions = {
  review: '标记已核实',
  release: '释放预占',
  settle: '批准结算',
  reverse: '冲正实扣',
}
export type Decision = keyof typeof decisions
export const states = {
  review_required: '待核实',
  reviewed: '已核实',
  released: '已释放',
  settled: '已结算',
  reversed: '已冲正',
}
export type Scope = { workspaceId: string; workbench: string }
export type Issue = 'denied' | 'conflict' | 'rejected' | 'unavailable' | 'invalid'

class ReviewError extends Error {
  constructor(readonly issue: Issue) {
    super(issue)
  }
}
export function issueOf(error: unknown): Issue {
  return error instanceof ReviewError ? error.issue : 'unavailable'
}

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new ReviewError('invalid')
}
function id(value: unknown) {
  requireValid(
    typeof value === 'string' && /^[\w.:-]{1,128}$/u.test(value) && value !== '.' && value !== '..',
  )
  return value
}
function parseItem(value: unknown) {
  const row = asRecord(value)
  requireValid(row && typeof row.reason === 'string' && row.reason.trim())
  requireValid(typeof row.status === 'string' && Object.hasOwn(states, row.status))
  requireValid(typeof row.reservationCount === 'number' && row.reservationCount > 0)
  requireValid(typeof row.version === 'number' && Number.isSafeInteger(row.version) && row.version > 0)
  requireValid(Array.isArray(row.units) && row.units.length === row.reservationCount)
  return {
    units: row.units.map(id),
    version: row.version,
    reviewId: id(row.reviewId),
    taskId: id(row.taskId),
    projectId: row.projectId === '' ? '' : id(row.projectId),
    userId: id(row.userId),
    model: id(row.model),
    reason: row.reason,
    status: row.status as keyof typeof states,
    count: row.reservationCount,
  }
}
export type Review = ReturnType<typeof parseItem>
function rawAmount(value: unknown) {
  requireValid(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
  return value
}

// 币种未登记的旧账仅有原始整数。不能从字段名推断人民币或换算汇率。
function legacyAmounts(row: JsonRecord) {
  return {
    estimatedAmount: rawAmount(row.estimatedAmount),
    settledAmount: rawAmount(row.settledAmount),
    reversedAmount: rawAmount(row.reversedAmount),
    measuredQuantity: row.measuredQuantity === null ? null : rawAmount(row.measuredQuantity),
  }
}
function verifyAccount(row: JsonRecord, accounts: JsonRecord[], scope: Scope) {
  const accountId = id(row.accountId)
  const matches = accounts.filter((a) => a.id === accountId)
  requireValid(matches.length === 1)
  const account = matches[0]!
  requireValid(row.workspaceId === scope.workspaceId && row.workbench === scope.workbench)
  for (const key of [
    'workspaceId',
    'workbench',
    'ownerNamespace',
    'userId',
    'model',
    'unit',
    'feeCurrency',
  ]) {
    requireValid(row[key] === account[key])
  }
  id(row.ownerNamespace)
  if (row.unit === feeUnit) requireValid(row.feeCurrency === null || row.feeCurrency === 'CNY')
  else requireValid(row.feeCurrency === undefined)
}
function checkedAmounts(row: JsonRecord, legacy: boolean) {
  const amounts = reservationAmounts(row)
  requireValid(amounts)
  if (legacy) return legacyAmounts(row)
  for (const value of Object.values(amounts)) {
    if (value !== null) rawAmount(Number(rawQuantity(value)))
  }
  return amounts
}

function parseReservation(value: unknown, item: Review, accounts: JsonRecord[], scope: Scope) {
  const row = asRecord(value)
  requireValid(row && row.taskId === item.taskId && row.userId === item.userId && row.model === item.model)
  requireValid(
    row.reviewId === item.reviewId && row.projectId === item.projectId && row.reviewVersion === item.version,
  )
  verifyAccount(row, accounts, scope)
  const legacy = row.unit === feeUnit && row.feeCurrency === null
  return {
    id: id(row.id),
    unit: id(row.unit),
    status: id(row.status),
    legacy,
    ...checkedAmounts(row, legacy),
  }
}

function path(scope: Scope) {
  return (
    '/api/workbench/workspaces/' +
    encodeURIComponent(scope.workspaceId) +
    '/workbenches/' +
    encodeURIComponent(scope.workbench) +
    '/usage/reviews'
  )
}

async function request(url: string, signal: AbortSignal, body?: object) {
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  })
  return reviewResponse(response)
}

async function reviewResponse(response: Response) {
  if ([401, 403, 404].includes(response.status)) throw new ReviewError('denied')
  if (response.status === 409) throw new ReviewError('conflict')
  if (!response.ok)
    throw new ReviewError(response.status >= 500 || response.status === 408 ? 'unavailable' : 'rejected')
  const data = await readJsonRecord(response)
  requireValid(response.status === 200 && data)
  return data
}

// 待核读接口也允许成员查询本人记录。展开前核对当前工作台，并绑定服务端签发的授权。
export async function manager(scope: Scope, signal: AbortSignal) {
  const data = await reviewResponse(await listWorkspaces(signal))
  requireValid(data.status === 'ok' && Array.isArray(data.workspaces))
  const space = data.workspaces.map(asRecord).find((w) => w?.id === scope.workspaceId)
  const entries = space?.workbenches
  const entry = Array.isArray(entries)
    ? entries.map(asRecord).find((e) => e?.workbench === scope.workbench)
    : undefined
  if (entry?.role !== 'admin' || entry.canManageMembers !== true) throw new ReviewError('denied')
  requireValid(typeof space?.name === 'string' && typeof entry.label === 'string')
  return { entitlementId: id(entry.entitlementId), name: space.name, label: entry.label }
}
export async function listReviews(
  scope: Scope,
  all: boolean,
  signal: AbortSignal,
  trail: readonly string[] = [],
) {
  const access = await manager(scope, signal)
  const url = new URL(path(scope), window.location.origin)
  if (all) url.searchParams.set('status', 'all')
  const cursor = trail.at(-1)
  if (cursor) url.searchParams.set('cursor', cursor)
  const data = await request(url.href, signal)
  requireValid(data.status === 'ok' && Array.isArray(data.reviews))
  const nextCursor = data.nextCursor ?? null
  requireValid(
    nextCursor === null ||
      (typeof nextCursor === 'string' && nextCursor.trim() && !trail.includes(nextCursor)),
  )
  return { ...access, items: data.reviews.map(parseItem), nextCursor, trail }
}
export type Queue = Awaited<ReturnType<typeof listReviews>>

function checkedRows(values: unknown, accounts: unknown, item: Review, scope: Scope) {
  requireValid(Array.isArray(accounts) && Array.isArray(values) && values.length === item.count)
  const owners = accounts.map((value) => {
    const account = asRecord(value)
    requireValid(account)
    return account
  })
  const rows = values.map((r) => parseReservation(r, item, owners, scope))
  requireValid(new Set(rows.map((r) => r.id)).size === rows.length)
  requireValid(new Set(rows.map((r) => r.unit)).size === rows.length)
  requireValid(rows.every((row) => item.units.includes(row.unit)))
  return rows
}
export async function getReview(scope: Scope, item: Review, signal: AbortSignal) {
  const data = await request(
    path(scope) +
      '/' +
      encodeURIComponent(item.reviewId) +
      '?projectId=' +
      encodeURIComponent(item.projectId),
    signal,
  )
  const row = asRecord(data.review)
  requireValid(
    row && row.reviewId === item.reviewId && row.projectId === item.projectId && row.userId === item.userId,
  )
  if (row.version !== item.version || row.status !== item.status || row.reason !== item.reason)
    throw new ReviewError('conflict')
  requireValid(row.taskId === item.taskId && row.model === item.model)
  const rows = checkedRows(row.reservations, data.accounts, item, scope)
  return {
    ...item,
    version: row.version,
    rows,
    consistent: asRecord(data.reconciliation)?.consistent === true,
  }
}
export type Detail = Awaited<ReturnType<typeof getReview>>

type ReviewLine = Detail['rows'][number]

export function lineUnit(row: ReviewLine) {
  return row.legacy ? '供应商费用（币种未知，原始单位 provider_fee_micros）' : usageUnit(row.unit)
}
export function lineText(row: ReviewLine, value: UsageAmount) {
  if (value === null) return '未知'
  return row.legacy && typeof value === 'number' ? String(value) : usageText(row.unit, value)
}
export function inYuan(row: ReviewLine) {
  return row.unit === feeUnit && !row.legacy
}

function approval(row: Detail['rows'][number], raw: string, reverse: boolean) {
  const reservationId = row.id
  if (inYuan(row)) {
    const amountCny = parseCnyInput(raw)
    if (!amountCny || (reverse && amountCny.amount === '0.000000')) return
    if (BigInt(amountCny.amount.replace('.', '')) > BigInt(Number.MAX_SAFE_INTEGER)) return
    return { reservationId, amountCny }
  }
  const amount = Number(raw)
  if (/^\d+$/u.test(raw) && Number.isSafeInteger(amount) && (!reverse || amount > 0))
    return { reservationId, amount }
  return undefined
}

function field(form: FormData, key: string) {
  const value = form.get(key)
  return typeof value === 'string' ? value.trim() : ''
}

function approvals(detail: Detail, action: Decision, form: FormData) {
  const result = []
  for (const row of detail.rows) {
    const raw = field(form, row.id)
    if (!raw && action === 'reverse') continue
    const amount = approval(row, raw, action === 'reverse')
    if (!amount) return
    result.push(amount)
  }
  if (result.length && result.length <= 32) return result
  return undefined
}

export function prepare(detail: Detail, entitlementId: string, action: Decision, form: FormData) {
  const reason = field(form, 'reason')
  const basis = field(form, 'basis')
  if (!reason || !basis) return
  const input = {
    projectId: detail.projectId,
    expectedVersion: detail.version,
    entitlementId,
    action,
    reason,
    basis,
    idempotencyKey: crypto.randomUUID(),
  }
  if (action === 'review' || action === 'release') return { ...input, amounts: undefined }
  const amounts = approvals(detail, action, form)
  if (amounts) return { ...input, amounts }
  return undefined
}
export type Intent = NonNullable<ReturnType<typeof prepare>>

function receipt(data: JsonRecord, detail: Detail, intent: Intent) {
  const action = asRecord(data.action)
  const after = { review: 'reviewed', release: 'released', settle: 'settled', reverse: 'reversed' }
  requireValid(action?.afterStatus === after[intent.action])
  requireValid(action && action.reviewId === detail.reviewId && action.taskId === detail.taskId)
  requireValid(action.action === intent.action && action.idempotencyKey === intent.idempotencyKey)
  requireValid(asRecord(data.review)?.reviewId === detail.reviewId && typeof data.replayed === 'boolean')
  return { replayed: data.replayed, consistent: asRecord(data.reconciliation)?.consistent === true }
}

export async function submitReview(scope: Scope, detail: Detail, intent: Intent, signal: AbortSignal) {
  const data = await request(
    path(scope) + '/' + encodeURIComponent(detail.reviewId) + '/actions',
    signal,
    intent,
  )
  return receipt(data, detail, intent)
}
