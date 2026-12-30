import { assignMemberByEmail, createSessionAccount } from './support/permissions-web-api.mts'
import { readFile } from 'node:fs/promises'
import { expect, type Page } from '@playwright/test'
import { build } from 'vite'
import { resolve } from 'node:path'
import { create, owner } from './support/ic-005-services.mts'
import { services } from './support/ic-002-board-tools.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'

export async function boardPair(page: Page, name: string) {
  const { webBase, apiBase } = services
  const blocked: string[] = []
  await blockExternal(page, webBase, blocked, [
    new URL(services.assets.url).origin,
    new URL(services.platformUrl).origin,
  ])
  const user = await owner(apiBase, name)
  const doc = await create(user, name, false)
  await login(page, webBase, user.headers.Cookie)
  const bundles = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: {
          ic: resolve('lib/business-api/ic.ts'),
          panels: resolve('app/ic-001/canvas/board-actions.ts'),
          session: resolve('lib/workbench-session-identity.ts'),
          workspace: resolve('lib/workspace-client.ts'),
          model: resolve('app/ic-001/canvas/board-model.ts'),
          viewport: resolve('app/ic-002/canvas-lab/viewport.ts'),
        },
        formats: ['es'],
        fileName: (_, name) => name + '.js',
      },
    },
  })
  for (const bundle of Array.isArray(bundles) ? bundles : [bundles]) {
    if (!('output' in bundle)) continue
    for (const item of bundle.output)
      if (item.type === 'chunk')
        await page.route(webBase + '/' + item.fileName, (route) =>
          route.fulfill({ contentType: 'text/javascript', body: item.code }),
        )
  }
  const body = await readFile(new URL('./ic-board.html', import.meta.url), 'utf8')
  await page.route(webBase + '/ic-board.html*', (route) => route.fulfill({ contentType: 'text/html', body }))
  const query = '?workspaceId=' + user.workspace + '&canvasId=' + doc.id
  await page.goto(webBase + '/ic-board.html' + query)
  await expect(page.locator('output')).toHaveText('已打开')
  const react = async () => {
    await page.goto(webBase + '/ic-001/canvas' + query)
    await expect(page.getByTestId('board')).toBeVisible()
  }
  return { blocked, user, doc, react }
}

export async function asViewer(page: Page, workspace: string, name: string) {
  const { apiBase, webBase } = services
  const account = await createSessionAccount(apiBase, name + '@example.test', name)
  await assignMemberByEmail(apiBase, workspace, account.email, 'viewer')
  await login(page, webBase, account.cookie)
  await page.reload()
  await expect(page.getByTestId('board-status')).toContainText('只读')
  return account
}
