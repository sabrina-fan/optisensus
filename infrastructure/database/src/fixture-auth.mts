type Row = Record<string, unknown>

export const CREATED_AT = '2026-01-01T00:00:00.000Z'
export const UPDATED_AT = '2026-01-01T00:00:00.000Z'
const EXPIRES_AT = '2030-01-01T00:00:00.000Z'
export const INVITEE_EMAIL = 'invitee@example.test'
const USER_EMAIL = 'fixture-owner@example.test'
const WORKSPACE_SLUG = 'synthetic-workspace'

export type FixtureNames = {
  user: string
  organization: string
  project: string
  asset: string
}

export type AuthFixtureRows = {
  user: Row
  session: Row
  account: Row
  verification: Row
  organization: Row
  member: Row
  invitation: Row
  passwordResetRequest: Row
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

function personalRows(
  label: string,
  names: FixtureNames,
): Omit<AuthFixtureRows, 'organization' | 'member' | 'invitation'> {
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

function organizationRows(label: string, names: FixtureNames) {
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

export function authFixtureRows(label: string, names: FixtureNames): AuthFixtureRows {
  return {
    ...personalRows(label, names),
    ...organizationRows(label, names),
  }
}

export function authBatchRows(auth: AuthFixtureRows): Record<string, Row[]> {
  return {
    'auth.user': [auth.user],
    'auth.session': [auth.session],
    'auth.account': [auth.account],
    'auth.verification': [auth.verification],
    'auth.organization': [auth.organization],
    'auth.member': [auth.member],
    'auth.invitation': [auth.invitation],
    'auth.password_reset_request': [auth.passwordResetRequest],
  }
}
