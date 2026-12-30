import { expect, type Page } from '@playwright/test'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startPreviewWebServices } from './support/preview-web-services.mts'
import { create } from './support/ic-005-services.mts'
import { read } from './support/ic-002-board-tools.mts'
import { createNode } from '../app/ic-001/canvas/board-model.ts'

export async function nodePage(
  page: Page,
  check: (scene: Awaited<ReturnType<typeof setup>>) => Promise<void>,
) {
  const s = await startPreviewWebServices(undefined, true)
  try {
    const scene = await setup(s, page)
    await check(scene)
    expect(scene.blocked).toEqual([])
  } finally {
    await s.close()
  }
}
async function setup(s: Awaited<ReturnType<typeof startPreviewWebServices>>, page: Page) {
  const base = s.apiBase + '/v1/workbench/workspaces/' + s.workspaceId + '/workbenches/ic/canvases'
  const user = {
    base,
    workspace: s.workspaceId,
    email: s.email,
    headers: { Cookie: s.accountCookie, 'Content-Type': 'application/json' },
  }
  const canvas = await create(user, '晨光与海面', false)
  const movie = createNode('video', { x: 30, y: 160 })
  const photo = createNode('image', { x: 500, y: 160 })
  movie.metadata = { prompt: '慢慢推近', seconds: 6 }
  photo.metadata = {
    generationInvocationId: 'task',
    generationSnapshot: { prompt: '晨光\n海面' },
    prompt: '改稿',
    assetReference: { assetId: 'photo', versionId: 'v1' },
    dataUrl:
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPZ0AAAAASUVORK5CYII=',
  }
  const saved = await fetch(base + '/' + canvas.id + '/document', {
    method: 'PUT',
    headers: user.headers,
    body: JSON.stringify({
      expectedVersion: canvas.version,
      document: { ...canvas.document, nodes: [movie, photo] },
    }),
  })
  expect(saved.status).toBe(200)
  const blocked: string[] = []
  await blockExternal(page, s.webBase, blocked, [new URL(s.platform.url).origin])
  await loginBrowserAccount(page, s.webBase, s.email)
  const url = s.webBase + '/ic-001/canvas?workspaceId=' + s.workspaceId + '&canvasId=' + canvas.id
  await page.goto(url)
  await expect(page.getByTestId('board')).toBeVisible()
  return { s, user, canvas, movie, photo, blocked, url, read: () => read(user, canvas.id) }
}
