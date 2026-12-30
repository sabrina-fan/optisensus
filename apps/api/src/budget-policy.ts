import type { TaskScope } from './task-records.js'

export type BudgetWorkspace = Pick<TaskScope, 'workspaceId' | 'ownerNamespace' | 'workbench'>
export type BudgetMode = 'required' | 'unmetered' | 'missing'

export type BudgetUnconfiguredMode = 'deny' | 'allow'

const BUDGET_UNCONFIGURED_MODE_ENV = 'OPTISENSUS_BUDGET_UNCONFIGURED_MODE'

export function resolveBudgetUnconfiguredMode(
  env: Readonly<Record<string, string | undefined>> = process.env,
): BudgetUnconfiguredMode {
  const raw = env[BUDGET_UNCONFIGURED_MODE_ENV]?.trim()
  if (raw === undefined || raw === 'deny') return 'deny'
  if (raw === 'allow') return 'allow'
  throw new Error(`配置错误 ${BUDGET_UNCONFIGURED_MODE_ENV}: 仅支持 deny 或 allow`)
}

export function unconfiguredBudgetAllowed(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return resolveBudgetUnconfiguredMode(env) === 'allow'
}

export function modelMeterOnly(workbench: string): boolean {
  return (workbench === 'ic' || workbench === 'cy') && process.env.OPTISENSUS_MODEL_METER_ONLY === 'true'
}

export interface ReserveInput {
  readonly attemptId?: string
  readonly modelKeyDigest?: string
  readonly scope: TaskScope
  readonly userId: string
  readonly taskId: string
  readonly request: { readonly taskKind: string; readonly operation: string }
  readonly model?: string | null
  readonly expectedRuleId?: string | null
  readonly now: Date
}
