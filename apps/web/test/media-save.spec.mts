import { expect, test, type Page } from '@playwright/test'
import { workbenchProjectsPath } from '../lib/workspace-client.ts'
import { existsSync } from 'node:fs'
import { build } from 'vite'
import { resolve } from 'node:path'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { createProject } from './support/permissions-web-api.mts'
import { prepareWebPermissions } from './support/permissions-web-setup.mts'
import { deliveryWorkbenchCases } from './support/delivery-web-scenarios.mts'
import { root } from './support/identity-fixtures.mts'
import {
  deliveryScreenshot,
  readJsonDownload,
  sha256Of,
  storageCounts,
  submitDeliveryForm,
} from './support/delivery-web-flow.mts'
import { openCyDeliveryPanel, openIcCanvasTool, openJmDeliveryPanel } from './support/panel-navigation.mts'
import {
  buildDeliveryItemPayload,
  deliveryBasePath,
  DELIVERY_WORKBENCH_CONFIG,
} from '../lib/delivery-model.ts'

type Entry = ReturnType<typeof deliveryWorkbenchCases>[number]

async function htmlHost(page: Page, origin: string) {
  const bundle = resolve(root, '.cache/business-api')
  const directory = existsSync(resolve(bundle, 'shared.js'))
    ? bundle
    : resolve(root, '.cache/media-save/business-api')
  if (directory !== bundle) {
    await build({
      configFile: false,
      publicDir: false,
      envDir: false,
      base: './',
      build: {
        outDir: directory,
        lib: {
          entry: {
            shared: resolve(root, 'apps/web/lib/business-api/shared.ts'),
            host: resolve(root, 'apps/web/lib/business-api/host.ts'),
          },
          formats: ['es'],
          fileName: (_, name) => name + '.js',
        },
      },
    })
  }
  const prefix = origin + '/media-save/'
  await page.route(prefix + '**', (route) => {
    const file = route.request().url().slice(prefix.length)
    if (file === 'index.html')
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><meta charset="utf-8"><title>项目媒体</title>
    <style>body{font:16px system-ui;margin:3rem;color:#253348}output{display:block;white-space:pre-line;line-height:2}</style>
    <h1>项目媒体保存回执</h1><output></output>
    <script type="module">
      import {bindBusinessHost} from './host.js'
      import {delivery} from './shared.js'
      const output = document.querySelector('output')
      window.save = ({scope,base,input}) => {
        const host = bindBusinessHost({...scope,clear:()=>output.replaceChildren(),onLoss:()=>output.textContent='授权变化'})
        return host.run(async ()=>{
          const saved = await delivery.createDeliveryArchive(base,input)
          if (!saved.ok) return saved.message
          const opened = await delivery.getDeliveryArchive(base,saved.data.archive.id)
          if (!opened.ok) return opened.message
          const {archive} = opened.data
          return [archive.workbench,archive.status,archive.items[0].fileName,archive.items[0].versionId,archive.manifestSha256].join('\\n')
        },text=>output.textContent=text)
      }
    </script>`,
      })
    if (!/^[\w.-]+\.m?js$/u.test(file)) return route.abort()
    return route.fulfill({ path: resolve(directory, file), contentType: 'text/javascript' })
  })
  return prefix + 'index.html'
}

async function openPanel(page: Page, origin: string, workspaceId: string, entry: Entry) {
  if (entry.workbench === 'ic') await openIcCanvasTool(page, origin, workspaceId, '交付归档')
  else if (entry.workbench === 'cy') await openCyDeliveryPanel(page, origin, workspaceId, entry.projectId)
  else await openJmDeliveryPanel(page, origin, workspaceId, entry.projectId)
  const selector = page.getByTestId('delivery-project-select')
  if ((await selector.inputValue()) !== entry.projectId) await selector.selectOption(entry.projectId)
  await expect(selector).toHaveValue(entry.projectId)
}

test('SH-MEDIA-SAVE 三台同源 HTML 保存、React 复用版本与回执丢失重试', async ({ page }) => {
  const services = await startWebServices()
  try {
    const { webBase, assets } = services
    const data = await prepareWebPermissions(services.apiBase)
    const workspaceId = data.workspaces.multi
    const other = await createProject(
      services.apiBase,
      data.accounts.multi.cookie,
      workspaceId,
      'ic',
      '回执隔离',
    )
    await blockExternal(page, webBase, services.blocked)
    await loginBrowserAccount(page, webBase, data.accounts.multi.email)
    const url = await htmlHost(page, webBase)
    for (const entry of deliveryWorkbenchCases(data)) {
      const { workbench, projectId, date } = entry
      const file = entry.files[0]!
      const base = deliveryBasePath(workspaceId, workbench, projectId)
      const before = storageCounts(assets.requests)
      await verifyVersion(page, entry, { webBase, workspaceId, userId: data.accounts.multi.userId, url })
      expect(storageCounts(assets.requests).uploads - before.uploads).toBe(1)
      await page.getByTestId('delivery-key-input').fill('')
      await loseReceipt(page, webBase + base)
      await submitDeliveryForm(page, { date, files: [file] })
      await expect(page.getByTestId('delivery-form-error')).toBeVisible()
      await page.getByTestId('delivery-submit').click()
      await expect(page.getByTestId('delivery-file-row')).toHaveCount(0)
      expect(storageCounts(assets.requests).uploads - before.uploads).toBe(2)
      expect(storageCounts(assets.requests).holds - before.holds).toBe(2)
      await page.getByTestId('delivery-notice').scrollIntoViewIfNeeded()
      await deliveryScreenshot(page, 'media-react-' + workbench + '.png')
      if (workbench === 'ic') await switchedProject(page, webBase + base, entry, other.id)
      if (workbench === 'jm') await changedSelection(page, webBase + base, entry)
      if (workbench === 'cy') {
        assets.failNext('complete')
        await submitDeliveryForm(page, { date, files: [file] })
        await expect(page.getByTestId('delivery-retry')).toBeVisible()
        assets.failNext('complete')
        await page.getByTestId('delivery-retry').click()
        await expect(page.getByTestId('delivery-retry')).toBeEnabled()
        await expect(page.getByTestId('delivery-notice')).toHaveAttribute('data-tone', 'error')
        await page
          .getByTestId('delivery-panel')
          .screenshot({ path: resolve(root, '.cache/sh-007/media-retry.png') })
        await page.getByTestId('delivery-retry').click()
        await expect(page.getByTestId('delivery-manifest-sha')).toBeVisible()
      }
    }
    expect(services.blocked).toEqual([])
  } finally {
    await services.close()
  }
})

async function changedSelection(page: Page, path: string, entry: Entry) {
  await beforeReceipt(page, path, entry, () => page.getByTestId('delivery-kind-0').selectOption('segment'))
  await expect(page.getByTestId('delivery-submit')).toBeEnabled()
  await expect(page.getByTestId('delivery-kind-0')).toHaveValue('segment')
  await page.getByTestId('delivery-submit').click()
  await expect(page.getByTestId('delivery-file-row')).toHaveCount(0)
  await expect(page.getByTestId('delivery-item')).toContainText('分段视频')
}

async function switchedProject(page: Page, path: string, entry: Entry, other: string) {
  const selector = page.getByTestId('delivery-project-select')
  await beforeReceipt(page, path, entry, async () => {
    await selector.selectOption(other)
    await expect(page.getByTestId('delivery-file-row')).toHaveCount(0)
    await page
      .getByTestId('delivery-file-input')
      .setInputFiles({ name: 'next.png', mimeType: 'image/png', buffer: Buffer.from('second') })
  })
  await expect(selector).toHaveValue(other)
  await expect(page.getByTestId('delivery-file-row')).toContainText('next.png')
  await expect(page.getByTestId('delivery-archive-count')).toHaveText('0 份归档')
  await expect(page.getByTestId('delivery-notice')).toHaveCount(0)
}

async function verifyVersion(
  page: Page,
  entry: Entry,
  scopeInfo: { webBase: string; workspaceId: string; userId: string; url: string },
) {
  const { webBase, workspaceId, userId, url } = scopeInfo
  const { workbench, projectId, date } = entry
  const file = entry.files[0]!
  const base = deliveryBasePath(workspaceId, workbench, projectId)
  const key = 'save-' + workbench
  const item = buildDeliveryItemPayload({
    index: 0,
    kind: DELIVERY_WORKBENCH_CONFIG[workbench].primaryKind,
    fileName: file.name,
    contentType: file.mimeType,
    bytes: file.buffer,
    sha256: sha256Of(file.buffer),
  })
  const response = await page.request.get(webBase + workbenchProjectsPath(workspaceId, workbench))
  expect(response.ok()).toBe(true)
  const detail: unknown = await response.json()
  const scope = { actor: sha256Of(Buffer.from(userId)), detail, projectId }
  await page.goto(url)
  const save = () =>
    page.evaluate(
      async (input) => {
        const host = window as Window & { save?: (data: unknown) => Promise<void> }
        if (!host.save) throw new Error('同源交付宿主未加载')
        await host.save(input)
      },
      {
        scope,
        base,
        input: { archiveKey: key, archiveDate: date, items: [item] },
      },
    )
  await loseReceipt(page, webBase + base)
  await save()
  await expect(page.locator('output')).toContainText('请稍后重试')
  await save()
  const lines = (await page.locator('output').innerText()).split('\n')
  expect(lines.slice(0, 3)).toEqual([workbench, 'complete', file.name])
  expect(lines[3]).toBeTruthy()
  expect(lines[4]).toMatch(/^[a-f0-9]{64}$/u)
  await deliveryScreenshot(page, 'media-html-' + workbench + '.png')
  await openPanel(page, webBase, workspaceId, entry)
  await submitDeliveryForm(page, { date, key, files: [file] })
  await expect(page.getByTestId('delivery-manifest-sha')).toHaveText(lines[4]!)
  await expect(page.getByTestId('delivery-notice')).toContainText('复用')
  const { manifest } = await readJsonDownload(page, page.getByTestId('delivery-manifest-download'))
  expect(manifest.items).toMatchObject([{ versionId: lines[3], sha256: item.sha256 }])
}

async function beforeReceipt(page: Page, path: string, entry: Entry, change: () => Promise<unknown>) {
  await page.route(
    path,
    async (route) => {
      const response = await route.fetch()
      await change()
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  const received = page.waitForResponse(path)
  await submitDeliveryForm(page, { date: entry.date, files: entry.files })
  await received
}

async function loseReceipt(page: Page, path: string) {
  await page.route(
    path,
    async (route) => {
      const response = await route.fetch()
      expect(response.ok()).toBe(true)
      await route.abort()
    },
    { times: 1 },
  )
}
