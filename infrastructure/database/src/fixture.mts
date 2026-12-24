import { clientForRole, type RuntimeDatabase } from './prisma.mts'
import { OWNERSHIP } from './roles.mts'
import { templateFixtureRows } from './fixture-templates.mts'
import { canvasFixtureRows } from './fixture-canvas.mts'
import { bookFixtureRows } from './fixture-books.mts'
import { importsFixtureRows } from './fixture-imports.mts'
import { deliveryFixtureRows } from './fixture-deliveries.mts'
import { promptFixtureRows } from './fixture-prompts.mts'
import { taskFixtureRows } from './fixture-tasks.mts'

type Row = Record<string, unknown>
type GeneratedFixtureRows = ReturnType<typeof templateFixtureRows> &
  ReturnType<typeof canvasFixtureRows> &
  ReturnType<typeof bookFixtureRows> &
  ReturnType<typeof importsFixtureRows> &
  ReturnType<typeof deliveryFixtureRows> &
  ReturnType<typeof taskFixtureRows> &
  ReturnType<typeof promptFixtureRows>

export type SyntheticBatch = {
  label: string
  names: Record<'user' | 'organization' | 'project' | 'asset', string>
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
    uploadIntents: Row[]
    versionLinks: Row[]
    references: Row[]
    holdOutbox: Row[]
  } & GeneratedFixtureRows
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
  return { ...personalRows(label, names), ...organizationRows(label, names) }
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

type BusinessSeed = {
  label: string
  names: SyntheticBatch['names']
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const seedBase = (seed: BusinessSeed, workbench: string) => ({
  workspaceId: seed.workspaceId,
  ownerNamespace: seed.ownerNamespace(workbench),
  createdAt: CREATED_AT,
  updatedAt: UPDATED_AT,
})

function seedEntitlement(seed: BusinessSeed, workbench: string): Row {
  return {
    id: `entitlement-${seed.label}-${workbench}`,
    ...seedBase(seed, workbench),
    workbench,
  }
}

function seedProject(seed: BusinessSeed, workbench: string): Row {
  return {
    id: `project-${seed.label}-${workbench}`,
    ...seedBase(seed, workbench),
    workbench,
    name: seed.names.project,
    version: 1,
  }
}

type AssetSeed = BusinessSeed & {
  platformVersionId: (workbench: string) => string
  uploadId: (workbench: string) => string
  versionLinkId: (workbench: string) => string
}

function seedAsset(seed: AssetSeed, workbench: string): Row {
  return {
    id: `asset-${seed.label}-${workbench}`,
    ...seedBase(seed, workbench),
    projectId: `project-${seed.label}-${workbench}`,
    name: seed.names.asset,
    category: 'image',
    purpose: 'reference',
    status: 'active',
    currentVersionLinkId: seed.versionLinkId(workbench),
  }
}

function seedUploadIntent(seed: AssetSeed, workbench: string): Row {
  return {
    id: seed.uploadId(workbench),
    ...seedBase(seed, workbench),
    projectId: `project-${seed.label}-${workbench}`,
    workbench,
    createdByUserId: `user-${seed.label}`,
    fileName: `${seed.names.asset}.png`,
    contentType: 'image/png',
    byteSize: BigInt(24),
    status: 'registered',
    assetId: `asset-${seed.label}-${workbench}`,
    platformVersionId: seed.platformVersionId(workbench),
  }
}

function seedVersionLink(seed: AssetSeed, workbench: string, index: number): Row {
  return {
    id: seed.versionLinkId(workbench),
    assetId: `asset-${seed.label}-${workbench}`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace(workbench),
    platformVersionId: seed.platformVersionId(workbench),
    platformUploadId: seed.uploadId(workbench),
    sha256: (workbench === 'ic' ? '1' : '2').repeat(64),
    byteSize: BigInt(24),
    contentType: 'image/png',
    fileName: `${seed.names.asset}.png`,
    versionNumber: index,
    createdAt: CREATED_AT,
  }
}

function seedReference(seed: AssetSeed, workbench: string): Row {
  return {
    id: `asset-ref-${seed.label}-${workbench}`,
    assetId: `asset-${seed.label}-${workbench}`,
    versionLinkId: seed.versionLinkId(workbench),
    platformVersionId: seed.platformVersionId(workbench),
    projectId: `project-${seed.label}-${workbench}`,
    ...seedBase(seed, workbench),
    holderId: `ref:asset-ref-${seed.label}-${workbench}`,
    state: 'active',
  }
}

function seedHoldOutbox(seed: AssetSeed): Row {
  return {
    id: `asset-outbox-${seed.label}-ic`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    platformVersionId: seed.platformVersionId('ic'),
    holderId: `asset:asset-${seed.label}-ic`,
    operation: 'release',
    status: 'pending',
    attempts: 0,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    completedAt: null,
  }
}

function businessRows(label: string, names: SyntheticBatch['names']): SyntheticBatch['business'] {
  const workspaceId = `workspace-${label}`
  const ownerNamespace = (workbench: string): string => `${OWNER_NAMESPACE_PREFIX}-${label}-${workbench}`
  const seed: AssetSeed = {
    label,
    names,
    workspaceId,
    ownerNamespace,
    platformVersionId: (workbench) => `av-${label}-${workbench}-1`,
    uploadId: (workbench) => `upl-${label}-${workbench}-1`,
    versionLinkId: (workbench) => `asset-version-${label}-${workbench}-1`,
  }
  return {
    ...businessWorkspaceRows(label, names.organization),
    entitlements: ['ic', 'cy', 'jm'].map((workbench) => seedEntitlement(seed, workbench)),
    projects: ['ic', 'cy'].map((workbench) => seedProject(seed, workbench)),
    assets: ['ic', 'cy'].map((workbench) => seedAsset(seed, workbench)),
    uploadIntents: ['ic', 'cy'].map((workbench) => seedUploadIntent(seed, workbench)),
    versionLinks: ['ic', 'cy'].map((workbench) => seedVersionLink(seed, workbench, 1)),
    references: ['ic', 'cy'].map((workbench) => seedReference(seed, workbench)),
    holdOutbox: [seedHoldOutbox(seed)],
    ...templateFixtureRows(seed),
    ...canvasFixtureRows(seed),
    ...bookFixtureRows(seed),
    ...importsFixtureRows(seed),
    ...deliveryFixtureRows(seed),
    ...taskFixtureRows(seed),
    ...promptFixtureRows(seed),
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
    'business.asset_upload_intents': batch.business.uploadIntents,
    'business.asset_version_links': batch.business.versionLinks,
    'business.asset_references': batch.business.references,
    'business.asset_hold_outbox': batch.business.holdOutbox,
    'business.templates': batch.business.templates,
    'business.template_versions': batch.business.templateVersions,
    'business.canvas_projects': batch.business.canvasProjects,
    'business.books': batch.business.books,
    'business.book_pages': batch.business.bookPages,
    'business.book_page_images': batch.business.bookPageImages,
    'business.import_preflights': batch.business.importPreflights,
    'business.project_imports': batch.business.projectImports,
    'business.delivery_archives': batch.business.deliveryArchives,
    'business.delivery_items': batch.business.deliveryItems,
    'business.delivery_download_grants': batch.business.deliveryDownloadGrants,
    'business.business_tasks': batch.business.businessTasks,
    'business.business_task_intents': batch.business.businessTaskIntents,
    'business.business_task_outbox': batch.business.businessTaskOutbox,
    'business.business_task_events': batch.business.businessTaskEvents,
    'business.prompt_categories': batch.business.promptCategories,
    'business.prompt_entries': batch.business.promptEntries,
    'business.prompt_generation_snapshots': batch.business.promptGenerationSnapshots,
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
