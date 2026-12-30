import { readFile } from 'node:fs/promises'
import { expect, type Page } from '@playwright/test'
import { buildPngScripts } from '../business-ic-png-html-support.mts'
import { registerArchiveSuite, type ArchiveFixture } from './ui-ic-canvas-archive-fixture.mts'

export function batchSuite(name: string, count: number) {
  return registerArchiveSuite({
    readThroughPlatform: true,
    email: name + '@example.test',
    accountName: '画布编辑者',
    workspaceName: '风景分镜',
    canvasCount: count,
    canvasName: (i) => '分镜 ' + i,
  })
}

export async function independent(page: Page, state: ArchiveFixture) {
  const base = state.services.webBase
  const scope = await page.request.get(
    base + '/api/workbench/workspaces/' + state.workspaceId + '/workbenches/ic/projects',
  )
  expect(scope.status()).toBe(200)
  for (const [path, body] of await buildPngScripts())
    await page.route(base + path, (route) => route.fulfill({ contentType: 'text/javascript', body }))
  const url = base + '/canvas-batch.html'
  const html = await readFile(new URL('./ic-canvas-batch.html', import.meta.url), 'utf8')
  await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: html }))
  await page.goto(url + '#' + encodeURIComponent(await scope.text()))
}

export function projects(page: Page, state: ArchiveFixture) {
  return page.goto(state.services.webBase + '/workbench/ic?workspaceId=' + state.workspaceId)
}
