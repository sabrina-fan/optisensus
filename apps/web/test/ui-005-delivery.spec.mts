import { captureEntry } from './support/ui-005-evidence.mts'
import { expect, test, type Page, type Response } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startAnimationWebServices } from './support/animation-web-services.mts'
import { createSnapshotOne, assertVideoPlayable } from './support/cy-003-animation-flow.mts'
import { startDeliveryWebServices } from './support/editor-delivery-web-services.mts'
import {
  initializeSourceEditor,
  submitNewHandoff,
  submitRepeatedHandoff,
  verifyProjectListed,
  openTargetFromHistory,
  type HandoffSeed,
} from './support/editor-delivery-web-handoff.mts'

test.use({ trace: 'off', video: 'on', viewport: { width: 1440, height: 900 }, actionTimeout: 15000 })

function isHandoffResponse(response: Response) {
  return response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/handoffs')
}

function watchHandoffPosts(page: Page) {
  const posts: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/handoffs')) {
      posts.push(request.url())
    }
  })
  return posts
}

async function expectHandoffReceipt(
  response: Response,
  expected: { status: number; reused: boolean; targetProjectId: string },
) {
  expect(response.status()).toBe(expected.status)
  const receipt = (await response.json()) as {
    reused: boolean
    project: { id: string }
    handoff: { targetProjectId: string }
  }
  expect(receipt.reused).toBe(expected.reused)
  expect(receipt.project.id).toBe(expected.targetProjectId)
  expect(receipt.handoff.targetProjectId).toBe(expected.targetProjectId)
}

async function authorize(page: Page, services: { webBase: string; cookie: string }, origins: string[]) {
  const blocked: string[] = []
  await blockExternal(
    page,
    services.webBase,
    blocked,
    origins.map((url) => new URL(url).origin),
  )
  const { cookie, webBase } = services
  const separator = cookie.indexOf('=')
  await page
    .context()
    .addCookies([
      { name: cookie.slice(0, separator), value: cookie.slice(separator + 1).split(';')[0]!, url: webBase },
    ])
  return blocked
}

test('UI-005 图书工程交接按同一来源复用，回访打开同一工程', async ({ page }) => {
  const services = await startDeliveryWebServices()
  try {
    const blocked = await authorize(page, services, [services.platform.url, services.simulator.url])
    const source = services.bookSource
    const seed: HandoffSeed = {
      kind: 'book-draft',
      sourceId: 'ui005-book',
      sourceTitle: '书页与旁白',
      projectName: '图书剪辑交接',
      initialSubtitle: '第一章',
      bookId: services.book.id,
    }
    await initializeSourceEditor(page, services, source, '原始字幕')
    await page.getByRole('link', { name: '工程交接', exact: true }).click()
    await expect(page.getByTestId('editor-handoff-panel')).toBeFocused()
    const handoffPosts = watchHandoffPosts(page)
    const createdResponse = page.waitForResponse(isHandoffResponse)
    const target = await submitNewHandoff(page, source, seed, { rapid: true })
    await expectHandoffReceipt(await createdResponse, { status: 201, reused: false, targetProjectId: target })
    await expect.poll(() => handoffPosts.length).toBe(1)
    await verifyProjectListed(page, services, target, seed.projectName)
    const repeatedResponse = page.waitForResponse(isHandoffResponse)
    await submitRepeatedHandoff(page, services, source, seed, target)
    await expectHandoffReceipt(await repeatedResponse, { status: 200, reused: true, targetProjectId: target })
    await expect.poll(() => handoffPosts.length).toBe(2)
    await page.getByTestId('editor-handoff-notice').scrollIntoViewIfNeeded()
    await page.screenshot({ path: '../../.cache/ui005/handoff.png' })
    await openTargetFromHistory(page, services, source, target, seed.projectName)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('UI-005 代码动画选授权模板与图片后冻结参数、生成并播放样片', async ({ page }) => {
  const services = await startAnimationWebServices()
  try {
    const blocked = await authorize(page, services, [services.platform.url])
    await page.goto(
      services.webBase +
        '/workbench/cy/projects/' +
        services.projectId +
        '/animation?workspaceId=' +
        services.workspaceId,
    )
    await expect(page.getByTestId('animation-template-select')).toHaveValue(services.templateId)
    const source = page.getByRole('figure', { name: '输入素材预览' }).locator('img')
    await expect
      .poll(() => source.evaluate((el) => el instanceof HTMLImageElement && el.naturalWidth > 0))
      .toBe(true)
    await expect(page.getByRole('link', { name: /口播原片与文案配对/u })).toHaveAttribute(
      'href',
      '/workbench/cy/projects/' + services.projectId + '/script-pairing?workspaceId=' + services.workspaceId,
    )
    await captureEntry(page, 'animation')
    await expect(page.getByTestId('animation-create-snapshot')).toBeInViewport()
    await createSnapshotOne(page, services)
    await page.getByTestId('animation-preview-button').click()
    await expect(page.getByTestId('animation-preview-verification')).toHaveAttribute(
      'data-passed-count',
      '17',
      { timeout: 30000 },
    )
    await assertVideoPlayable(page, 'animation-preview-video')
    await page.getByTestId('animation-preview-video').scrollIntoViewIfNeeded()
    await page.screenshot({ path: '../../.cache/ui005/render.png' })
    await expect(page.getByTestId('animation-snapshot-item')).toHaveCount(1)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
