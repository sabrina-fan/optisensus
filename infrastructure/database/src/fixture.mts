import { clientForRole, type RuntimeDatabase } from './prisma.mts'
import { OWNERSHIP } from './roles.mts'

type Row = Record<string, unknown>

export type SyntheticBatch = {
  label: string
  names: {
    user: string
    organization: string
    project: string
    asset: string
  }
  auth: {
    user: Row
    session: Row
    account: Row
    verification: Row
    organization: Row
    member: Row
    invitation: Row
    passwordResetRequest: Row
  }
  business: {
    workspace: Row
    membership: Row
    invitation: Row
    entitlements: Row[]
    projects: Row[]
    assets: Row[]
  }
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'
const EXPIRES_AT = '2030-01-01T00:00:00.000Z'
const OWNER_NAMESPACE_PREFIX = 'synthetic-owner'
const USER_EMAIL = 'fixture-owner@example.test'
const INVITEE_EMAIL = 'invitee@example.test'
const WORKSPACE_SLUG = 'synthetic-workspace'

function assertLabel(label: string): void {
  if (!/^[a-z0-9]+$/.test(label)) throw new Error(`合成批次标签无效: ${label}`)
}

function sessionRow(label: string, userId: string): Row {
  return {
    id: `session-${label}`,
    userId,
    token: `token-${label}`,
    expiresAt: EXPIRES_AT,
    ipAddress: null,
    userAgent: null,
    impersonatedBy: null,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function personalRows(label: string, names: SyntheticBatch['names']) {
  const userId = `user-${label}`
  const user: Row = {
    id: userId,
    name: names.user,
    email: USER_EMAIL,
    emailVerified: true,
    image: null,
    mustChangePassword: true,
    role: 'user',
    banned: false,
    banReason: null,
    banExpires: null,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
  const session = sessionRow(label, userId)
  const account: Row = {
    id: `account-${label}`,
    userId,
    accountId: `account-${label}`,
    providerId: 'credential',
    accessToken: null,
    refreshToken: null,
    idToken: null,
    accessTokenExpiresAt: null,
    refreshTokenExpiresAt: null,
    scope: null,
    password: null,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
  const verification: Row = {
    id: `verification-${label}`,
    identifier: `verify-${label}`,
    value: `value-${label}`,
    expiresAt: EXPIRES_AT,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
  const passwordResetRequest: Row = {
    id: `password-reset-${label}`,
    userId,
    status: 'pending',
    tokenHash: null,
    expiresAt: null,
    requestedAt: CREATED_AT,
    reviewedAt: null,
    reviewedBy: null,
    consumedAt: null,
  }
  return { user, session, account, verification, passwordResetRequest }
}

function organizationRows(label: string, names: SyntheticBatch['names']) {
  const userId = `user-${label}`
  const organizationId = `org-${label}`
  const organization: Row = {
    id: organizationId,
    name: names.organization,
    slug: WORKSPACE_SLUG,
    logo: null,
    metadata: null,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
  const member: Row = {
    id: `member-${label}`,
    organizationId,
    userId,
    role: 'owner',
    createdAt: CREATED_AT,
  }
  const invitation: Row = {
    id: `invitation-${label}`,
    organizationId,
    email: INVITEE_EMAIL,
    role: 'member',
    status: 'pending',
    expiresAt: EXPIRES_AT,
    inviterId: userId,
    createdAt: CREATED_AT,
  }
  return { organization, member, invitation }
}

function authRows(label: string, names: SyntheticBatch['names']): SyntheticBatch['auth'] {
  return {
    ...personalRows(label, names),
    ...organizationRows(label, names),
  }
}

function businessWorkspaceRows(
  label: string,
  workspaceName: string,
): { workspace: Row; membership: Row; invitation: Row } {
  const workspaceId = `workspace-${label}`
  const userId = `user-${label}`
  const workspace: Row = {
    id: workspaceId,
    name: workspaceName,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
  const membership: Row = {
    id: `membership-${label}`,
    workspaceId,
    userId,
    role: 'owner',
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
  const invitation: Row = {
    id: `business-invitation-${label}`,
    workspaceId,
    email: INVITEE_EMAIL,
    role: 'member',
    status: 'pending',
    invitedByUserId: userId,
    createdAt: CREATED_AT,
    acceptedAt: null,
    acceptedByUserId: null,
    revokedAt: null,
  }
  return { workspace, membership, invitation }
}

function businessRows(label: string, names: SyntheticBatch['names']): SyntheticBatch['business'] {
  const workspaceRows = businessWorkspaceRows(label, names.organization)
  const workspaceId = `workspace-${label}`
  const ownerNamespace = (workbench: string): string => `${OWNER_NAMESPACE_PREFIX}-${label}-${workbench}`
  const entitlement = (workbench: string): Row => ({
    id: `entitlement-${label}-${workbench}`,
    workspaceId,
    ownerNamespace: ownerNamespace(workbench),
    workbench,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  })
  const project = (workbench: string): Row => ({
    id: `project-${label}-${workbench}`,
    workspaceId,
    ownerNamespace: ownerNamespace(workbench),
    workbench,
    name: names.project,
    version: 1,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  })
  const asset = (workbench: string): Row => ({
    id: `asset-${label}-${workbench}`,
    workspaceId,
    ownerNamespace: ownerNamespace(workbench),
    name: names.asset,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  })
  return {
    ...workspaceRows,
    entitlements: ['ic', 'cy', 'jm'].map(entitlement),
    projects: ['ic', 'cy'].map(project),
    assets: ['ic', 'cy'].map(asset),
  }
}

export function syntheticBatch(label: string): SyntheticBatch {
  assertLabel(label)
  const names = {
    user: '测试用户',
    organization: '合成工作空间',
    project: '同名合成项目',
    asset: '同名合成素材',
  }
  return {
    label,
    names,
    auth: authRows(label, names),
    business: businessRows(label, names),
  }
}

export function batchRows(batch: SyntheticBatch): Record<string, Row[]> {
  return {
    'auth.user': [batch.auth.user],
    'auth.session': [batch.auth.session],
    'auth.account': [batch.auth.account],
    'auth.verification': [batch.auth.verification],
    'auth.organization': [batch.auth.organization],
    'auth.member': [batch.auth.member],
    'auth.invitation': [batch.auth.invitation],
    'auth.password_reset_request': [batch.auth.passwordResetRequest],
    'business.workspaces': [batch.business.workspace],
    'business.memberships': [batch.business.membership],
    'business.invitations': [batch.business.invitation],
    'business.workbench_entitlements': batch.business.entitlements,
    'business.projects': batch.business.projects,
    'business.assets': batch.business.assets,
  }
}

type Seeder = {
  create(args: { data: Row }): Promise<unknown>
}

function seederOf(client: object, name: string): Seeder {
  const candidate = (client as Record<string, unknown>)[name]
  if (
    typeof candidate !== 'object' ||
    candidate === null ||
    typeof (candidate as { create?: unknown }).create !== 'function'
  ) {
    throw new Error(`Prisma 客户端缺少模型委托 ${name}`)
  }
  return candidate as Seeder
}

export async function seedSyntheticBatch(db: RuntimeDatabase, batch: SyntheticBatch): Promise<void> {
  const rows = batchRows(batch)
  for (const entry of OWNERSHIP) {
    const seeder = seederOf(clientForRole(db, entry.role), entry.delegate)
    for (const data of rows[`${entry.schema}.${entry.table}`] ?? []) {
      await seeder.create({ data })
    }
  }
}
