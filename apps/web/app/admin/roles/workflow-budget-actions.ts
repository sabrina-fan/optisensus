'use server'
import { managesBudget } from './workflow-budget-access.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import { readCny } from '../../../lib/cny.ts'
import { feeUnit } from '../../../lib/usage-amount.ts'
import { bench, id, request, rolePath, rows } from './access.ts'
import { openingBudgetRequest } from './workflow-budget-client.ts'
import { describe, model, values, type Change, type Limits, type Scope } from './workflow-budget.ts'

const denied = '授权或开通状态已变化，请刷新后核对本台权限。'
const uncertain = '未能确认保存结果，请先核对账户或联系管理员查证定价，切勿重复提交。'
// 同进程拒绝重复提交。跨实例开户由业务端唯一约束保护。
const saving = new Set<string>()
const compute = 'compute_ms'
type Result = { error: string } | { limits: Limits; message: string }
function base(scope: Scope) {
  return '/v1/workbench/workspaces/' + id(scope.space) + '/workbenches/' + bench(scope.workbench) + '/usage/'
}
async function authorized(scope: Scope, userId: string) {
  if (!(await managesBudget(scope))) return false
  const roles = await request(rolePath(scope.space))
  if (!roles?.ok) return false
  const active = rows(roles.data?.workbenches).find(
    (row) => row.workbench === scope.workbench && row.entitlementId === id(scope.entitlementId),
  )
  return (
    !!active &&
    rows(active.members).some((m) => m.userId === userId && (m.role === 'admin' || m.role === 'member'))
  )
}

function amount(row: Record<string, unknown>) {
  const value = readCny(row.limitAmountCny, row.limitAmount)
  if (row.feeCurrency !== 'CNY' || !value) throw Error('历史账户币种待核')
  return value.amount
}
function limitsOf(accounts: unknown, scope: Scope, userId: string): Limits {
  const result: Limits = { fee: null, time: null }
  for (const row of rows(accounts)) {
    if (
      row.workspaceId !== scope.space ||
      row.workbench !== scope.workbench ||
      row.userId !== userId ||
      row.model !== model
    )
      throw Error('范围不符')
    if (row.unit === feeUnit) result.fee = amount(row)
    if (row.unit === compute) {
      if (typeof row.limitAmount !== 'number' || !Number.isSafeInteger(row.limitAmount))
        throw Error('上限无效')
      result.time = row.limitAmount
    }
  }
  return result
}
export async function loadLimits(scope: Scope, userId: string): Promise<Result> {
  const path = base(scope) + 'summary?' + new URLSearchParams({ userId: id(userId), model })
  if (!(await authorized(scope, userId))) return { error: denied }
  const r = await request(path)
  if (!r?.ok) return { error: r?.status === 403 ? denied : '账户未能读取，请刷新重试。' }
  try {
    return { limits: limitsOf(r.data?.accounts, scope, userId), message: '' }
  } catch {
    return { error: '已有账户的币种或范围待核，请联系管理员。未修改已有账户。' }
  }
}

function failed(status?: number): Result {
  return { error: status === 403 ? denied : uncertain }
}

function openingFailure(status?: number): Result {
  if (status === 409) return { error: '开户冲突，请刷新核对。未修改已有账户。' }
  return failed(status)
}

async function open(
  scope: Scope,
  userId: string,
  limits: Limits,
  change: Exclude<Change, { kind: 'price' }>,
): Promise<Result> {
  if (limits[change.kind] !== null) return { error: '账户已存在，请刷新核对。未修改已有账户。' }
  const { fee, time } = values(change)
  const fields = fee ? { unit: feeUnit, limitAmountCny: fee } : { unit: compute, limitAmount: time }
  const opening = openingBudgetRequest(scope, userId, fields)
  const r = await request(opening.path, opening.body, opening.method)
  if (!r?.ok || !r.data) return openingFailure(r?.status)
  const saved = limitsOf([r.data.account], scope, userId)
  if (saved[change.kind] !== (fee?.amount ?? time)) return { error: uncertain }
  return {
    limits: { ...limits, [change.kind]: saved[change.kind] },
    message: '已开通 · ' + describe(change, scope.workbench),
  }
}

function matchesTerms(input: unknown, change: Change) {
  const terms = rows(input)
  if (terms.length !== 2 || terms.some((t) => t.multiplierNumerator !== 1 || t.multiplierDenominator !== 1))
    return false
  const money = terms.find((t) => t.unit === feeUnit)
  const ms = terms.find((t) => t.unit === compute)
  const { fee, time } = values(change)
  return (
    money?.feeCurrency === 'CNY' &&
    ms &&
    ms.estimateAmount === time &&
    readCny(money.estimateAmountCny, money.estimateAmount)?.amount === fee?.amount
  )
}
function matchesRule(rule: Record<string, unknown>, scope: Scope, task: string) {
  return (
    rule.workspaceId === scope.space &&
    rule.workbench === scope.workbench &&
    rule.model === model &&
    rule.operation === 'media.frame' &&
    rule.taskKind === task &&
    rule.active === true &&
    Number.isSafeInteger(rule.version)
  )
}
async function publish(
  scope: Scope,
  limits: Limits,
  change: Extract<Change, { kind: 'price' }>,
): Promise<Result> {
  if (limits.fee === null || limits.time === null) return { error: '请先开通两个账户。' }
  const { fee, time } = values(change)
  const rate = { multiplierNumerator: 1, multiplierDenominator: 1 }
  const terms = [
    { unit: feeUnit, estimateAmountCny: fee, ...rate },
    { unit: compute, estimateAmount: time, ...rate },
  ]
  const r = await request(base(scope) + 'pricing-rules', {
    entitlementId: scope.entitlementId,
    model,
    taskKind: change.task,
    operation: 'media.frame',
    terms,
  })
  if (!r?.ok) return failed(r?.status)
  const rule = asRecord(r.data?.rule)
  if (!rule || !matchesRule(rule, scope, change.task) || !matchesTerms(rule.terms, change)) return failed()
  return {
    limits,
    message: '已发布本台定价 v' + String(rule.version) + ' · ' + describe(change, scope.workbench),
  }
}
export async function saveBudget(scope: Scope, userId: string, change: Change): Promise<Result> {
  if (!describe(change, bench(scope.workbench))) return { error: '输入无效，请核对。' }
  const target = change.kind === 'price' ? ['price', change.task] : [id(userId), change.kind]
  const key = JSON.stringify([id(scope.space), scope.workbench, ...target])
  if (saving.has(key)) return { error: '该配置正在保存，请稍后刷新核对。' }
  saving.add(key)
  try {
    const latest = await loadLimits(scope, userId)
    if ('error' in latest) return latest
    const saved =
      change.kind === 'price'
        ? await publish(scope, latest.limits, change)
        : await open(scope, userId, latest.limits, change)
    if ('error' in saved) return saved
    if (!(await authorized(scope, userId))) return { error: uncertain }
    return saved
  } finally {
    saving.delete(key)
  }
}
