import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { bundle } from '../business-host-support.mts'
import { workbenchProjectsPath } from '../../lib/workspace-client.ts'
import { studioPdf } from '../../../api/test/support/book-studio-fixture.mts'
import { chromium, expect, type Page } from '@playwright/test'
import { bookStudioBasePath } from '../../lib/book-studio-client.ts'
import { blockExternal } from './identity-web-support.mts'
import { startStudioWebServices, openStudio, type StudioWebServices } from './cy-011-book-studio-flow.mts'
import { prepareDraft } from './cy-015-book-studio-batch-flow.mts'

export async function withStudio(run: (page: Page, services: StudioWebServices) => Promise<void>) {
  const services = await startStudioWebServices({ apiEnv: { OPTISENSUS_CREATION_MAX_PARALLEL: '2' } })
  try {
    const browser = await chromium.launch()
    try {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
        serviceWorkers: 'block',
      })
      const page = await context.newPage()
      const blocked: string[] = []
      await blockExternal(page, services.webBase, blocked, services.allowedOrigins)
      await openStudio(page, services)
      await page
        .getByTestId('book-studio-pdf-input')
        .setInputFiles({ name: '合成图书.pdf', mimeType: 'application/pdf', buffer: studioPdf() })
      await expect(page.getByTestId('book-studio-book-title')).toHaveText('合成图书', { timeout: 45000 })
      await expect(page.getByTestId('book-studio-page')).toHaveCount(6)
      await expect(page.getByTestId('book-studio-error')).toHaveCount(0)
      await prepareDraft(page)
      await run(page, services)
      assert.deepEqual(blocked, [])
    } finally {
      await browser.close()
    }
  } finally {
    await services.close()
  }
}

export async function openBatchHtml(
  page: Page,
  services: StudioWebServices,
  entry: 'cy-batch' | 'cy-book-settings' = 'cy-batch',
) {
  const scripts = await bundle(['cy', 'host'])
  const session = await page.request.get(services.webBase + '/api/workbench')
  const { user } = (await session.json()) as { user: { id: string } }
  const detail = await page.request.get(services.webBase + workbenchProjectsPath(services.workspaceId, 'cy'))
  assert.ok(detail.ok())
  const context = {
    actor: createHash('sha256').update(user.id).digest('hex'),
    projectId: services.projectId,
    detail: (await detail.json()) as unknown,
    base: bookStudioBasePath(services.workspaceId),
    book: await page.getByTestId('book-studio-book-select').inputValue(),
    draftId: await page.getByTestId('book-studio-draft').getAttribute('data-draft-id'),
  }
  const html = await page.context().newPage()
  const url = services.webBase + '/' + entry + '.html'
  const source = await readFile(new URL('./' + entry + '.html', import.meta.url), 'utf8')
  await html.route(url, (route) =>
    route.fulfill({
      body: source.replace(
        />\s*null\s*<\/script>/u,
        () => '>' + JSON.stringify(context).replaceAll('<', '\\u003c') + '</script>',
      ),
      contentType: 'text/html; charset=utf-8',
      headers: { 'Cache-Control': 'no-store' },
    }),
  )
  await html.route(
    (u) => u.origin === services.webBase && scripts.has(u.pathname),
    (route) =>
      route.fulfill({
        body: scripts.get(new URL(route.request().url()).pathname)!,
        contentType: 'text/javascript',
      }),
  )
  html.on('pageerror', (error) => console.error(error.message))
  await html.goto(url)
  return html
}
