import { createHash } from 'node:crypto'
import {
  ASSET_NAME,
  BUDGET_UNITS,
  FIXTURE_TIMESTAMP,
  IDENTITIES,
  PRICING_MODEL,
  TASK_KIND,
  TASK_OPERATION,
  WORKBENCH_LABELS,
  scopeIdsOf,
  workspaceIdOf,
  type IdentityKey,
  type IdentitySpec,
  type Workbench,
} from './identities.mts'

type Row = Record<string, unknown>

type FixtureVersion = {
  versionNumber: 1 | 2
  versionId: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
}

export type FixtureScope = {
  identityKey: IdentityKey
  email: string
  userId: string
  workbench: Workbench
  workbenchLabel: string
  workspaceId: string
  workspaceName: string
  ownerNamespace: string
  projectId: string
  projectName: string
  assetId: string
  assetName: string
  versions: FixtureVersion[]
  budgetAccountIds: { unit: string; id: string }[]
  pricingRuleId: string
}

export type FixtureRows = {
  workspaces: Row[]
  memberships: Row[]
  workbenchEntitlements: Row[]
  projects: Row[]
  assets: Row[]
  assetVersionLinks: Row[]
  assetReferences: Row[]
  budgetAccounts: Row[]
  pricingRules: Row[]
  pricingRuleTerms: Row[]
}

const VERSION_BYTE_SIZE = 24
const BUDGET_LIMIT = 100_000n
const ESTIMATES: Readonly<Record<string, bigint>> = {
  provider_fee_micros: 300n,
  compute_ms: 1000n,
}
const VERSION_NUMBERS: readonly (1 | 2)[] = [1, 2]

function versionSha(runId: string, identityKey: IdentityKey, workbench: Workbench, version: 1 | 2): string {
  return createHash('sha256')
    .update(`${runId}:${identityKey}:${workbench}:v${version}:synthetic-png`)
    .digest('hex')
}

function versionRow(
  runId: string,
  identityKey: IdentityKey,
  workbench: Workbench,
  version: 1 | 2,
): FixtureVersion {
  const ids = scopeIdsOf(runId, identityKey, workbench)
  return {
    versionNumber: version,
    versionId: ids.platformVersionId(version),
    sha256: versionSha(runId, identityKey, workbench, version),
    byteSize: VERSION_BYTE_SIZE,
    contentType: 'image/png',
    fileName: `synthetic-${identityKey}-${workbench}-v${version}.png`,
  }
}

type ScopeRowContext = {
  runId: string
  userId: string
  scope: FixtureScope
  ids: ReturnType<typeof scopeIdsOf>
  timestamps: { createdAt: string; updatedAt: string }
  v1: FixtureVersion
  v2: FixtureVersion
  linkIds: string[]
  currentLink: string
}

function buildScopeContext(runId: string, userId: string, scope: FixtureScope): ScopeRowContext {
  const identityKey = scope.identityKey
  const workbench = scope.workbench
  const ids = scopeIdsOf(runId, identityKey, workbench)
  const linkIds = VERSION_NUMBERS.map((version) => ids.versionLinkId(version))
  return {
    runId,
    userId,
    scope,
    ids,
    timestamps: { createdAt: FIXTURE_TIMESTAMP, updatedAt: FIXTURE_TIMESTAMP },
    v1: versionRow(runId, identityKey, workbench, 1),
    v2: versionRow(runId, identityKey, workbench, 2),
    linkIds,
    currentLink: linkIds[1] ?? ids.versionLinkId(2),
  }
}

function entitlementRows(context: ScopeRowContext): Row[] {
  const { ids, scope, timestamps } = context
  return [
    {
      id: ids.entitlementId,
      workspaceId: ids.workspaceId,
      ownerNamespace: ids.ownerNamespace,
      workbench: scope.workbench,
      ...timestamps,
    },
  ]
}

function projectRows(context: ScopeRowContext): Row[] {
  const { ids, scope, timestamps } = context
  return [
    {
      id: ids.projectId,
      workspaceId: ids.workspaceId,
      ownerNamespace: ids.ownerNamespace,
      workbench: scope.workbench,
      name: scope.projectName,
      version: 1,
      ...timestamps,
    },
  ]
}

function assetRows(context: ScopeRowContext): Row[] {
  const { ids, scope, timestamps, currentLink } = context
  return [
    {
      id: ids.assetId,
      workspaceId: ids.workspaceId,
      ownerNamespace: ids.ownerNamespace,
      projectId: ids.projectId,
      name: scope.assetName,
      category: 'image',
      purpose: 'reference',
      status: 'active',
      currentVersionLinkId: currentLink,
      ...timestamps,
    },
  ]
}

function versionLinkRows(context: ScopeRowContext): Row[] {
  const { runId, scope, ids, v1, v2, linkIds } = context
  return [
    { ...linkRow(runId, scope, ids, 1, v1), id: linkIds[0], platformVersionId: v1.versionId },
    { ...linkRow(runId, scope, ids, 2, v2), id: linkIds[1], platformVersionId: v2.versionId },
  ]
}

function referenceRows(context: ScopeRowContext): Row[] {
  const { ids, timestamps, currentLink, v2 } = context
  return [
    {
      id: ids.referenceId,
      assetId: ids.assetId,
      versionLinkId: currentLink,
      platformVersionId: v2.versionId,
      projectId: ids.projectId,
      workspaceId: ids.workspaceId,
      ownerNamespace: ids.ownerNamespace,
      holderId: ids.holderId,
      state: 'active',
      ...timestamps,
    },
  ]
}

function budgetAccountRows(context: ScopeRowContext): Row[] {
  const { userId, scope, ids, timestamps } = context
  return BUDGET_UNITS.map((unit) => ({
    id: ids.budgetAccountId(unit),
    workspaceId: ids.workspaceId,
    ownerNamespace: ids.ownerNamespace,
    workbench: scope.workbench,
    userId,
    model: PRICING_MODEL,
    unit,
    feeCurrency: unit === 'provider_fee_micros' ? 'CNY' : null,
    limitAmount: BUDGET_LIMIT,
    reservedAmount: 0n,
    settledAmount: 0n,
    reversedAmount: 0n,
    version: 1,
    ...timestamps,
  }))
}

function pricingRuleRows(context: ScopeRowContext): Row[] {
  const { scope, ids, timestamps } = context
  return [
    {
      id: ids.pricingRuleId,
      workspaceId: ids.workspaceId,
      ownerNamespace: ids.ownerNamespace,
      workbench: scope.workbench,
      taskKind: TASK_KIND,
      operation: TASK_OPERATION,
      model: PRICING_MODEL,
      version: 1,
      active: true,
      ...timestamps,
    },
  ]
}

function pricingRuleTermRows(context: ScopeRowContext): Row[] {
  const { ids } = context
  return BUDGET_UNITS.map((unit) => ({
    id: ids.pricingRuleTermId(unit),
    ruleId: ids.pricingRuleId,
    unit,
    feeCurrency: unit === 'provider_fee_micros' ? 'CNY' : null,
    estimateAmount: ESTIMATES[unit] ?? 1n,
    multiplierNumerator: 1n,
    multiplierDenominator: 1n,
    createdAt: FIXTURE_TIMESTAMP,
  }))
}

function scopeRows(
  runId: string,
  userId: string,
  scope: FixtureScope,
): Omit<FixtureRows, 'workspaces' | 'memberships'> {
  const context = buildScopeContext(runId, userId, scope)
  return {
    workbenchEntitlements: entitlementRows(context),
    projects: projectRows(context),
    assets: assetRows(context),
    assetVersionLinks: versionLinkRows(context),
    assetReferences: referenceRows(context),
    budgetAccounts: budgetAccountRows(context),
    pricingRules: pricingRuleRows(context),
    pricingRuleTerms: pricingRuleTermRows(context),
  }
}

function linkRow(
  runId: string,
  scope: FixtureScope,
  ids: ReturnType<typeof scopeIdsOf>,
  version: 1 | 2,
  fixture: FixtureVersion,
): Row {
  return {
    assetId: scope.assetId,
    workspaceId: ids.workspaceId,
    ownerNamespace: ids.ownerNamespace,
    platformUploadId: `upl_${runId}_${scope.identityKey}_${scope.workbench}_v${version}`,
    sha256: fixture.sha256,
    byteSize: BigInt(fixture.byteSize),
    contentType: fixture.contentType,
    fileName: fixture.fileName,
    versionNumber: fixture.versionNumber,
    createdAt: FIXTURE_TIMESTAMP,
  }
}

function emptyFixtureRows(): FixtureRows {
  return {
    workspaces: [],
    memberships: [],
    workbenchEntitlements: [],
    projects: [],
    assets: [],
    assetVersionLinks: [],
    assetReferences: [],
    budgetAccounts: [],
    pricingRules: [],
    pricingRuleTerms: [],
  }
}

function workspaceRow(runId: string, identity: (typeof IDENTITIES)[number]): Row {
  return {
    id: workspaceIdOf(runId, identity.key),
    name: `合成联调空间·${identity.key}`,
    createdAt: FIXTURE_TIMESTAMP,
    updatedAt: FIXTURE_TIMESTAMP,
  }
}

function membershipRow(runId: string, identity: (typeof IDENTITIES)[number], userId: string): Row {
  return {
    id: `mem_${runId}_${identity.key}`,
    workspaceId: workspaceIdOf(runId, identity.key),
    userId,
    workbenchRoles: Object.fromEntries(
      identity.workbenches.map((workbench) => [
        scopeIdsOf(runId, identity.key, workbench).entitlementId,
        'admin',
      ]),
    ),
    createdAt: FIXTURE_TIMESTAMP,
    updatedAt: FIXTURE_TIMESTAMP,
  }
}

function scopeOf(
  runId: string,
  identity: (typeof IDENTITIES)[number],
  userId: string,
  workbench: IdentitySpec['workbenches'][number],
): FixtureScope {
  const ids = scopeIdsOf(runId, identity.key, workbench)
  return {
    identityKey: identity.key,
    email: identity.email,
    userId,
    workbench,
    workbenchLabel: WORKBENCH_LABELS[workbench],
    workspaceId: ids.workspaceId,
    workspaceName: `合成联调空间·${identity.key}`,
    ownerNamespace: ids.ownerNamespace,
    projectId: ids.projectId,
    projectName: `联调项目·${identity.key}·${workbench}`,
    assetId: ids.assetId,
    assetName: ASSET_NAME,
    versions: [versionRow(runId, identity.key, workbench, 1), versionRow(runId, identity.key, workbench, 2)],
    budgetAccountIds: BUDGET_UNITS.map((unit) => ({ unit, id: ids.budgetAccountId(unit) })),
    pricingRuleId: ids.pricingRuleId,
  }
}

function appendScopedRows(rows: FixtureRows, scoped: Omit<FixtureRows, 'workspaces' | 'memberships'>): void {
  rows.workbenchEntitlements.push(...scoped.workbenchEntitlements)
  rows.projects.push(...scoped.projects)
  rows.assets.push(...scoped.assets)
  rows.assetVersionLinks.push(...scoped.assetVersionLinks)
  rows.assetReferences.push(...scoped.assetReferences)
  rows.budgetAccounts.push(...scoped.budgetAccounts)
  rows.pricingRules.push(...scoped.pricingRules)
  rows.pricingRuleTerms.push(...scoped.pricingRuleTerms)
}

export function buildFixturePlan(
  runId: string,
  userIds: Readonly<Record<IdentityKey, string>>,
): { rows: FixtureRows; scopes: FixtureScope[] } {
  const rows = emptyFixtureRows()
  const scopes: FixtureScope[] = []
  for (const identity of IDENTITIES) {
    const userId = userIds[identity.key]
    rows.workspaces.push(workspaceRow(runId, identity))
    rows.memberships.push(membershipRow(runId, identity, userId))
    for (const workbench of identity.workbenches) {
      const scope = scopeOf(runId, identity, userId, workbench)
      scopes.push(scope)
      appendScopedRows(rows, scopeRows(runId, userId, scope))
    }
  }
  return { rows, scopes }
}
