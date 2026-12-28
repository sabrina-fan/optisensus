import assert from 'node:assert/strict'
import { randomBytes, randomUUID, generateKeyPairSync } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { getCACertificates, setDefaultCACertificates } from 'node:tls'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { prepareQaLoadSetup, type QaLoadSetup } from './support/qa-load-environment-setup.mts'
import { startQaLoadGateway } from './support/qa-load-gateway.mts'
import { createApiClient, type ApiClient, type ApiResponse } from './support/identity-http-client.mts'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { assistantPath } from './support/canvas-assistant-http.mts'
import { signActorToken } from '../../../tools/dev/integration/identity-token.mts'
import { buildBusinessApiEnv, buildPlatformApiEnv } from '../../../tools/dev/integration/service-env.mts'
import { startManagedService } from '../../../tools/dev/integration/process-runner.mts'
import { secretValuesOf } from '../../../tools/dev/integration/safety.mts'

export const QA_IC_AI_PROFILE = 'qa-ic-ai-runtime'
export const QA_IC_AI_MODEL = 'qa-ic-ai-bailian-runtime'
export const QA_IC_AI_CREDENTIAL = 'qa-ic-ai-bailian-key'

const ADMIN_CLIENT_ID = 'qa-ic-ai-admin'

export type JsonRecord = Record<string, unknown>

export type VendorReply = {
  readonly id?: string
  readonly status?: number
  readonly body: JsonRecord
}

export type VendorCall = {
  readonly method: string
  readonly path: string
  readonly authorization: string | undefined
  readonly body: JsonRecord | null
  readonly accepted: boolean
}

export type BusinessSummary = {
  readonly totals: {
    readonly limitAmount: number
    readonly reservedAmount: number
    readonly settledAmount: number
    readonly reversedAmount: number
    readonly availableAmount: number
  }
  readonly counts: {
    readonly accounts: number
    readonly reservations: number
    readonly ledgerEntries: number
  }
  readonly accounts: {
    readonly id: string
    readonly model: string
    readonly unit: string
    readonly limitAmount: number
    readonly reservedAmount: number
    readonly settledAmount: number
  }[]
  readonly reservations: {
    readonly id: string
    readonly taskId: string
    readonly accountId: string
    readonly model: string
    readonly unit: string
    readonly status: string
    readonly estimatedAmount: number
    readonly settledAmount: number
    readonly measuredQuantity: number | null
    readonly usageId: string | null
    readonly releaseReason: string | null
  }[]
  readonly ledgerEntries: {
    readonly id: string
    readonly taskId: string
    readonly reservationId: string | null
    readonly model: string
    readonly unit: string
    readonly kind: string
    readonly reason: string | null
    readonly reservedDelta: number
    readonly settledDelta: number
    readonly reversedDelta: number
  }[]
}

export function plainReply(content: string): VendorReply {
  return {
    body: {
      choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 },
    },
  }
}

export function toolCallReply(name: string, argumentsValue: JsonRecord, id: string): VendorReply {
  return {
    body: {
      choices: [
        {
          message: {
            role: 'assistant',
            content: '',
            tool_calls: [
              {
                id,
                type: 'function',
                function: { name, arguments: JSON.stringify(argumentsValue) },
              },
            ],
          },
          finish_reason: 'tool_calls',
        },
      ],
      usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 },
    },
  }
}

async function bodyOf(request: IncomingMessage): Promise<JsonRecord | null> {
  const chunks: Buffer[] = []
  for await (const chunk of request)
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string))
  const text = Buffer.concat(chunks).toString('utf8')
  if (!text) return null
  const parsed: unknown = JSON.parse(text)
  assert.ok(parsed && typeof parsed === 'object' && !Array.isArray(parsed), '模拟百炼请求体必须是对象')
  return parsed as JsonRecord
}

async function startVendor(s: QaLoadSetup) {
  const secret = randomBytes(24).toString('hex')
  const calls: VendorCall[] = []
  const scripts: VendorReply[] = []
  let sequence = 0

  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    void (async () => {
      const path = request.url ?? '/'
      const authorization = request.headers.authorization
      const body = request.method === 'POST' ? await bodyOf(request).catch(() => null) : null
      const accepted =
        request.method === 'POST' &&
        path === '/chat/completions' &&
        authorization === `Bearer ${secret}` &&
        body !== null
      calls.push({ method: request.method ?? '', path, authorization, body, accepted })
      if (!accepted) {
        response
          .writeHead(403, { 'content-type': 'application/json' })
          .end(JSON.stringify({ error: 'rejected' }))
        return
      }
      const scripted = scripts.shift()
      if (!scripted) {
        response
          .writeHead(500, { 'content-type': 'application/json' })
          .end(JSON.stringify({ error: 'unscripted' }))
        return
      }
      const id = scripted.id ?? `qa-ic-ai-vendor-${++sequence}`
      response
        .writeHead(scripted.status ?? 200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ id, ...scripted.body }))
    })().catch(() => {
      if (!response.headersSent) response.writeHead(500, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ error: 'fixture' }))
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  s.defer(async () => {
    server.closeAllConnections()
    await new Promise<void>((done) => server.close(() => done()))
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return {
    endpoint: `http://127.0.0.1:${address.port}`,
    secret,
    calls,
    script: (...replies: VendorReply[]) => scripts.push(...replies),
  }
}

async function tlsGateway(s: QaLoadSetup) {
  const gateway = await startQaLoadGateway({
    routes: [],
    fallback: s.urls.platformApi,
    tlsDir: resolve(s.workspace, 'tls'),
  })
  s.defer(() => gateway.close())
  const trusted = getCACertificates('default')
  setDefaultCACertificates([...trusted, await readFile(gateway.caPath, 'utf8')])
  s.defer(async () => setDefaultCACertificates(trusted))
  return gateway
}

function errorCodeOf(response: ApiResponse): string {
  if (!response.body || typeof response.body !== 'object' || Array.isArray(response.body)) return ''
  const code = (response.body as JsonRecord).code
  return typeof code === 'string' ? code : ''
}

export async function startQaAiRuntime() {
  const s = await prepareQaLoadSetup(resolve(import.meta.dirname, '../../..'))
  const admin = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  })
  const vendor = await startVendor(s)
  const gateway = await tlsGateway(s)
  const { state, secrets, runtimeSecrets, manifest } = s.context
  const target = { ...s.context, ports: state.ports, databaseName: state.databaseName }
  const credentialKey = randomBytes(32).toString('hex')

  const platformEnv = {
    ...buildPlatformApiEnv(target),
    PLATFORM_EXECUTION_DISPATCH: 'inline',
    PLATFORM_CAPACITY_POLICY: '',
    PLATFORM_STORAGE_PART_SIZE_BYTES: '1048576',
    PLATFORM_STORAGE_ALLOWED_CONTENT_TYPES:
      'application/octet-stream,image/png,image/jpeg,video/mp4,audio/mpeg,audio/wav',
    PLATFORM_MEDIA_ALLOW_PRIVATE_NETWORK: 'true',
    PLATFORM_MODEL_CREDENTIAL_KEY: credentialKey,
    PLATFORM_MODEL_ADMIN_JWT_PUBLIC_KEY: admin.publicKey,
    PLATFORM_MODEL_ADMIN_JWT_CLIENT_ID: ADMIN_CLIENT_ID,
  }
  const businessEnv = {
    ...buildBusinessApiEnv(target),
    TC_PLATFORM_BASE_URL: gateway.url,
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
    OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'deny',
  }
  const boot = async (
    name: 'platform' | 'business',
    cwd: string,
    path: string,
    url: string,
    env: Record<string, string>,
  ) => {
    const service = await startManagedService({
      name,
      cwd,
      args: [resolve(cwd, path)],
      env: { ...env, NODE_EXTRA_CA_CERTS: gateway.caPath },
      timeoutMs: 25000,
      secrets: [...secretValuesOf(secrets, runtimeSecrets), credentialKey],
      ready: async () =>
        (
          await fetch(url + '/health', {
            headers: { 'x-trace-id': randomUUID() },
            signal: AbortSignal.timeout(1500),
            redirect: 'error',
          }).catch(() => null)
        )?.ok === true,
    })
    s.defer(async () => {
      await service.stop()
    })
  }

  await boot('platform', s.runtimeRoot, 'platform/api/dist/main.js', s.urls.platformApi, platformEnv)
  await boot('business', resolve(s.repoRoot, 'apps/api'), 'dist/main.js', s.urls.businessApi, businessEnv)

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
  const { primary, issuer, audience, tenantId, environment } = manifest.identity
  const ctx: FlowContext = {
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

  const adminPost = async (path: string, body: unknown, status = 200): Promise<JsonRecord> => {
    const { token } = signActorToken({
      manifest,
      runtimeSecrets,
      actor: 'primary',
      actorId: group.account.userId,
      ownerNamespace: group.namespace,
      scope: 'model.admin',
      clientId: ADMIN_CLIENT_ID,
      keyId: 'model-admin-primary',
      signingKeyPem: admin.privateKey,
    })
    const response = await fetch(s.urls.platformApi + '/v1/models/' + path, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: {
        authorization: 'Bearer ' + token,
        'x-trace-id': randomUUID(),
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    const data: unknown = await response.json()
    assert.ok(data && typeof data === 'object' && !Array.isArray(data))
    assert.equal(
      response.status,
      status,
      path + ' ' + response.status + ' ' + ('code' in data ? String(data.code) : ''),
    )
    return data as JsonRecord
  }

  await adminPost(
    'credentials',
    {
      alias: QA_IC_AI_CREDENTIAL,
      provider: 'bailian',
      mode: 'encrypted',
      secret: vendor.secret,
    },
    201,
  )
  await adminPost(
    'profiles',
    {
      profileKey: QA_IC_AI_PROFILE,
      purpose: 'text.generate',
      displayName: 'QA IC AI 百炼回环',
      config: {
        provider: 'bailian',
        modelId: QA_IC_AI_MODEL,
        credentialAlias: QA_IC_AI_CREDENTIAL,
        capabilities: ['text.generate'],
        parameters: { prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 } },
        providerOptions: { endpoint: vendor.endpoint, timeoutMs: 5000 },
      },
    },
    201,
  )
  await adminPost('profiles/' + QA_IC_AI_PROFILE + '/publish', {}, 201)
  await adminPost('profiles/' + QA_IC_AI_PROFILE + '/authorization', { state: 'active' })

  await configureTestModelBudget(s.urls.businessApi, group.account, {
    workspaceId: group.workspaceId,
    workbench: 'ic',
    operation: 'text.generate',
    model: QA_IC_AI_MODEL,
    terms: [{ unit: 'total_tokens', estimateAmount: 100 }],
  })

  async function summary(): Promise<BusinessSummary> {
    const response = await client.request(
      `/v1/workbench/workspaces/${encodeURIComponent(group.workspaceId)}/workbenches/ic/usage/summary`,
      { cookie: group.account.cookie },
    )
    assert.equal(response.status, 200, response.text)
    return response.body as BusinessSummary
  }

  async function platformUsageDetail(usageId: string): Promise<JsonRecord> {
    const { token } = signActorToken({
      manifest,
      runtimeSecrets,
      actor: 'primary',
      actorId: group.account.userId,
      ownerNamespace: group.namespace,
      scope: 'platform.probe model.read',
    })
    const response = await fetch(
      s.urls.platformApi + '/v1/usage/' + encodeURIComponent(usageId) + '/detail',
      {
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
        headers: {
          authorization: 'Bearer ' + token,
          'x-tenant-id': manifest.identity.tenantId,
          'x-actor-id': group.account.userId,
          'x-namespace': group.namespace,
          'x-trace-id': randomUUID(),
        },
      },
    )
    const data: unknown = await response.json()
    assert.equal(response.status, 200, '读取中台用量失败 ' + JSON.stringify(data))
    assert.ok(data && typeof data === 'object' && !Array.isArray(data))
    return data as JsonRecord
  }

  async function runAssistant(canvasId: string, body: JsonRecord): Promise<ApiResponse> {
    return client.request(assistantPath(group, canvasId, '/run'), {
      method: 'POST',
      cookie: group.account.cookie,
      body,
    })
  }

  async function revokeGrant(canvasId: string, grantId: string): Promise<ApiResponse> {
    return client.request(assistantPath(group, canvasId, `/grants/${grantId}/revoke`), {
      method: 'POST',
      cookie: group.account.cookie,
      body: {},
    })
  }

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
    summary,
    platformUsageDetail,
    runAssistant,
    revokeGrant,
    errorCodeOf,
    dispose: s.dispose,
    exists: () => existsSync(s.workspace),
  }
}

export type QaAiRuntime = Awaited<ReturnType<typeof startQaAiRuntime>>
export type { ApiClient, ApiResponse }
