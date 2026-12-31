import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, before, test } from 'node:test'
import { provisionTestSpace, syntheticBatch, type RolePasswords, type TestSpace } from '@optisensus/database'
import { startTestPostgres, type TestPostgres } from '../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../infrastructure/database/support/passwords.mts'
import { startOnFreePort, type RunningProcess } from '../../../tools/dev/services-harness.mts'
import { registerProjectIntentTests } from './support/project-intent-http.mts'
import { createApiClient } from './support/identity-http-client.mts'
import {
  adminToken,
  identityConfig,
  privatePem,
  publicKey,
  sessionSecret,
  syntheticDatabaseName,
  type FlowContext,
} from './support/identity-http-fixtures.mts'
import { registerConcurrentProjectTests } from './support/projects-http-concurrency.mts'
import { startPlatformStub, type PlatformStub } from './support/identity-platform-stub.mts'
import {
  assertProjectEchoSafe,
  assertProjectListed,
  createNamedProject,
  createSyntheticGroup,
  expectOldProjectIdDenied,
  projectOf,
  sameNameProject,
  type ProjectIdentity,
  type SyntheticGroup,
} from './support/projects-http-flow.mts'
import {
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  listProjects,
  projectsPath,
  probePath,
} from './support/permissions-http-flow.mts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')

let container: TestPostgres
let space: TestSpace
let running: RunningProcess
let platform: PlatformStub
let base: string

before(async () => {
  platform = await startPlatformStub({
    ...identityConfig,
    environment: 'test',
    publicKey,
    acceptAnyOwnerNamespace: true,
    requireActorId: true,
  })
  container = await startTestPostgres()
  const passwords: RolePasswords = createRolePasswords()
  space = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database: syntheticDatabaseName(),
    passwords,
    batch: syntheticBatch('proj'),
  })
  await startProjectApi()
})

async function startProjectApi() {
  const env = space.runtimeEnv
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => ({
      ...process.env,
      OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'allow',
      NODE_ENV: 'production',
      OPTISENSUS_API_HOST: '127.0.0.1',
      OPTISENSUS_API_PORT: String(port),
      TC_PLATFORM_BASE_URL: platform.url,
      TC_PLATFORM_READY_TIMEOUT_MS: '1500',
      OPTISENSUS_AUTH_DATABASE_URL: env.OPTISENSUS_AUTH_DATABASE_URL,
      OPTISENSUS_IDENTITY_DATABASE_URL: env.OPTISENSUS_IDENTITY_DATABASE_URL,
      OPTISENSUS_PROJECT_DATABASE_URL: env.OPTISENSUS_PROJECT_DATABASE_URL,
      OPTISENSUS_SESSION_SECRET: sessionSecret,
      OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
      OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
      OPTISENSUS_PUBLIC_WEB_URL: 'http://127.0.0.1:3100',
      OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: privatePem,
      OPTISENSUS_SERVICE_JWT_KEY_ID: identityConfig.keyId,
      OPTISENSUS_SERVICE_JWT_ISSUER: identityConfig.issuer,
      OPTISENSUS_SERVICE_JWT_AUDIENCE: identityConfig.audience,
      OPTISENSUS_SERVICE_JWT_CLIENT_ID: identityConfig.clientId,
      OPTISENSUS_SERVICE_JWT_ENVIRONMENT: 'test',
      OPTISENSUS_SERVICE_JWT_TENANT_ID: identityConfig.tenantId,
      OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: identityConfig.ownerNamespace,
      OPTISENSUS_SERVICE_JWT_SCOPE: identityConfig.scope,
      OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '30',
    }),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '创作项目 API',
  })
  running = started.running
  base = `http://127.0.0.1:${started.port}`
}

after(async () => {
  await running?.stop().catch(() => undefined)
  await container?.stop().catch(() => undefined)
  await platform?.close().catch(() => undefined)
})

function projectContext(): FlowContext {
  return {
    client: createApiClient(base),
    authUrl: space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: platform.probes,
    output: () => running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

test('IC、CY、JM 三组独立建项与恢复，普通项目归属各自不透明命名空间并隔离同名记录', async () => {
  const ctx = projectContext()
  const workbenches = ['ic', 'cy', 'jm'] as const
  const groups = await Promise.all(
    workbenches.map((workbench) => createSyntheticGroup(ctx, workbench, workbench)),
  )
  assert.equal(new Set(groups.map((group) => group.namespace)).size, 3)
  for (const group of groups) {
    const probe = await ctx.client.request(probePath(group.workspaceId, group.workbench), {
      cookie: group.account.cookie,
    })
    assert.equal(probe.status, 200)
    const subject = (probe.body as { probe: { subject: Record<string, unknown> } }).probe.subject
    assert.equal(subject.ownerNamespace, group.namespace)
    assert.equal(subject.actorId, group.account.userId)
  }
  const projects = []
  for (const group of groups) {
    projects.push(await createNamedProject(ctx, group, sameNameProject))
  }
  assert.equal(new Set(projects.map((project) => project.id)).size, 3)
  for (const [index, group] of groups.entries()) {
    const path = `${projectsPath(group.workspaceId, group.workbench)}/${projects[index]!.id}`
    const restored = await ctx.client.request(path, { cookie: group.account.cookie })
    assert.deepEqual(projectOf(restored), projects[index])
    assertProjectEchoSafe(restored, [group.namespace])
    const listed = await ctx.client.request(projectsPath(group.workspaceId, group.workbench), {
      cookie: group.account.cookie,
    })
    assertProjectListed(listed, projects[index]!)
    assertProjectEchoSafe(listed, [group.namespace])
  }
  const ic = groups[0]!
  const renamedPath = `${projectsPath(ic.workspaceId, ic.workbench)}/${projects[0]!.id}`
  const renamedResponse = await ctx.client.request(renamedPath, {
    method: 'PATCH',
    cookie: ic.account.cookie,
    body: { name: 'IC 恢复项目' },
  })
  const renamed = projectOf(renamedResponse)
  assert.equal(renamed.name, 'IC 恢复项目')
  assert.equal(renamed.version, 2)
  assertProjectEchoSafe(renamedResponse, [ic.namespace])
  for (const [index, group] of groups.slice(1).entries()) {
    const path = `${projectsPath(group.workspaceId, group.workbench)}/${projects[index + 1]!.id}`
    const current = projectOf(await ctx.client.request(path, { cookie: group.account.cookie }))
    assert.equal(current.name, sameNameProject)
    assert.equal(current.version, 1)
  }
  const restoredIc = projectOf(await ctx.client.request(renamedPath, { cookie: ic.account.cookie }))
  assert.deepEqual(restoredIc, renamed)
})

registerConcurrentProjectTests(projectContext)

async function createSpaceSwitcher(ctx: FlowContext): Promise<{
  account: { cookie: string; userId: string; email: string }
  spaces: [SyntheticGroup, SyntheticGroup]
}> {
  const account = await createActiveAccount(ctx, 'sh001-switch@example.test', 'SH001 切换空间')
  const workspaceA = await createWorkspace(ctx, 'SH-001 空间甲', account.email)
  const workspaceB = await createWorkspace(ctx, 'SH-001 空间乙', account.email)
  const namespaceA = await grantEntitlement(ctx, account.cookie, workspaceA, 'ic')
  const namespaceB = await grantEntitlement(ctx, account.cookie, workspaceB, 'ic')
  assert.notEqual(namespaceA, namespaceB)
  return {
    account,
    spaces: [
      { account, workspaceId: workspaceA, namespace: namespaceA, workbench: 'ic' },
      { account, workspaceId: workspaceB, namespace: namespaceB, workbench: 'ic' },
    ],
  }
}

test('切换空间后旧项目 ID 不能访问，切回原空间可恢复且旧记录不被覆盖', async () => {
  const ctx = projectContext()
  const { spaces } = await createSpaceSwitcher(ctx)
  const [spaceA, spaceB] = spaces
  const projectA = await createNamedProject(ctx, spaceA, '跨空间同名项目')
  const projectB = await createNamedProject(ctx, spaceB, '跨空间同名项目')
  assert.notEqual(projectA.id, projectB.id)
  const forbiddenTexts = [
    '跨空间同名项目',
    projectA.id,
    projectB.id,
    spaceA.namespace,
    spaceB.namespace,
    'SH-001 空间甲',
    'SH-001 空间乙',
  ]
  await expectOldProjectIdDenied(ctx, {
    cookie: spaceB.account.cookie,
    workspaceId: spaceB.workspaceId,
    workbench: 'ic',
    projectId: projectA.id,
    forbiddenTexts,
  })
  await expectOldProjectIdDenied(ctx, {
    cookie: spaceA.account.cookie,
    workspaceId: spaceA.workspaceId,
    workbench: 'ic',
    projectId: projectB.id,
    forbiddenTexts,
  })
  const listingA = await listProjects(ctx, spaceA.account.cookie, spaceA.workspaceId, 'ic')
  const listingB = await listProjects(ctx, spaceB.account.cookie, spaceB.workspaceId, 'ic')
  assert.deepEqual(
    listingA.projects.map((project) => project.id),
    [projectA.id],
  )
  assert.deepEqual(
    listingB.projects.map((project) => project.id),
    [projectB.id],
  )
  const restoredA = await ctx.client.request(`${projectsPath(spaceA.workspaceId, 'ic')}/${projectA.id}`, {
    cookie: spaceA.account.cookie,
  })
  const restoredB = await ctx.client.request(`${projectsPath(spaceB.workspaceId, 'ic')}/${projectB.id}`, {
    cookie: spaceB.account.cookie,
  })
  assert.deepEqual(projectOf(restoredA), projectA)
  assert.deepEqual(projectOf(restoredB), projectB)
  assertProjectEchoSafe(restoredA, [spaceA.namespace, spaceB.namespace])
  assertProjectEchoSafe(restoredB, [spaceA.namespace, spaceB.namespace])
})

async function createCrossTypeProjects(ctx: FlowContext): Promise<{
  group: SyntheticGroup
  namespaces: Record<SyntheticGroup['workbench'], string>
  projects: Record<SyntheticGroup['workbench'], ProjectIdentity>
}> {
  const account = await createActiveAccount(ctx, 'sh001-multi@example.test', 'SH001 多工作台')
  const workspaceId = await createWorkspace(ctx, 'SH-001 多工作台空间', account.email)
  const namespaces = {
    ic: await grantEntitlement(ctx, account.cookie, workspaceId, 'ic'),
    cy: await grantEntitlement(ctx, account.cookie, workspaceId, 'cy'),
    jm: await grantEntitlement(ctx, account.cookie, workspaceId, 'jm'),
  }
  assert.equal(new Set(Object.values(namespaces)).size, 3)
  const projects = {} as Record<SyntheticGroup['workbench'], ProjectIdentity>
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    const group: SyntheticGroup = {
      account,
      workspaceId,
      namespace: namespaces[workbench],
      workbench,
    }
    projects[workbench] = await createNamedProject(ctx, group, '跨类型同名项目')
  }
  return {
    group: { account, workspaceId, namespace: namespaces.ic, workbench: 'ic' },
    namespaces,
    projects,
  }
}

async function verifyTamperedProjectBody(
  ctx: FlowContext,
  group: SyntheticGroup,
  namespaces: Record<SyntheticGroup['workbench'], string>,
  projectId: string,
): Promise<void> {
  const path = projectsPath(group.workspaceId, 'ic')
  const bodies = [
    { name: '伪造跨类型', workbench: 'cy' },
    { name: '伪造跨类型', ownerNamespace: namespaces.cy },
    { name: '伪造跨类型', workspaceId: group.workspaceId },
    { name: '伪造跨类型', role: 'owner' },
  ]
  for (const body of bodies) {
    const response = await ctx.client.request(path, {
      method: 'POST',
      cookie: group.account.cookie,
      body,
    })
    assert.equal(response.status, 400)
    assert.deepEqual(response.body, { code: 'INVALID_INPUT', message: '请求参数不合法' })
    assert.ok(!response.text.includes('伪造跨类型'))
  }
  const update = await ctx.client.request(`${path}/${projectId}`, {
    method: 'PATCH',
    cookie: group.account.cookie,
    body: { name: '伪造更新', workbench: 'cy' },
  })
  assert.equal(update.status, 400)
  assert.deepEqual(update.body, { code: 'INVALID_INPUT', message: '请求参数不合法' })
}

test('跨工作台类型不得串读或覆盖同名项目，拒绝响应不泄露对象元数据', async () => {
  const ctx = projectContext()
  const { group, namespaces, projects } = await createCrossTypeProjects(ctx)
  const workbenches = ['ic', 'cy', 'jm'] as const
  assert.equal(new Set(Object.values(projects).map((project) => project.id)).size, 3)
  await verifyTamperedProjectBody(ctx, group, namespaces, projects.ic.id)
  const forbiddenTexts = [
    '跨类型同名项目',
    'SH-001 多工作台空间',
    ...Object.values(namespaces),
    ...Object.values(projects).map((project) => project.id),
  ]
  for (const target of workbenches) {
    const own = projects[target]
    const ownResponse = await ctx.client.request(`${projectsPath(group.workspaceId, target)}/${own.id}`, {
      cookie: group.account.cookie,
    })
    assert.deepEqual(projectOf(ownResponse), own)
    assertProjectEchoSafe(ownResponse, Object.values(namespaces))
    const targetList = await ctx.client.request(projectsPath(group.workspaceId, target), {
      cookie: group.account.cookie,
    })
    assertProjectListed(targetList, own)
    assertProjectEchoSafe(targetList, Object.values(namespaces))
    for (const source of workbenches) {
      if (source === target) continue
      await expectCrossTypeDenied(ctx, group, {
        target,
        projectId: projects[source].id,
        forbiddenTexts,
      })
      const unchanged = projectOf(
        await ctx.client.request(`${projectsPath(group.workspaceId, source)}/${projects[source].id}`, {
          cookie: group.account.cookie,
        }),
      )
      assert.equal(unchanged.name, projects[source].name)
      assert.equal(unchanged.version, 1)
    }
  }
})

async function expectCrossTypeDenied(
  ctx: FlowContext,
  group: SyntheticGroup,
  input: {
    target: SyntheticGroup['workbench']
    projectId: string
    forbiddenTexts: readonly string[]
  },
): Promise<void> {
  const listPath = projectsPath(group.workspaceId, input.target)
  const read = await ctx.client.request(`${listPath}/${input.projectId}`, {
    cookie: group.account.cookie,
  })
  const missing = await ctx.client.request(`${listPath}/prj_missing_sh001`, {
    cookie: group.account.cookie,
  })
  assert.equal(read.status, 403)
  assert.deepEqual(read.body, missing.body)
  assert.equal(read.text, missing.text)
  for (const text of input.forbiddenTexts) assert.ok(!read.text.includes(text))
  const update = await ctx.client.request(`${listPath}/${input.projectId}`, {
    method: 'PATCH',
    cookie: group.account.cookie,
    body: { name: '跨类型覆盖' },
  })
  assert.equal(update.status, 403)
  assert.deepEqual(update.body, missing.body)
  assert.equal(update.text, missing.text)
  for (const text of input.forbiddenTexts) assert.ok(!update.text.includes(text))
}

registerProjectIntentTests(
  projectContext,
  async () => {
    await running.stop()
    await startProjectApi()
  },
  () => space.runtimeEnv.OPTISENSUS_PROJECT_DATABASE_URL!,
)
