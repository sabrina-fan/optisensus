import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { openAnimation, assertVideoPlayable } from './support/cy-003-animation-flow.mts'
import { startAnimationWebServices } from './support/animation-web-services.mts'
import { generateProxyBytes } from './support/editor-web-media.mts'
import { startEditorWebServices, type EditorWebServices } from './support/editor-web-services.mts'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'

test.use({ trace: 'off', viewport: { width: 1440, height: 900 }, actionTimeout: 15000 })

const forbidden = '独立自动剪辑|即梦数字人|短剧工作室|对标查找'

async function authorize(
  page: Page,
  services: Pick<EditorWebServices, 'webBase' | 'cookie'>,
  origins: string[],
) {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, origins)
  const separator = services.cookie.indexOf('=')
  await page.context().addCookies([
    {
      name: services.cookie.slice(0, separator),
      value: services.cookie.slice(separator + 1).split(';')[0]!,
      url: services.webBase,
    },
  ])
  return blocked
}

async function expectNoDeferredEntry(page: Page) {
  const exposed = await page
    .locator('a, button, input, select, option, textarea, summary, [role="button"], [tabindex]')
    .evaluateAll((nodes, source) => {
      const labels = new RegExp(source, 'u')
      return nodes
        .filter((node) => {
          const element = node as HTMLElement
          const text = [
            element.innerText ?? '',
            element.getAttribute('aria-label') ?? '',
            element.getAttribute('title') ?? '',
            element.getAttribute('placeholder') ?? '',
          ].join(' ')
          return labels.test(text)
        })
        .map((node) => (node as HTMLElement).outerHTML.slice(0, 160))
    }, forbidden)
  expect(exposed).toEqual([])
  await expect(page.getByText(new RegExp(forbidden, 'u'))).toHaveCount(0)
}

test('UI-005 暂缓入口在所有 CY 页面、项目导航和焦点序列中均不暴露', async ({ page }) => {
  const services = await startEditorWebServices({
    sourceBytes: await generateProxyBytes({ durationSeconds: 2 }),
  })
  try {
    const blocked = await authorize(page, services, [
      new URL(services.platform.url).origin,
      new URL(services.simulator.url).origin,
    ])
    const { webBase, workspaceId, projectId } = services
    const query = new URLSearchParams({ workspaceId })
    await page.goto(`${webBase}/workbench/cy?${query}`, { waitUntil: 'domcontentloaded' })
    const modules = page.getByRole('navigation', { name: '创作模块' })
    await expect(modules.getByRole('link')).toHaveText([/工程剪辑/u, /代码动画/u, /图书剪辑/u])
    await expectNoDeferredEntry(page)

    await checkProjectNavigation(page, services, query)

    await page.goto(`${webBase}/workbench/cy/projects/${projectId}/frame-jobs?${query}`, {
      waitUntil: 'domcontentloaded',
    })
    await expect(page.getByTestId('frame-jobs-page')).toBeVisible()
    await expect(page.getByTestId('frame-studio-mode-toggle')).toHaveAttribute('href', /studio=1/u)
    await expectNoDeferredEntry(page)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

async function checkProjectNavigation(
  page: Page,
  { webBase, workspaceId, projectId }: EditorWebServices,
  query: URLSearchParams,
) {
  const routes = [
    'editor',
    'animation',
    'books',
    'library',
    'frame-jobs?studio=1&',
    'history',
    'script-pairing',
    'manuscript',
    'reference-proposals',
    'edit-approvals',
  ]
  for (const route of routes) {
    const separator = route.endsWith('&') ? '' : '?'
    await page.goto(`${webBase}/workbench/cy/projects/${projectId}/${route}${separator}${query}`, {
      waitUntil: 'domcontentloaded',
    })
    await expect(page.locator('main')).toBeVisible()
    await expectNoDeferredEntry(page)
    const toolsButton = page.getByRole('button', { name: /项目导航/u })
    if ((await toolsButton.count()) > 0) await toolsButton.click()
    const menu = page.getByRole('navigation', { name: '项目导航' })
    await expect(menu).toBeVisible()
    const links = menu.getByRole('link')
    await expect(links.filter({ hasNotText: '版本改片' })).toHaveCount(10)
    const revisions = menu.getByRole('link', { name: '版本改片', exact: true })
    await expect(revisions).toHaveCount(1)
    await expect(links).toHaveCount(routes.length + 1)
    const base = `/workbench/cy/projects/${projectId}/`
    for (const [index, target] of routes.entries()) {
      const url = new URL(await links.nth(index).evaluate((node: HTMLAnchorElement) => node.href))
      expect(url.origin).toBe(webBase)
      expect(url.pathname).toBe(base + target.split('?')[0])
      expect(url.searchParams.get('workspaceId')).toBe(workspaceId)
      if (target.startsWith('frame-jobs')) expect(url.searchParams.get('studio')).toBe('1')
    }
    await expect(revisions).toHaveAttribute('href', base + 'revisions?' + query)
    await expectNoDeferredEntry(page)
    if (route === 'edit-approvals') {
      await menu.screenshot({ path: test.info().outputPath('revisions-nav.png') })
      await revisions.press('Enter')
      await expect(page.getByTestId('revisions-missing-edit')).toBeVisible()
      await expect(page.getByRole('link', { name: '返回审批流程' })).toHaveAttribute(
        'href',
        base + 'edit-approvals?' + query,
      )
      await expectNoDeferredEntry(page)
      continue
    }
    if ((await toolsButton.count()) > 0) await page.keyboard.press('Escape')
  }
}

test('UI-005 动画创建与预览快速双击只发单一次并保留冻结参数和选区', async ({ page }) => {
  const services = await startAnimationWebServices()
  try {
    const blocked: string[] = []
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.name))
    await blockExternal(page, services.webBase, blocked, [new URL(services.platform.url).origin])
    await openAnimation(page, services)

    let creations = 0
    let previews = 0
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname
      if (request.method() === 'POST' && path.endsWith('/animations/snapshots')) creations += 1
      if (request.method() === 'POST' && /\/animations\/snapshots\/[^/]+\/preview$/u.test(path)) previews += 1
    })

    await page.getByTestId('animation-create-snapshot').evaluate((node) => {
      const button = node as HTMLButtonElement
      button.click()
      button.click()
    })
    await expect(page.getByTestId('animation-snapshot-count')).toHaveText('1 个快照')
    await expect(page.getByTestId('animation-snapshot-item')).toHaveCount(1)
    const detail = page.getByTestId('animation-snapshot-detail')
    const snapshotId = (await detail.getAttribute('data-snapshot-id')) ?? ''
    expect(snapshotId).not.toBe('')
    expect(creations).toBe(1)

    const preview = page.getByTestId('animation-preview-button')
    await preview.evaluate((node) => {
      const button = node as HTMLButtonElement
      button.click()
      button.click()
    })
    await expect(page.getByTestId('animation-preview-verification')).toHaveAttribute(
      'data-passed-count',
      '17',
      { timeout: 30000 },
    )
    expect(previews).toBe(1)
    await expect(detail).toHaveAttribute('data-snapshot-id', snapshotId)
    await expect(page.getByTestId('animation-width')).toHaveValue('160')
    await expect(page.getByTestId('animation-height')).toHaveValue('90')
    await expect(page.getByTestId('animation-fps')).toHaveValue('2')
    await expect(page.getByTestId('animation-frames')).toHaveValue('2')
    await assertVideoPlayable(page, 'animation-preview-video')
    await page.getByTestId('animation-preview-video').scrollIntoViewIfNeeded()
    await mkdir(resolve(root, '.cache/ui-005-close/evidence'), { recursive: true })
    await page.screenshot({ path: resolve(root, '.cache/ui-005-close/evidence/animation-render.png') })
    expect(blocked).toEqual([])
    expect(errors).toEqual([])
  } finally {
    await services.close()
  }
})
