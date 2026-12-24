import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { root } from './support/identity-fixtures.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import {
  setupPromptWorkspace,
  verifyPromptLibraryFlow,
  verifyPromptViewerReadOnly,
  type PromptWebFixtures,
} from './support/ic-009-prompts-scenario.mts'

test.describe.configure({ mode: 'serial' })

const evidenceDir = resolve(root, '.scratch/delivery/evidence/ic-009')
let services: WebServices
let fixtures: PromptWebFixtures

test.beforeAll(async () => {
  await mkdir(evidenceDir, { recursive: true })
  services = await startWebServices()
  fixtures = await setupPromptWorkspace(
    services.apiBase,
    'ic-009-owner@example.test',
    'ic-009-viewer@example.test',
  )
})

test.afterAll(async () => {
  await services?.close()
  if (services) expect(services.blocked, '浏览器只应访问本机 Web 与 API').toEqual([])
})

test('IC-009 提示词分类、搜索、引用、编辑删除与生成快照读回', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await loginBrowserAccount(page, services.webBase, fixtures.ownerEmail)
  await page.goto(
    `${services.webBase}/workbench/ic?workspaceId=${encodeURIComponent(fixtures.workspaceId)}`,
    { waitUntil: 'networkidle' },
  )
  await expect(page.getByTestId('prompt-panel')).toBeVisible()
  await verifyPromptLibraryFlow(page, evidenceDir)
})

test('IC-009 只读角色可读回快照但不能写入提示词库', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await loginBrowserAccount(page, services.webBase, fixtures.viewerEmail)
  await page.goto(
    `${services.webBase}/workbench/ic?workspaceId=${encodeURIComponent(fixtures.workspaceId)}`,
    { waitUntil: 'networkidle' },
  )
  await expect(page.getByTestId('prompt-panel')).toBeVisible()
  await verifyPromptViewerReadOnly(page)
})
