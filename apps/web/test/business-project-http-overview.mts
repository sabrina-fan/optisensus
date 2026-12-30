import { expect, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import type { ProjectView } from './support/permissions-web-api.mts'

type Overview = {
  page: Page
  id: string
  home: string
  endpoint: string
  list: () => Promise<ProjectView[]>
}

async function openOverviewForm(page: Page, home: string, id: string) {
  await page.goto(home)
  const tool = page
    .locator(`[data-workspace-id="${id}"][data-workbench="jm"]`)
    .getByRole('button', { name: '新建项目', exact: true })
  await tool.click({ timeout: 8000 })
  const dialog = page.getByRole('dialog')
  const submit = dialog.getByRole('button', { name: '创建并打开' })
  const input = dialog.getByLabel('项目名称', { exact: true })
  await expect(input).toHaveValue('')
  await input.fill('   ')
  await expect(submit).toBeDisabled()
  await input.fill('旧草稿')
  await input.fill(' 海岸 ')
  return submit
}

export async function dropOverviewReceipt(input: Overview & { outputPath: (name: string) => string }) {
  const { page, id, home, endpoint, list, outputPath } = input
  const bodies: { name: string; idempotencyKey: string }[] = []
  page.on('request', (request) => {
    if (request.url() === endpoint && request.method() === 'POST') bodies.push(request.postDataJSON())
  })
  const submit = await openOverviewForm(page, home, id)
  let drop = true
  await page.route(endpoint, async (route) => {
    if (!drop || route.request().method() !== 'POST') return route.fallback()
    drop = false
    const upstream = await route.fetch({ maxRedirects: 0 })
    expect(upstream.status()).toBe(201)
    await route.abort('connectionreset')
  })
  await submit.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('alert')).toContainText('未能确认创建结果')
  await dialog.screenshot({ path: outputPath('lost-receipt.png') })
  const committed = await list()
  expect(committed).toEqual([expect.objectContaining({ name: '海岸' })])
  expect(bodies).toEqual([{ name: '海岸', idempotencyKey: expect.any(String) }])
  return { home, submit, bodies, committed }
}

async function createAndOpenOverview(input: {
  page: Page
  endpoint: string
  submit: ReturnType<Page['getByRole']>
  id: string
}) {
  const { page, endpoint, submit, id } = input
  const receipt = page.waitForResponse((r) => r.url() === endpoint && r.request().method() === 'POST', {
    timeout: 10000,
  })
  await submit.click()
  const response = await receipt
  expect(response.status()).toBe(201)
  await expect(page).toHaveURL(/\/workbench\/jm\/projects\/prj_[\w-]+\/narration\?workspaceId=/u)
  const opened = new URL(page.url())
  expect(opened.searchParams.get('workspaceId')).toBe(id)
  return opened.pathname.split('/')[4]!
}

export async function retryOverviewIntent(
  input: Overview & {
    submit: ReturnType<Page['getByRole']>
    bodies: unknown[]
    committed: ProjectView[]
  },
) {
  const { page, endpoint, submit, id, bodies, committed, list, home } = input
  expect(await createAndOpenOverview({ page, endpoint, submit, id })).toBe(committed[0]!.id)
  expect(bodies).toEqual([bodies[0], bodies[0]])
  expect(await list()).toEqual(committed)
  await openOverviewForm(page, home, id)
  const next = await createAndOpenOverview({ page, endpoint, submit, id })
  expect(next).not.toBe(committed[0]!.id)
  expect(bodies).toHaveLength(3)
  expect(bodies[2]).toEqual({ name: '海岸', idempotencyKey: expect.any(String) })
  expect(bodies[2]).not.toEqual(bodies[0])
  expect((await list()).map((p) => p.id).sort()).toEqual([committed[0]!.id, next].sort())
  return next
}

// 将正式客户端打包到同源页面，保留浏览器的 Cookie、Origin 和实际代理响应。
declare global {
  interface Window {
    workspaceClient: typeof import('../lib/workspace-client.ts')
  }
}

export async function loadClient(page: Page, webBase: string) {
  const entry = fileURLToPath(new URL('../lib/workspace-client.ts', import.meta.url))
  const bundle = await build({
    configFile: false,
    envFile: false,
    logLevel: 'error',
    build: { write: false, lib: { entry, name: 'workspaceClient', formats: ['iife'] } },
  })
  const result = Array.isArray(bundle) ? bundle[0] : bundle
  if (!result || !('output' in result)) throw Error('客户端构建失败')
  await page.goto(webBase + '/api/health')
  await page.addScriptTag({ content: result.output[0].code })
}

type CreateArgs = Parameters<typeof import('../lib/workspace-client.ts').createProject>

export function createWithClient(page: Page, ...args: CreateArgs) {
  return page.evaluate(async (input) => {
    const response = await window.workspaceClient.createProject(...input)
    const body = (await response.json()) as { project?: { id: string }; code?: string }
    return { status: response.status, id: body.project?.id, code: body.code }
  }, args)
}

export async function renameFirstProject(
  input: Overview & {
    webBase: string
    first: string
    next: string
  },
) {
  const { page, endpoint, list, webBase, first, next } = input
  await loadClient(page, webBase)
  const renamed = await page.evaluate(
    async (url) => {
      const response = await fetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '港湾' }),
      })
      return response.status
    },
    endpoint + '/' + first,
  )
  expect(renamed).toBe(200)
  const saved = await list()
  expect(saved).toContainEqual(expect.objectContaining({ id: first, name: '港湾', version: 2 }))
  expect(saved).toContainEqual(expect.objectContaining({ id: next, name: '海岸', version: 1 }))
  return { saved, first }
}

export async function replayRenamedIntent(
  input: Overview & {
    first: string
    next: string
    key: string
    saved: ProjectView[]
    bodies: { name: string; idempotencyKey: string }[]
    outputPath: (name: string) => string
  },
) {
  const { page, id, endpoint, list, home, first, next, key, saved, bodies, outputPath } = input
  const [receipt] = await Promise.all([
    page.waitForResponse((r) => r.url() === endpoint && r.request().method() === 'POST'),
    createWithClient(page, id, 'jm', '海岸', key),
  ])
  expect(receipt.status()).toBe(201)
  expect(await receipt.json()).toEqual({ status: 'ok', project: saved.find((p) => p.id === first) })
  expect(bodies).toEqual([bodies[0], bodies[0], bodies[2], bodies[0]])
  expect(await list()).toEqual(saved)
  await page.goto(home)
  await page.reload()
  const projects = page.locator(
    `[data-testid="project-list"][data-workspace-id="${id}"][data-workbench="jm"]`,
  )
  await expect(projects.getByTestId('project-item')).toHaveCount(2)
  const original = projects.locator(`[data-project-id="${first}"]`)
  await expect(original).toHaveText('港湾')
  await expect(projects.locator(`[data-project-id="${next}"]`)).toHaveText('海岸')
  await projects.screenshot({ path: outputPath('replayed-projects.png') })
  await original.click()
  await expect(page).toHaveURL(home + '/jm/projects/' + first + '/narration?workspaceId=' + id)
  expect(bodies).toHaveLength(4)
}
