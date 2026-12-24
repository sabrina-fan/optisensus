export type IdentityKey = 'ic' | 'cy' | 'jm' | 'multi'
export type Workbench = 'ic' | 'cy' | 'jm'

export type IdentitySpec = {
  key: IdentityKey
  email: string
  name: string
  workbenches: readonly Workbench[]
}

export const IDENTITIES: readonly IdentitySpec[] = [
  { key: 'ic', email: 'test-ic-owner@example.test', name: '测试·无限画布负责人', workbenches: ['ic'] },
  { key: 'cy', email: 'test-cy-owner@example.test', name: '测试·CY 负责人', workbenches: ['cy'] },
  { key: 'jm', email: 'test-jm-owner@example.test', name: '测试·即梦负责人', workbenches: ['jm'] },
  {
    key: 'multi',
    email: 'test-multi-owner@example.test',
    name: '测试·多工作台负责人',
    workbenches: ['ic', 'cy', 'jm'],
  },
]

export const ASSET_NAME = '合成样片·同名异版'
export const TASK_KIND = 'node_frame'
export const TASK_OPERATION = 'media.frame'
export const PRICING_MODEL = 'frame-model-v1'
export const BUDGET_UNITS = ['provider_fee_micros', 'compute_ms'] as const
export const FIXTURE_TIMESTAMP = '2026-12-24T00:00:00.000Z'
export const WORKBENCH_LABELS: Readonly<Record<Workbench, string>> = {
  ic: 'IC 工作台',
  cy: 'CY 工作台',
  jm: 'JM 工作台',
}

export type ScopeIds = {
  runId: string
  identityKey: IdentityKey
  workbench: Workbench
  workspaceId: string
  membershipId: string
  entitlementId: string
  ownerNamespace: string
  projectId: string
  assetId: string
  versionLinkId: (version: 1 | 2) => string
  platformVersionId: (version: 1 | 2) => string
  referenceId: string
  holderId: string
  budgetAccountId: (unit: string) => string
  pricingRuleId: string
  pricingRuleTermId: (unit: string) => string
}

export function workspaceIdOf(runId: string, identityKey: IdentityKey): string {
  return `ws_${runId}_${identityKey}`
}

export function scopeIdsOf(runId: string, identityKey: IdentityKey, workbench: Workbench): ScopeIds {
  return {
    runId,
    identityKey,
    workbench,
    workspaceId: workspaceIdOf(runId, identityKey),
    membershipId: `mem_${runId}_${identityKey}`,
    entitlementId: `ent_${runId}_${identityKey}_${workbench}`,
    ownerNamespace: `ns_${runId}_${identityKey}_${workbench}`,
    projectId: `proj_${runId}_${identityKey}_${workbench}`,
    assetId: `asset_${runId}_${identityKey}_${workbench}`,
    versionLinkId: (version) => `avl_${runId}_${identityKey}_${workbench}_v${version}`,
    platformVersionId: (version) => `av_${runId}_${identityKey}_${workbench}_v${version}`,
    referenceId: `aref_${runId}_${identityKey}_${workbench}`,
    holderId: `ref_${runId}_${identityKey}_${workbench}`,
    budgetAccountId: (unit) => `bacct_${runId}_${identityKey}_${workbench}_${unit}`,
    pricingRuleId: `prule_${runId}_${identityKey}_${workbench}_v1`,
    pricingRuleTermId: (unit) => `ptrm_${runId}_${identityKey}_${workbench}_${unit}`,
  }
}
