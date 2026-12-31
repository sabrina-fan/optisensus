import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { build } from 'vite'
import type { StudioBookDetail } from '../lib/book-studio-client.ts'
import { openStudio, startStudioWebServices, uploadPdf } from './support/cy-011-book-studio-flow.mts'
import { blockExternal } from './support/identity-web-support.mts'

type CyWindow = Window & { cy: typeof import('../lib/business-api/cy.ts') }
type Services = Awaited<ReturnType<typeof startStudioWebServices>>
type Version = Pick<StudioBookDetail, 'id' | 'version'>

async function openEntry(page: Page, services: Services, blocked: string[]) {
  await blockExternal(page, services.webBase, blocked, services.allowedOrigins)
  const entry = fileURLToPath(new URL('../lib/business-api/cy.ts', import.meta.url))
  const output = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'error',
    build: { write: false, lib: { entry, name: 'cy', formats: ['iife'] } },
  })
  const bundle = (Array.isArray(output) ? output : [output])
    .flatMap((result) => ('output' in result ? result.output : []))
    .find((item) => item.type === 'chunk' && item.isEntry)
  if (bundle?.type !== 'chunk') throw new Error('缺少 CY 浏览器入口')
  const url = services.webBase + '/book-settings.html'
  await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
  await page.goto(url)
  await page.addScriptTag({ content: bundle.code })
  return page.evaluate((workspace) => {
    const { bookStudio } = (window as unknown as CyWindow).cy
    return bookStudio.bookStudioBasePath(workspace)
  }, services.workspaceId)
}

async function changeBook(page: Page, base: string) {
  return page.evaluate(async (path) => {
    const { bookStudio } = (window as unknown as CyWindow).cy
    const books = await bookStudio.listStudioBooks(path)
    if (books.length !== 1) throw new Error('未读到唯一合成图书')
    const initial = await bookStudio.openStudioBook(path, books[0]!.id)
    const settings = {
      title: '  书架回读第二版  ',
      dailyEnabled: true,
      dailyTime: '18:09',
      keywords: ['合成书页', '  第二版  ', 9],
      coverPage: 5,
    }
    const updated = await bookStudio.configureStudioBook(path, initial, settings)
    const reopened = await bookStudio.openStudioBook(path, initial.id)
    return { initial, updated, reopened }
  }, base)
}

async function newTitle(page: Page, base: string, original: Version, title: string) {
  return page.evaluate(
    async ({ path, book, title }) => {
      const { bookStudio } = (window as unknown as CyWindow).cy
      try {
        const result = await bookStudio.configureStudioBook(path, book, { title })
        return { version: result.version, title: result.title }
      } catch (error) {
        const { code, status } = error as { code: string; status: number }
        return { code, status }
      }
    },
    { path: base, book: original, title },
  )
}

async function verifyCover(page: Page, base: string, book: StudioBookDetail) {
  const response = page.waitForResponse(
    (reply) =>
      new URL(reply.url()).pathname === base + '/' + book.id + '/pages/5/image' &&
      reply.request().method() === 'GET',
  )
  const actual = await page.evaluate(
    async ({ path, id }) => {
      const { bookStudio, bookPages } = (window as unknown as CyWindow).cy
      const result = await bookStudio.openStudioBook(path, id)
      const image = await bookPages.loadSourcePageImage(
        path,
        id,
        result.coverPage!,
        new AbortController().signal,
      )
      if (image.kind !== 'ready') throw new Error('未取到新版书页')
      const bitmap = await createImageBitmap(image.blob)
      return { width: bitmap.width, height: bitmap.height, result }
    },
    { path: base, id: book.id },
  )
  expect(actual.result).toMatchObject({
    id: book.id,
    coverPage: 5,
    keywords: ['合成书页', '第二版', '9'],
    dailyTime: '18:09',
  })
  expect(actual.width).toBeGreaterThan(0)
  expect(actual.height).toBeGreaterThan(0)
  expect((await response).status()).toBe(200)
  expect((await response).headers()['content-type']).toBe('image/jpeg')
  return actual.result
}

async function verifySettings(html: Page, base: string, writes: unknown[]) {
  const { initial, updated, reopened } = await changeBook(html, base)
  expect(initial).toMatchObject({ title: '合成图书', coverPage: 1, pageCount: 6 })
  expect(updated).toMatchObject({
    id: initial.id,
    title: '书架回读第二版',
    version: initial.version + 1,
    dailyEnabled: true,
    dailyTime: '18:09',
    coverPage: 5,
  })
  expect(updated.dailyAnchor).not.toBe(initial.dailyAnchor)
  expect(updated.nextRunAt).toBeTruthy()
  expect(reopened).toEqual(updated)
  expect(writes).toEqual([
    {
      expectedVersion: initial.version,
      title: updated.title,
      dailyEnabled: true,
      dailyTime: '18:09',
      keywords: ['合成书页', '第二版', '9'],
      coverPage: 5,
    },
  ])
  return updated
}

test('CY-010 正式页导入后独立入口改设置，双窗口只有一个版本生效，失去会话不能写入', async ({
  page,
  context,
}, info) => {
  const services = await startStudioWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, services.webBase, blocked, services.allowedOrigins)
    await openStudio(page, services)
    await uploadPdf(page)
    const html = await context.newPage()
    const other = await context.newPage()
    const base = await openEntry(html, services, blocked)
    await openEntry(other, services, blocked)
    const writes: unknown[] = []
    context.on('request', (request) => {
      if (request.method() === 'PATCH' && request.url().includes(base + '/'))
        writes.push(request.postDataJSON())
    })
    const updated = await verifySettings(html, base, writes)
    await page.reload()
    await expect(page.getByTestId('book-studio-book-title')).toHaveText(updated.title)
    await page.screenshot({ path: info.outputPath('book-reopen.png'), fullPage: true })
    const results = await Promise.all([
      newTitle(html, base, updated, '并发甲'),
      newTitle(other, base, updated, '并发乙'),
    ])
    expect(results).toContainEqual({ code: 'BOOK_VERSION_CONFLICT', status: 412 })
    const latest = await verifyCover(html, base, updated)
    expect(latest.version).toBe(updated.version + 1)
    expect(results).toContainEqual({ version: latest.version, title: latest.title })
    expect(latest.dailyAnchor).toBe(updated.dailyAnchor)
    expect(writes).toHaveLength(3)
    const cookies = await context.cookies()
    await context.clearCookies()
    expect(await newTitle(other, base, latest, '失效会话写入')).toMatchObject({ status: 401 })
    await context.addCookies(cookies)
    expect(await verifyCover(html, base, latest)).toEqual(latest)
    expect(writes).toHaveLength(4)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
