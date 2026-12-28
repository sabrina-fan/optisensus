import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { assistantPath } from './support/canvas-assistant-http.mts'
import { createApiClient, type ApiClient, type ApiResponse } from './support/identity-http-client.mts'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { prepareQaLoadSetup, type QaLoadSetup } from './support/qa-load-environment-setup.mts'
import {
  configureRuntimeBudget,
  createAdminKey,
  platformUsageDetail,
  publishProfile,
  startPlatformServices,
  startTlsGateway,
} from './qa-ic-ai-runtime-platform.mts'
import {
  QA_IC_AI_CREDENTIAL,
  QA_IC_AI_MODEL,
  QA_IC_AI_PROFILE,
  type BusinessSummary,
  type JsonRecord,
} from './qa-ic-ai-runtime-types.mts'
import { startVendor } from './qa-ic-ai-runtime-vendor.mts'

export {
  QA_IC_AI_PROFILE,
  QA_IC_AI_MODEL,
  QA_IC_AI_CREDENTIAL,
  plainReply,
  toolCallReply,
  type JsonRecord,
  type VendorReply,
  type VendorCall,
  type BusinessSummary,
} from './qa-ic-ai-runtime-types.mts'
export type { ApiClient, ApiResponse }

function errorCodeOf(response: ApiResponse): string {
  if (!response.body || typeof response.body !== 'object' || Array.isArray(response.body)) return ''
  const code = (response.body as JsonRecord).code
  return typeof code === 'string' ? code : ''
}

function flowContext(s: QaLoadSetup, client: ApiClient, group: SyntheticGroup): FlowContext {
  const { manifest, runtimeSecrets, secrets } = s.context
  const { primary, issuer, audience, tenantId, environment } = manifest.identity
  return {
    client,
    authUrl: '',
    identityUrl: '',
    probes: [],
    output: () => '',
    adminToken: secrets.adminToken,
    sessionSecret: secrets.sessionSecret,
    privatePem: runtimeSecrets.primaryPrivateKeyPem,
    identity: {
      issuer,
      audience,
      tenantId,
      environment,
      scope: 'platform.probe',
      keyId: primary.keyId,
      clientId: primary.clientId,
      ownerNamespace: group.namespace,
    },
  }
}

async function createAccountContext(s: QaLoadSetup) {
  const { state, secrets } = s.context
  const scope = state.scopes.find((row) => row.identityKey === 'ic' && row.workbench === 'ic')
  assert.ok(scope, '缺少合成 IC 身份作用域')
  const client = createApiClient(s.urls.businessApi)
  const signed = await client.request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email: scope.email, password: secrets.identityPasswords.ic },
  })
  assert.equal(signed.status, 200, signed.text)
  const group: SyntheticGroup = {
    workspaceId: scope.workspaceId,
    workbench: 'ic',
    namespace: scope.ownerNamespace,
    account: { userId: scope.userId, email: scope.email, cookie: client.sessionFrom(signed).cookie },
  }
  return { client, group, ctx: flowContext(s, client, group) }
}

async function summaryOf(s: QaLoadSetup, client: ApiClient, group: SyntheticGroup): Promise<BusinessSummary> {
  const response = await client.request(
    `/v1/workbench/workspaces/${encodeURIComponent(group.workspaceId)}/workbenches/ic/usage/summary`,
    { cookie: group.account.cookie },
  )
  assert.equal(response.status, 200, response.text)
  return response.body as BusinessSummary
}

async function runAssistantFor(
  client: ApiClient,
  group: SyntheticGroup,
  canvasId: string,
  body: JsonRecord,
): Promise<ApiResponse> {
  return client.request(assistantPath(group, canvasId, '/run'), {
    method: 'POST',
    cookie: group.account.cookie,
    body,
  })
}

async function revokeGrantFor(
  client: ApiClient,
  group: SyntheticGroup,
  canvasId: string,
  grantId: string,
): Promise<ApiResponse> {
  return client.request(assistantPath(group, canvasId, `/grants/${grantId}/revoke`), {
    method: 'POST',
    cookie: group.account.cookie,
    body: {},
  })
}

function buildRuntime(input: {
  readonly setup: QaLoadSetup
  readonly client: ApiClient
  readonly group: SyntheticGroup
  readonly ctx: FlowContext
  readonly vendor: Awaited<ReturnType<typeof startVendor>>
  readonly gateway: Awaited<ReturnType<typeof startTlsGateway>>
  readonly credentialKey: string
}) {
  const { setup: s, client, group, ctx, vendor, gateway, credentialKey } = input
  return {
    setup: s,
    runId: s.runId,
    workspace: s.workspace,
    group,
    ctx,
    client,
    profileKey: QA_IC_AI_PROFILE,
    modelId: QA_IC_AI_MODEL,
    credentialAlias: QA_IC_AI_CREDENTIAL,
    vendor,
    credentialKey,
    gatewayUrl: gateway.url,
    platformUrl: s.urls.platformApi,
    businessUrl: s.urls.businessApi,
    summary: () => summaryOf(s, client, group),
    platformUsageDetail: (usageId: string) => platformUsageDetail(s, group, usageId),
    runAssistant: (canvasId: string, body: JsonRecord) => runAssistantFor(client, group, canvasId, body),
    revokeGrant: (canvasId: string, grantId: string) => revokeGrantFor(client, group, canvasId, grantId),
    errorCodeOf,
    dispose: s.dispose,
    exists: () => existsSync(s.workspace),
  }
}

export async function startQaAiRuntime() {
  const s = await prepareQaLoadSetup(resolve(import.meta.dirname, '../../..'))
  const admin = createAdminKey()
  const vendor = await startVendor(s)
  const gateway = await startTlsGateway(s)
  const credentialKey = randomBytes(32).toString('hex')
  await startPlatformServices({ setup: s, gateway, credentialKey, admin })
  const { client, group, ctx } = await createAccountContext(s)
  await publishProfile({
    setup: s,
    group,
    admin,
    vendorEndpoint: vendor.endpoint,
    vendorSecret: vendor.secret,
  })
  await configureRuntimeBudget(s, group)
  return buildRuntime({ setup: s, client, group, ctx, vendor, gateway, credentialKey })
}

export type QaAiRuntime = Awaited<ReturnType<typeof startQaAiRuntime>>
