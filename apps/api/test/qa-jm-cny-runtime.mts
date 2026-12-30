import { createReadyLibrary } from './support/jm-http-fixtures.mts'
import { seededOpeningId } from './support/qa-load-pricing.mts'
import { isRecord } from '../src/mp-005-contract-base.ts'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes, generateKeyPairSync, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { getCACertificates, setDefaultCACertificates } from 'node:tls'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { TestContext } from 'node:test'
import { prepareQaLoadSetup, type QaLoadSetup } from './support/qa-load-environment-setup.mts'
import { startQaLoadGateway } from './support/qa-load-gateway.mts'
import { clip } from './support/qa-runtime-mediakit-vendor.mts'
import { createApiClient } from './support/identity-http-client.mts'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import { createNamedProject, type SyntheticGroup } from './support/projects-http-flow.mts'
import { signActorToken } from '../../../tools/dev/integration/identity-token.mts'
import { buildBusinessApiEnv, buildPlatformApiEnv } from '../../../tools/dev/integration/service-env.mts'
import { startManagedService } from '../../../tools/dev/integration/process-runner.mts'
import { secretValuesOf } from '../../../tools/dev/integration/safety.mts'
import { profileKey, modelId, credentialAlias, cny } from './qa-model-cost-runtime.mts'

export async function provider(setup: Pick<QaLoadSetup, 'defer'>, video = clip(false)) {
  const secret = randomBytes(24).toString('hex')
  const orders: unknown[] = []
  const server = createServer((req, res) => {
    if (
      req.headers.authorization === 'Bearer ' + secret &&
      req.method === 'POST' &&
      req.url === '/api/v3/contents/generations/tasks'
    ) {
      const parts: Buffer[] = []
      req.on('data', (chunk: Buffer) => parts.push(chunk))
      req.on('end', () => {
        const data: unknown = JSON.parse(Buffer.concat(parts).toString())
        orders.push(orderSummary(data))
        const id = 'jm-synthetic-' + orders.length
        res.writeHead(200, { 'content-type': 'application/json' }).end(
          JSON.stringify({
            id,
            status: 'succeeded',
            content: { video_url: endpoint + '/result.mp4' },
            usage: { total_tokens: 50000, input_tokens: 30000, output_tokens: 20000 },
          }),
        )
      })
      return
    }
    if (req.method === 'GET' && req.url === '/result.mp4') {
      res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': video.length }).end(video)
      return
    }
    res.writeHead(403).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  setup.defer(async () => {
    server.closeAllConnections()
    server.close()
    await once(server, 'close')
  })
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const endpoint = 'http://127.0.0.1:' + addr.port
  return { endpoint, secret, orders, count: () => orders.length }
}

async function services(s: QaLoadSetup, adminKey: string, metered: boolean) {
  const gateway = await tlsGateway(s)
  const { state, secrets, runtimeSecrets } = s.context
  const target = { ...s.context, ports: state.ports, databaseName: state.databaseName }
  const platform = {
    ...buildPlatformApiEnv(target),
    PLATFORM_MODEL_METER_ALL: String(metered),
    PLATFORM_EXECUTION_DISPATCH: 'inline',
    PLATFORM_CAPACITY_POLICY: '',
    PLATFORM_STORAGE_PART_SIZE_BYTES: '1048576',
    PLATFORM_STORAGE_ALLOWED_CONTENT_TYPES:
      'video/mp4,audio/mpeg,audio/wav,image/png,image/jpeg,application/octet-stream',
    PLATFORM_API_TRUST_PROXY: 'true',
    PLATFORM_MEDIA_ALLOW_PRIVATE_NETWORK: 'true',
    PLATFORM_MODEL_CREDENTIAL_KEY: randomBytes(32).toString('hex'),
    PLATFORM_MODEL_ADMIN_JWT_PUBLIC_KEY: adminKey,
    PLATFORM_MODEL_ADMIN_JWT_CLIENT_ID: 'jm-loop-admin',
  }
  const business = {
    ...buildBusinessApiEnv(target),
    OPTISENSUS_MODEL_METER_ONLY: String(metered),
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
    const server = await startManagedService({
      name,
      cwd,
      args: [resolve(cwd, path)],
      env: { ...env, NODE_EXTRA_CA_CERTS: gateway.caPath },
      timeoutMs: 25000,
      secrets: [...secretValuesOf(secrets, runtimeSecrets), platform.PLATFORM_MODEL_CREDENTIAL_KEY],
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
      await server.stop()
    })
  }
  await boot('platform', s.runtimeRoot, 'platform/api/dist/main.js', s.urls.platformApi, platform)
  await boot('business', resolve(s.repoRoot, 'apps/api'), 'dist/main.js', s.urls.businessApi, business)
}

async function identity(s: QaLoadSetup) {
  const { state, secrets, runtimeSecrets, manifest } = s.context
  const scope = state.scopes.find((row) => row.identityKey === 'jm' && row.workbench === 'jm')
  assert.ok(scope)
  const client = createApiClient(s.urls.businessApi)
  const signed = await client.request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email: scope.email, password: secrets.identityPasswords.jm },
  })
  assert.equal(signed.status, 200)
  const group: SyntheticGroup = {
    workspaceId: scope.workspaceId,
    workbench: 'jm',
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
  const project = await createNamedProject(ctx, group, 'JM 人民币双仓测试')
  return { ctx, group, project, entitlementId: seededOpeningId(s.context, group), simulator: s.simulator }
}

export function adminOf(s: Pick<QaLoadSetup, 'context' | 'urls'>, group: SyntheticGroup, key: string) {
  return async (path: string, body: unknown, status = 200) => {
    const { manifest, runtimeSecrets } = s.context
    const { token } = signActorToken({
      manifest,
      runtimeSecrets,
      actor: 'primary',
      actorId: group.account.userId,
      ownerNamespace: group.namespace,
      scope: 'model.admin',
      clientId: 'jm-loop-admin',
      keyId: 'model-admin-primary',
      signingKeyPem: key,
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
    const result: unknown = await response.json()
    assert.ok(result && typeof result === 'object')
    assert.equal(
      response.status,
      status,
      path + ' ' + response.status + ' ' + ('code' in result ? String(result.code) : ''),
    )
    return result
  }
}

export function videoTariff() {
  // 65 元/百万 token，按秒整数估算。15385 × 5 秒 = 76925 token。
  return {
    profileKey,
    modelId,
    priceVersion: 'jm-v1',
    effectiveAt: '2020-01-01T00:00:00.000Z',
    resolution: '720p',
    inputType: 'video',
    unit: 'total_tokens',
    unitPriceCny: cny('65'),
    perUnits: 1000000,
    estimateUnits: 15385,
    minimumUnits: 0,
    estimateBasis: 'second',
    limitCny: cny('100'),
  }
}

export async function price(
  post: ReturnType<typeof adminOf>,
  endpoint: string,
  secret: string,
  include480 = false,
  { unpriced = false, cancelPath }: { unpriced?: boolean; cancelPath?: string } = {},
) {
  await post('credentials', { alias: credentialAlias, provider: 'seedance', mode: 'encrypted', secret }, 201)
  const purpose = 'video.generate'
  await post(
    'profiles',
    {
      profileKey,
      purpose,
      displayName: '即梦人民币回环',
      config: {
        provider: 'seedance',
        modelId,
        credentialAlias,
        capabilities: [purpose],
        parameters: {
          prompt: { type: 'string', required: true },
          durationSec: { type: 'integer', required: true, min: 1, max: 30 },
          omniReferenceTaskType: { type: 'enum', enum: ['reference'] },
        },
        generation: {
          kinds: ['video'],
          aspectRatios: ['9:16'],
          resolutions: ['720p', '480p'],
          maxCount: 1,
          referenceRoles: ['reference', 'audio_reference', 'video_reference'],
          maxReferences: 8,
        },
        providerOptions: {
          endpoint,
          ...(cancelPath ? { cancelPath } : {}),
          timeoutMs: 5000,
          downloadTimeoutMs: 5000,
          maxVideoBytes: 8000000,
        },
      },
    },
    201,
  )
  await post('profiles/' + profileKey + '/publish', {}, 201)
  await post('profiles/' + profileKey + '/authorization', { state: 'active' })
  const tariff = videoTariff()
  await post('cost/prices', unpriced ? { ...tariff, resolution: '480p' } : tariff)
  if (include480) await post('cost/prices', { ...tariff, resolution: '480p', priceVersion: 'jm-480' })
  return () =>
    post('cost/prices', {
      ...tariff,
      effectiveAt: '2021-01-01T00:00:00.000Z',
      priceVersion: 'jm-v2',
      unitPriceCny: cny('70'),
    })
}

export async function runtime(t: TestContext, unpriced = false, { metered = false } = {}) {
  const s = await prepareQaLoadSetup(resolve(import.meta.dirname, '../../..'))
  t.after(async () => {
    await s.dispose()
    assert.equal(existsSync(s.workspace), false)
    t.diagnostic('临时环境已清理 ' + s.runId)
  })
  const admin = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  })
  const vendor = await provider(s)
  await services(s, admin.publicKey, metered)
  const base = await identity(s)
  const post = adminOf(s, base.group, admin.privateKey)
  const rotate = await price(post, vendor.endpoint, vendor.secret, false, { unpriced })
  return {
    ...base,
    post,
    rotate,
    usage: usageReader(s, base.group),
    metered,
    library: () => syntheticLibrary(base),
    recalculate: (target: string) => calculate(s, target),
    orders: vendor.orders,
    count: vendor.count,
  }
}

export function usageReader(s: Pick<QaLoadSetup, 'context' | 'urls'>, group: SyntheticGroup) {
  const { manifest, runtimeSecrets } = s.context
  return async (usageId: string, view: 'detail' | 'cost') => {
    const actorId = group.account.userId
    const ownerNamespace = group.namespace
    const { token } = signActorToken({
      manifest,
      runtimeSecrets,
      actor: 'primary',
      actorId,
      ownerNamespace,
      scope: 'platform.probe model.read',
    })
    const res = await fetch(s.urls.platformApi + '/v1/usage/' + encodeURIComponent(usageId) + '/' + view, {
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
      headers: {
        authorization: 'Bearer ' + token,
        'x-tenant-id': manifest.identity.tenantId,
        'x-actor-id': actorId,
        'x-namespace': ownerNamespace,
        'x-trace-id': randomUUID(),
      },
    })
    assert.equal(res.status, 200)
    const data: unknown = await res.json()
    assert.ok(data && typeof data === 'object')
    return data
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
function orderSummary(data: unknown) {
  if (!isRecord(data) || !Array.isArray(data.content)) return null
  const content: unknown[] = data.content
  return {
    model: data.model,
    ratio: data.ratio,
    resolution: data.resolution,
    duration: data.duration,
    roles: content.map((item) => (isRecord(item) ? (item.role ?? item.type) : null)),
  }
}

function calculate(setup: QaLoadSetup, target: string) {
  const { manifest, runtimeSecrets } = setup.context
  const url = new URL(runtimeSecrets.runtimeUrl)
  assert.equal(url.hostname, '127.0.0.1')
  assert.match(manifest.databaseName, /^tc_platform_test_[a-z0-9_]+$/u)
  assert.equal(url.pathname, '/' + manifest.databaseName)
  const cli = resolve(setup.runtimeRoot, 'platform/database/dist/cli/recalculate.js')
  const lines = execFileSync(process.execPath, [cli, target], {
    cwd: setup.runtimeRoot,
    timeout: 15000,
    env: { NODE_ENV: 'test', PLATFORM_DATABASE_URL: runtimeSecrets.runtimeUrl, PATH: process.env.PATH },
    encoding: 'utf8',
  })
    .trim()
    .split('\n')
  assert.equal(lines.length, 1)
  const result: unknown = JSON.parse(lines[0]!)
  assert.ok(isRecord(result))
  return result
}

async function syntheticLibrary({ ctx, group }: Awaited<ReturnType<typeof identity>>) {
  const voice = execFileSync(
    'ffmpeg',
    ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=5', '-f', 'mp3', 'pipe:1'],
    { timeout: 10000 },
  )
  return createReadyLibrary(ctx, group, { person: clip(false), voice })
}
