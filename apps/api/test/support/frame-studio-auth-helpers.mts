import assert from 'node:assert/strict'
import { createApiClient } from './identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './identity-http-fixtures.mts'
import type { FrameStudioHarness, StudioScenario } from './frame-studio-http-harness.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  type ActiveAccount,
  type PermissionContext,
} from './permissions-http-flow.mts'

function contextOf(h: FrameStudioHarness): PermissionContext {
  return {
    client: createApiClient(h.base),
    authUrl: h.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: h.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => '',
    adminToken,
    sessionSecret,
    privatePem,
  }
}

export async function addStudioMember(
  h: FrameStudioHarness,
  sc: StudioScenario,
  email: string,
  role = 'member',
): Promise<ActiveAccount> {
  const ctx = contextOf(h)
  const account = await createActiveAccount(ctx, email, `合成成员 ${role}`)
  const invitationId = await inviteMember(ctx, sc.group.account.cookie, sc.group.workspaceId, email, role)
  await acceptInvitation(ctx, account.cookie, invitationId)
  return account
}

export async function removeStudioMember(
  h: FrameStudioHarness,
  sc: StudioScenario,
  userId: string,
): Promise<void> {
  const response = await createApiClient(h.base).request(
    `/v1/workspaces/${sc.group.workspaceId}/members/${userId}`,
    { method: 'DELETE', cookie: sc.group.account.cookie },
  )
  assert.equal(response.status, 200, response.text)
}

export async function revokeStudioCyEntitlement(h: FrameStudioHarness, sc: StudioScenario): Promise<void> {
  const response = await createApiClient(h.base).request(
    `/v1/workspaces/${sc.group.workspaceId}/entitlements/cy`,
    { method: 'DELETE', cookie: sc.group.account.cookie },
  )
  assert.equal(response.status, 200, response.text)
}

export async function createStudioProject(
  h: FrameStudioHarness,
  sc: StudioScenario,
  name: string,
): Promise<string> {
  const path = `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/projects`
  const response = await createApiClient(h.base).request(path, {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body: { name },
  })
  assert.equal(response.status, 201, response.text)
  return String((response.body as { project: { id: string } }).project.id)
}

export async function signInStudioAccount(
  h: FrameStudioHarness,
  email: string,
  password: string,
): Promise<string> {
  const response = await createApiClient(h.base).request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email, password },
  })
  assert.equal(response.status, 200, response.text)
  return response.headers
    .getSetCookie()
    .map((part) => part.split(';')[0]!.trim())
    .filter((part) => part.length > 0)
    .join('; ')
}
