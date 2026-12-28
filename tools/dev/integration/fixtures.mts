import { createHash } from 'node:crypto'
import {
  assertTestDatabaseMarker,
  buildRuntimeEnv,
  createAuthService,
  createRuntimeDatabase,
  dropTestDatabase,
  provisionTestSpace,
  testDatabaseExists,
  syntheticBatch,
  type RecordDelegate,
  type RuntimeDatabase,
} from '../../../infrastructure/database/src/index.mts'
import type { BatchSecrets } from './batch-state.mts'
import { buildFixturePlan } from './fixture-rows.mts'
import { IDENTITIES, type IdentityKey } from './identities.mts'
import { IntegrationError } from './safety.mts'

type BusinessCounts = {
  authUsers: number
  workspaces: number
  memberships: number
  workbenchEntitlements: number
  projects: number
  assets: number
  assetVersionLinks: number
  assetReferences: number
  budgetAccounts: number
  pricingRules: number
  pricingRuleTerms: number
  businessTasks: number
  businessTaskEvents: number
  budgetReservations: number
  ledgerEntries: number
}

export type FixtureSeedSummary = {
  databaseName: string
  batchLabel: string
  provisioned: boolean
  createdAuthUsers: number
  createdRows: Record<string, number>
  createdTotal: number
  countsBefore: BusinessCounts
  countsAfter: BusinessCounts
  userIds: Record<IdentityKey, string>
}

export type BusinessPresence = {
  databaseExists: boolean
  counts: BusinessCounts
}

const DEFAULT_WEB_PORT = 3000

export function batchDatabaseName(runId: string): string {
  const digest = createHash('sha256').update(runId).digest('hex').slice(0, 16)
  return `optisensus_test_int_${digest}`
}

export function batchLabelOf(runId: string): string {
  const digest = createHash('sha256').update(runId).digest('hex').slice(0, 12)
  return `int${digest}`
}

function zeroCounts(): BusinessCounts {
  return {
    authUsers: 0,
    workspaces: 0,
    memberships: 0,
    workbenchEntitlements: 0,
    projects: 0,
    assets: 0,
    assetVersionLinks: 0,
    assetReferences: 0,
    budgetAccounts: 0,
    pricingRules: 0,
    pricingRuleTerms: 0,
    businessTasks: 0,
    businessTaskEvents: 0,
    budgetReservations: 0,
    ledgerEntries: 0,
  }
}

async function countRuntimeRows(db: RuntimeDatabase): Promise<BusinessCounts> {
  return {
    authUsers: await db.auth.user.count(),
    workspaces: await db.identity.workspace.count(),
    memberships: await db.identity.membership.count(),
    workbenchEntitlements: await db.identity.workbenchEntitlement.count(),
    projects: await db.project.project.count(),
    assets: await db.assets.asset.count(),
    assetVersionLinks: await db.assets.assetVersionLink.count(),
    assetReferences: await db.assets.assetReference.count(),
    budgetAccounts: await db.assets.budgetAccount.count(),
    pricingRules: await db.assets.pricingRule.count(),
    pricingRuleTerms: await db.assets.pricingRuleTerm.count(),
    businessTasks: await db.assets.businessTask.count(),
    businessTaskEvents: await db.assets.businessTaskEvent.count(),
    budgetReservations: await db.assets.budgetReservation.count(),
    ledgerEntries: await db.assets.ledgerEntry.count(),
  }
}

type AuthUserEnsured = {
  userIds: Record<IdentityKey, string>
  created: number
}

async function ensureAuthUsers(
  runtimeEnv: Record<string, string>,
  secrets: BatchSecrets,
  webPort: number,
): Promise<AuthUserEnsured> {
  const authUrl = runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL
  if (authUrl === undefined) {
    throw new IntegrationError('RUNTIME_ENV_INVALID', '业务运行环境缺少 auth 数据库地址')
  }
  const baseURL = `http://127.0.0.1:${webPort}`
  const auth = await createAuthService({
    authUrl,
    sessionSecret: secrets.sessionSecret,
    baseURL,
    trustedOrigins: [baseURL],
    cookieSecure: false,
  })
  const runtimeDb = await createRuntimeDatabase(runtimeEnv)
  try {
    const userIds = {} as Record<IdentityKey, string>
    let created = 0
    for (const identity of IDENTITIES) {
      let user = await auth.findUserByEmail(identity.email)
      if (user === null) {
        user = await auth.createUser({
          email: identity.email,
          name: identity.name,
          password: secrets.identityPasswords[identity.key],
        })
        created += 1
      }
      if (user.mustChangePassword) {
        await runtimeDb.auth.user.update({
          where: { id: user.id },
          data: { mustChangePassword: false },
        })
      }
      userIds[identity.key] = user.id
    }
    return { userIds, created }
  } finally {
    await runtimeDb.disconnect().catch(() => undefined)
    await auth.disconnect().catch(() => undefined)
  }
}

async function ensureRows(
  delegate: RecordDelegate,
  rows: readonly Record<string, unknown>[],
): Promise<number> {
  let created = 0
  for (const row of rows) {
    const existing = await delegate.findUnique({ where: { id: row.id } })
    if (existing !== null) continue
    await delegate.create({ data: row })
    created += 1
  }
  return created
}

async function seedFixtureRows(
  db: RuntimeDatabase,
  rows: ReturnType<typeof buildFixturePlan>['rows'],
): Promise<Record<string, number>> {
  return {
    workspaces: await ensureRows(db.identity.workspace, rows.workspaces),
    workbenchEntitlements: await ensureRows(db.identity.workbenchEntitlement, rows.workbenchEntitlements),
    memberships: await ensureRows(db.identity.membership, rows.memberships),
    projects: await ensureRows(db.project.project, rows.projects),
    assets: await ensureRows(db.assets.asset, rows.assets),
    assetVersionLinks: await ensureRows(db.assets.assetVersionLink, rows.assetVersionLinks),
    assetReferences: await ensureRows(db.assets.assetReference, rows.assetReferences),
    budgetAccounts: await ensureRows(db.assets.budgetAccount, rows.budgetAccounts),
    pricingRules: await ensureRows(db.assets.pricingRule, rows.pricingRules),
    pricingRuleTerms: await ensureRows(db.assets.pricingRuleTerm, rows.pricingRuleTerms),
  }
}

export type ProvisionBusinessInput = {
  runId: string
  secrets: BatchSecrets
  webPort?: number
}

export async function provisionAndSeedBusiness(input: ProvisionBusinessInput): Promise<FixtureSeedSummary> {
  const { runId, secrets } = input
  const databaseName = batchDatabaseName(runId)
  const batchLabel = batchLabelOf(runId)
  const existed = await testDatabaseExists(secrets.adminUrl, databaseName)
  if (!existed) {
    await provisionTestSpace({
      adminUrl: secrets.adminUrl,
      database: databaseName,
      passwords: secrets.rolePasswords,
      batch: syntheticBatch(batchLabel),
    })
  } else {
    await assertTestDatabaseMarker(secrets.adminUrl, databaseName)
  }
  const runtimeEnv = buildRuntimeEnv(secrets.adminUrl, databaseName, secrets.rolePasswords)
  const auth = await ensureAuthUsers(runtimeEnv, secrets, input.webPort ?? DEFAULT_WEB_PORT)
  const plan = buildFixturePlan(runId, auth.userIds)
  const db = await createRuntimeDatabase(runtimeEnv)
  try {
    const countsBefore = await countRuntimeRows(db)
    const createdRows = await seedFixtureRows(db, plan.rows)
    const countsAfter = await countRuntimeRows(db)
    const createdTotal = Object.values(createdRows).reduce((sum, value) => sum + value, 0)
    return {
      databaseName,
      batchLabel,
      provisioned: !existed,
      createdAuthUsers: auth.created,
      createdRows,
      createdTotal,
      countsBefore,
      countsAfter,
      userIds: auth.userIds,
    }
  } finally {
    await db.disconnect()
  }
}

export async function inspectBusinessPresence(
  adminUrl: string,
  rolePasswords: BatchSecrets['rolePasswords'],
  databaseName: string,
): Promise<BusinessPresence> {
  if (!(await testDatabaseExists(adminUrl, databaseName))) {
    return { databaseExists: false, counts: zeroCounts() }
  }
  const runtimeEnv = buildRuntimeEnv(adminUrl, databaseName, rolePasswords)
  const db = await createRuntimeDatabase(runtimeEnv)
  try {
    return { databaseExists: true, counts: await countRuntimeRows(db) }
  } finally {
    await db.disconnect()
  }
}

export type DropDatabaseResult = { dropped: boolean; alreadyAbsent: boolean }

export async function dropBatchDatabase(
  adminUrl: string,
  runId: string,
  databaseName: string,
): Promise<DropDatabaseResult> {
  const expected = batchDatabaseName(runId)
  if (databaseName !== expected) {
    throw new IntegrationError(
      'DATABASE_TARGET_MISMATCH',
      '业务数据库名与本次 testRunId 派生值不一致，拒绝清理',
    )
  }
  if (!(await testDatabaseExists(adminUrl, databaseName))) {
    return { dropped: false, alreadyAbsent: true }
  }
  await dropTestDatabase(adminUrl, databaseName)
  if (await testDatabaseExists(adminUrl, databaseName)) {
    throw new IntegrationError('DATABASE_DROP_FAILED', '业务测试数据库仍存在，清理未完成')
  }
  return { dropped: true, alreadyAbsent: false }
}
