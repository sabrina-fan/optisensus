import { expect, test, type Page } from '@playwright/test'
import { projectOperations } from '../../api/src/access-project-store.ts'
import { snapshotLoss } from '../lib/workbench-access-snapshot.ts'
import type { WorkbenchDetail } from '../lib/workbench-model.ts'
import {
  connectGeneratedClient,
  provisionTestSpace,
  resolveRuntimeUrl,
} from '../../../infrastructure/database/src/index.mts'
import {
  createWithClient,
  dropOverviewReceipt,
  loadClient,
  renameFirstProject,
  replayRenamedIntent,
  retryOverviewIntent,
} from './business-project-http-overview.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  assignMemberByEmail,
  createProject as seedProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  listProjects,
  updateMemberRole,
  type SessionAccount,
} from './support/permissions-web-api.mts'

let services: WebServices
let owner: SessionAccount
let projectUrl: string

test.beforeAll(async () => {
  services = await startWebServices(
    {},
    {
      async provision(input) {
        const db = await provisionTestSpace(input)
        projectUrl = resolveRuntimeUrl('project', db.runtimeEnv.OPTISENSUS_PROJECT_DATABASE_URL)
        return db
      },
    },
  )
  owner = await createSessionAccount(services.apiBase, 'intent-owner@example.test', '合成管理员')
})

test.afterAll(async () => {
  await services?.close()
})

async function signIn(page: Page, account: SessionAccount) {
  const cookie = account.cookie
  const split = cookie.indexOf('=')
  await page
    .context()
    .addCookies([{ name: cookie.slice(0, split), value: cookie.slice(split + 1), url: services.webBase }])
}

test.beforeEach(async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await signIn(page, owner)
})

test.afterEach(() => {
  expect(services.blocked).toEqual([])
})

async function space(name: string) {
  const id = await createWorkspace(services.apiBase, owner.email, name)
  const namespace = await grantEntitlement(services.apiBase, owner.cookie, id, 'jm')
  return { id, namespace }
}

async function lostDetailReceipt(page: Page) {
  const { id, namespace } = await space('详情回执')
  const existing = await seedProject(services.apiBase, owner.cookie, id, 'jm', '旧项目')
  const list = async () => (await listProjects(services.apiBase, owner.cookie, id, 'jm')).projects
  const endpoint = services.webBase + '/api/workbench/workspaces/' + id + '/workbenches/jm/projects'
  await page.goto(services.webBase + '/workbench/jm?workspaceId=' + id)
  await page.getByRole('button', { name: '新建项目', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('项目名称').fill('海湾新作')
  const submit = dialog.getByRole('button', { name: '创建并打开' })
  const posts: unknown[] = []
  await page.route(endpoint, async (route) => {
    const request = route.request()
    if (request.method() !== 'POST') return route.fallback()
    posts.push(request.postDataJSON())
    if (posts.length > 1) return route.fallback()
    const response = await route.fetch({ maxRedirects: 0 })
    expect(response.status()).toBe(201)
    await route.abort('connectionreset')
  })
  await submit.click()
  await expect(dialog.getByRole('alert')).toContainText('未能确认创建结果')
  const saved = await list()
  expect(saved).toHaveLength(2)
  expect(saved).toContainEqual(existing)
  const created = saved.find((p) => p.name === '海湾新作')
  expect(created).toBeDefined()
  expect(posts).toEqual([{ name: '海湾新作', idempotencyKey: expect.any(String) }])
  return { id, namespace, existing, created: created!, saved, list, submit, endpoint, posts }
}

test('SH-001 详情页断回执后手动重试，复核权限并以原键打开已写入项目', async ({ page }) => {
  const { id, created, saved, list, submit, endpoint, posts } = await lostDetailReceipt(page)
  const [scope, receipt] = await Promise.all([
    page.waitForResponse((r) => r.url() === endpoint && r.request().method() === 'GET'),
    page.waitForResponse((r) => r.url() === endpoint && r.request().method() === 'POST', { timeout: 10000 }),
    submit.click(),
  ])
  expect(scope.status()).toBe(200)
  expect(receipt.status()).toBe(201)
  await expect(page).toHaveURL(
    services.webBase + '/workbench/jm/projects/' + created.id + '/narration?workspaceId=' + id,
  )
  expect(posts).toEqual([posts[0], posts[0]])
  expect(await list()).toEqual(saved)
  await page.goto(services.webBase + '/workbench/jm?workspaceId=' + id)
  await expect(page.getByTestId('detail-project-item')).toHaveCount(2)
  await page.getByTestId('detail-project-list').screenshot({ path: test.info().outputPath('recovered.png') })
})

async function removeProject(id: string, namespace: string, projectId: string) {
  // 没有公开删除入口，仅在本次隔离测试库中准备已删除状态。
  const client = await connectGeneratedClient('business', projectUrl)
  try {
    expect(await projectOperations(client).deleteProject(id, 'jm', namespace, projectId)).toBe(true)
  } finally {
    await client.$disconnect()
  }
}

for (const change of ['角色降级', '原项目被替换'] as const) {
  test('SH-001 详情页断回执后' + change + '，写前复核阻止第二次 POST', async ({ page }) => {
    const { id, namespace, existing, created, list, submit, posts } = await lostDetailReceipt(page)
    if (change === '角色降级') {
      await updateMemberRole(services.apiBase, owner.cookie, id, owner.userId, 'viewer')
    } else {
      await removeProject(id, namespace, existing.id)
    }
    const before = await list()
    expect(before.map((p) => p.id)).toContain(created.id)
    await submit.click()
    await expect(page.getByTestId('workbench-access-permissions')).toBeVisible()
    expect(posts).toHaveLength(1)
    expect(await list()).toEqual(before)
  })
}

test('SH-001 追加项目不掩盖已有项目写权限变化或含混快照', () => {
  const old = { id: 'prj_old', name: '原项目', canWrite: true, version: 1, updatedAt: '2026-12-30' }
  const detail: WorkbenchDetail = {
    workspace: { id: 'ws', name: '合成空间' },
    workbench: 'jm',
    label: '即梦',
    role: 'member',
    entitlementId: 'grant',
    canWrite: true,
    canConfigure: false,
    canManageMembers: false,
    projects: [old],
  }
  const check = (projects: unknown[], baseline = detail) =>
    snapshotLoss({ ...detail, status: 'ok', projects }, baseline)
  const added = { id: 'prj_new', canWrite: true }
  expect(check([added, old])).toBeNull()
  expect(check([added, { ...old, canWrite: false }])).toBe('permissions')
  expect(check([added, old, added])).toBe('unavailable')
  expect(check([added, old], { ...detail, projects: [old, old] })).toBe('unavailable')
  expect(check([old, { ...added, id: ' ' }])).toBe('unavailable')
  expect(check([old, { id: added.id }])).toBe('unavailable')
})

test('SH-001 同源建项已写入但回执断开，手动重试原键得到同一项目，同名另建换键', async ({ page }) => {
  const { id } = await space('回执测试')
  const home = services.webBase + '/workbench'
  const endpoint = services.webBase + '/api/workbench/workspaces/' + id + '/workbenches/jm/projects'
  const list = async () => (await listProjects(services.apiBase, owner.cookie, id, 'jm')).projects
  const { submit, bodies, committed } = await dropOverviewReceipt({
    page,
    id,
    home,
    endpoint,
    list,
    outputPath: (name) => test.info().outputPath(name),
  })
  const next = await retryOverviewIntent({ page, id, home, endpoint, list, submit, bodies, committed })

  // 在同名项目并存时重放首个意图，不能覆盖此后保存的名称或误选新项目。
  const first = committed[0]!.id
  const { saved } = await renameFirstProject({
    page,
    id,
    home,
    endpoint,
    list,
    webBase: services.webBase,
    first,
    next,
  })
  await replayRenamedIntent({
    page,
    id,
    home,
    endpoint,
    list,
    first,
    next,
    key: bodies[0]!.idempotencyKey,
    saved,
    bodies,
    outputPath: (name) => test.info().outputPath(name),
  })
})

test('SH-001 同源并发同键按账号、空间、工作台隔离', async ({ page }) => {
  const member = await createSessionAccount(services.apiBase, 'intent-member@example.test', '合成成员')
  const { id: first } = await space('共享空间')
  const { id: second } = await space('独立空间')
  await grantEntitlement(services.apiBase, owner.cookie, first, 'ic')
  await assignMemberByEmail(services.apiBase, first, member.email, 'member')
  await loadClient(page, services.webBase)
  const key = crypto.randomUUID()
  const post = () => createWithClient(page, first, 'jm', '海岸', key)
  const [a, retry, otherSpace, otherTool] = await Promise.all([
    post(),
    post(),
    createWithClient(page, second, 'jm', '海岸', key),
    createWithClient(page, first, 'ic', '海岸', key),
  ])
  expect(retry).toEqual(a)
  await signIn(page, member)
  const otherAccount = await post()
  expect(await post()).toEqual(otherAccount)
  expect((await createWithClient(page, second, 'jm', '海岸', key)).status).toBe(403)
  const created = [a, otherSpace, otherTool, otherAccount]
  for (const result of created)
    expect(result).toMatchObject({ status: 201, id: expect.stringMatching(/^prj_/) })
  expect(new Set(created.map((result) => result.id)).size).toBe(4)
  const ids = async (id: string, wb: string) =>
    (await listProjects(services.apiBase, owner.cookie, id, wb)).projects.map((p) => p.id).sort()
  expect(await ids(first, 'jm')).toEqual([a.id!, otherAccount.id!].sort())
  expect(await ids(second, 'jm')).toEqual([otherSpace.id])
  expect(await ids(first, 'ic')).toEqual([otherTool.id])
})

test('SH-001 同源返回两种 409，三参调用仍只发送名称且各自建项', async ({ page }) => {
  const { id, namespace } = await space('兼容测试')
  await loadClient(page, services.webBase)
  const key = crypto.randomUUID()
  const post = (name: string) => createWithClient(page, id, 'jm', name, key)
  const original = await post('海岸')
  expect(original.status).toBe(201)
  expect(original.id).toMatch(/^prj_/u)
  expect(await post('港湾')).toMatchObject({ status: 409, code: 'PROJECT_CREATE_CONFLICT' })
  expect(await post('海岸')).toEqual(original)

  await removeProject(id, namespace, original.id!)
  expect(await post('海岸')).toMatchObject({ status: 409, code: 'PROJECT_CREATE_DELETED' })
  const bodies: unknown[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST') bodies.push(r.postDataJSON())
  })
  const legacy = () => createWithClient(page, id, 'jm', '海岸')
  const [a, b] = await Promise.all([legacy(), legacy()])
  expect(bodies).toEqual([{ name: '海岸' }, { name: '海岸' }])
  expect([a.status, b.status]).toEqual([201, 201])
  expect(a.id).not.toBe(b.id)
  const { projects } = await listProjects(services.apiBase, owner.cookie, id, 'jm')
  expect(projects.map((p) => p.id).sort()).toEqual([a.id!, b.id!].sort())
})
