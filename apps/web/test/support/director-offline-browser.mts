import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { createInitialDocument } from '../../app/ic-005/director-lab/document.ts'
import { startOnFreePort } from '../../../../tools/dev/services-harness.mts'
import { root, webDir, webEntry } from './identity-fixtures.mts'

const [userId, workspaceId, canvasId, draftId] = [
  'ui-hidden-user',
  'ui-hidden-workspace',
  'ui-hidden-canvas',
  'ui-hidden-draft',
]
const draftKey =
  'ic-director:' + JSON.stringify([userId, workspaceId, canvasId, 'director-1']) + ':' + draftId

const evidence = root + '/.cache/ui-hidden-entries-1229/formal'
const director = createInitialDocument().nodes[0]!
const validDraft = JSON.stringify({
  node: { ...director, metadata: { ...director.metadata, status: 'success' } },
  time: 1_900_000_000_000,
  version: 1,
  project: director.metadata.directorProject,
  nodes: [],
  edges: [],
  ports: [],
})

type SeedOptions = {
  draft: string | null
  grant?: 'valid' | 'expired' | 'mismatch'
  online?: boolean
  delayLockMs?: number
}

type Media = { width: number; height: number; colorScheme: 'light' | 'dark'; reducedMotion?: 'reduce' }

async function startWeb() {
  return startOnFreePort({
    args: [webEntry],
    cwd: webDir,
    env: (port) => ({
      ...process.env,
      NODE_ENV: 'production',
      OPTISENSUS_WEB_HOST: '127.0.0.1',
      OPTISENSUS_WEB_PORT: String(port),
    }),
    health: (port) => `http://127.0.0.1:${port}/api/health`,
    label: 'Web',
  })
}

function offlineUrl(base: string): string {
  return base + '/ic-001/canvas/director-offline#director-draft=' + draftId
}

async function seedOfflinePage(context: BrowserContext, options: SeedOptions): Promise<void> {
  await context.addInitScript(
    ({ draft, grant, online, delayLockMs, accessKey, recordKey, owner, until }) => {
      let simulatedOnline = online
      Object.defineProperty(Navigator.prototype, 'onLine', {
        configurable: true,
        get: () => simulatedOnline,
      })
      ;(window as Window & { __setUiHiddenOnline?: (online: boolean) => void }).__setUiHiddenOnline = (
        next,
      ) => {
        simulatedOnline = next
        window.dispatchEvent(new Event(next ? 'online' : 'offline'))
      }
      if (delayLockMs > 0) {
        const locks = navigator.locks as unknown as {
          request: (...args: unknown[]) => Promise<unknown>
        }
        const original = locks.request.bind(locks)
        Object.defineProperty(locks, 'request', {
          configurable: true,
          value: (...args: unknown[]) =>
            new Promise<unknown>((resolve, reject) => {
              window.setTimeout(() => {
                void original(...args).then(resolve, reject)
              }, delayLockMs)
            }),
        })
      }
      if (!location.protocol.startsWith('http')) return
      localStorage.clear()
      if (grant) {
        const record =
          grant === 'valid'
            ? { user: owner, until }
            : grant === 'expired'
              ? { user: owner, until: until - 3_600_000 }
              : { user: owner + '-other', until }
        localStorage.setItem(accessKey, JSON.stringify(record))
      }
      if (draft !== null) localStorage.setItem(recordKey, draft)
    },
    {
      ...options,
      online: options.online ?? false,
      delayLockMs: options.delayLockMs ?? 0,
      accessKey: 'ic-director-access:' + workspaceId,
      recordKey: draftKey,
      owner: userId,
      until: Date.now() + 600_000,
    },
  )
}

async function openOfflinePage(
  browser: Browser,
  base: string,
  options: SeedOptions,
  media: Media = { width: 390, height: 844, colorScheme: 'light', reducedMotion: 'reduce' },
) {
  const context = await browser.newContext({
    viewport: { width: media.width, height: media.height },
    colorScheme: media.colorScheme,
    reducedMotion: media.reducedMotion ?? 'reduce',
  })
  const blocked: string[] = []
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin === base) return route.continue()
    blocked.push(route.request().url())
    return route.abort('blockedbyclient')
  })
  await context.routeWebSocket(/^wss?:/i, async (socket) => {
    blocked.push(socket.url())
    await socket.close()
  })
  await seedOfflinePage(context, options)
  const page = await context.newPage()
  const apiCalls: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/api/')) apiCalls.push(request.method() + ' ' + path)
  })
  return { context, page, blocked, apiCalls }
}

test('IC-OFFLINE 损坏草稿显示恢复失败态并保留原记录', { timeout: 45000 }, async (t) => {
  await mkdir(evidence, { recursive: true })
  const web = await startWeb()
  t.after(() => web.running.stop())
  const browser = await chromium.launch({ headless: true })
  t.after(() => browser.close())
  const base = `http://127.0.0.1:${web.port}`
  const { context, page, blocked, apiCalls } = await openOfflinePage(browser, base, {
    draft: '{"bad"',
    grant: 'valid',
  })
  t.after(() => context.close())
  await page.goto(offlineUrl(base), { waitUntil: 'domcontentloaded' })

  const unavailable = page.getByTestId('director-offline-unavailable')
  await unavailable.waitFor({ timeout: 4000 })
  assert.equal(await unavailable.getAttribute('data-kind'), 'unavailable')
  assert.match((await unavailable.textContent()) ?? '', /无法恢复/)
  assert.match((await unavailable.textContent()) ?? '', /原记录已保留/)
  assert.equal(await unavailable.locator('[role="alert"]').count(), 1)
  assert.equal(await page.getByTestId('director-offline-empty').count(), 0)
  assert.equal(await page.getByTestId('director-overlay').count(), 0)
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), draftKey), '{"bad"')

  await page.evaluate((key) => localStorage.removeItem(key), draftKey)
  await page.getByTestId('director-offline-retry').click()
  await page.getByTestId('director-offline-empty').waitFor()
  await page.screenshot({ path: evidence + '/retry-empty.png', fullPage: true })
  assert.deepEqual(blocked, [])
  assert.deepEqual(apiCalls, [])
})

test('IC-OFFLINE 键盘重试后焦点回到重新检查', { timeout: 45000 }, async (t) => {
  const web = await startWeb()
  t.after(() => web.running.stop())
  const browser = await chromium.launch({ headless: true })
  t.after(() => browser.close())
  const base = `http://127.0.0.1:${web.port}`
  const { context, page } = await openOfflinePage(browser, base, { draft: null })
  t.after(() => context.close())
  await page.goto(offlineUrl(base), { waitUntil: 'domcontentloaded' })
  await page.getByTestId('director-offline-empty').waitFor()

  await page.keyboard.press('Tab')
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('os-skip-link')), true)
  await page.keyboard.press('Enter')
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'os-main-content')
  await page.keyboard.press('Tab')
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute('data-testid')),
    'director-offline-retry',
  )
  assert.equal(
    await page.getByTestId('director-offline-retry').evaluate((element) => {
      const style = getComputedStyle(element)
      return (
        element.matches(':focus-visible') && style.outlineStyle !== 'none' && style.outlineWidth !== '0px'
      )
    }),
    true,
  )

  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await page.getByTestId('director-offline-empty').waitFor()
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute('data-testid')),
    'director-offline-retry',
  )
})

async function verifyLoading(browser: Browser, base: string): Promise<void> {
  const { context, page, blocked, apiCalls } = await openOfflinePage(browser, base, {
    draft: validDraft,
    grant: 'valid',
    delayLockMs: 900,
  })
  try {
    await page.goto(offlineUrl(base), { waitUntil: 'domcontentloaded' })
    const loading = page.getByTestId('director-offline-loading')
    await loading.waitFor()
    assert.equal(await loading.getAttribute('data-kind'), 'loading')
    assert.match((await loading.textContent()) ?? '', /正在检查本地草稿/)
    assert.equal(await loading.locator('[aria-busy="true"]').count(), 1)
    assert.equal(
      await page.evaluate(() =>
        [...document.querySelectorAll('*')].some((element) => {
          const style = getComputedStyle(element)
          return (
            (style.animationName !== 'none' && parseFloat(style.animationDuration) > 0) ||
            style.transitionDuration.split(',').some((duration) => parseFloat(duration) > 0)
          )
        }),
      ),
      false,
    )
    await page.getByTestId('director-overlay').waitFor({ timeout: 5000 })
    await loading.waitFor({ state: 'detached' })
    assert.equal(await page.getByTestId('director-offline-empty').count(), 0)
    assert.equal(await page.getByTestId('director-offline-unavailable').count(), 0)
    assert.deepEqual(blocked, [])
    assert.equal(
      apiCalls.every((call) => call.endsWith(' /api/ic/director/actor')),
      true,
      JSON.stringify(apiCalls),
    )
  } finally {
    await context.close()
  }
}

async function verifyEmptyAndReturn(browser: Browser, base: string): Promise<void> {
  const { context, page, blocked, apiCalls } = await openOfflinePage(browser, base, {
    draft: null,
    online: false,
  })
  try {
    await page.goto(base + '/cy-007/frame-player/preview', { waitUntil: 'domcontentloaded' })
    apiCalls.length = 0
    await page.goto(offlineUrl(base), { waitUntil: 'domcontentloaded' })
    await page.getByTestId('director-offline-empty').waitFor()
    assert.equal(await page.getByTestId('director-offline-retry').count(), 1)
    assert.equal(await page.getByRole('link', { name: /返回画布|重新打开画布/ }).count(), 0)
    assert.deepEqual(apiCalls, [])
    await page.evaluate(() =>
      (window as Window & { __setUiHiddenOnline?: (online: boolean) => void }).__setUiHiddenOnline?.(true),
    )
    const back = page.getByRole('link', { name: '返回画布项目管理' })
    await back.waitFor()
    assert.equal(await back.getAttribute('href'), '/ic-001/canvas')
    await page.goBack({ waitUntil: 'domcontentloaded' })
    assert.equal(new URL(page.url()).pathname, '/cy-007/frame-player/preview')
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
}

async function verifyGrantDenials(browser: Browser, base: string): Promise<void> {
  for (const grant of ['expired', 'mismatch'] as const) {
    const { context, page } = await openOfflinePage(browser, base, { draft: validDraft, grant })
    try {
      await page.goto(offlineUrl(base), { waitUntil: 'domcontentloaded' })
      await page.getByTestId('director-offline-empty').waitFor()
      assert.equal(await page.getByTestId('director-overlay').count(), 0)
      assert.equal(await page.evaluate((key) => localStorage.getItem(key), draftKey), validDraft)
    } finally {
      await context.close()
    }
  }
}

async function verifyLockConflict(browser: Browser, base: string): Promise<void> {
  const { context, page, blocked } = await openOfflinePage(browser, base, {
    draft: JSON.stringify({
      version: 1,
      node: { type: 'director', id: 'director-1' },
      time: 1_900_000_000_000,
    }),
    grant: 'valid',
  })
  try {
    await page.goto(base + '/api/health', { waitUntil: 'domcontentloaded' })
    await page.evaluate((key) => {
      const holder = window as Window & { __uiHiddenLockHeld?: boolean }
      holder.__uiHiddenLockHeld = false
      void navigator.locks.request(key, { ifAvailable: true }, (lock) => {
        if (!lock) return
        holder.__uiHiddenLockHeld = true
        return new Promise<void>(() => {})
      })
    }, draftKey)
    await page.waitForFunction(
      () => (window as Window & { __uiHiddenLockHeld?: boolean }).__uiHiddenLockHeld === true,
    )
    const recovery = await context.newPage()
    await recovery.goto(offlineUrl(base), { waitUntil: 'domcontentloaded' })
    const unavailable = recovery.getByTestId('director-offline-unavailable')
    await unavailable.waitFor({ timeout: 4000 })
    assert.match((await unavailable.textContent()) ?? '', /其他窗口/)
    assert.equal(await recovery.getByTestId('director-offline-empty').count(), 0)
    assert.equal(await recovery.getByTestId('director-offline-retry').count(), 1)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
}

async function measureUnavailable(page: Page) {
  return page.evaluate(() => {
    const action = document.querySelector('[data-testid="director-offline-retry"]')
    if (!(action instanceof HTMLElement)) throw new Error('缺少重新检查按钮')
    const rect = action.getBoundingClientRect()
    const hit = document.elementFromPoint(
      Math.min(innerWidth - 1, Math.max(0, rect.x + rect.width / 2)),
      Math.min(innerHeight - 1, Math.max(0, rect.y + rect.height / 2)),
    )
    const offscreen = [...document.querySelectorAll('button,a')].filter((element) => {
      const bounds = element.getBoundingClientRect()
      return bounds.width > 0 && bounds.height > 0 && (bounds.left < -1 || bounds.right > innerWidth + 1)
    })
    const moving = [...document.querySelectorAll('*')].filter((element) => {
      const style = getComputedStyle(element)
      return (
        (style.animationName !== 'none' && parseFloat(style.animationDuration) > 0) ||
        style.transitionDuration.split(',').some((duration) => parseFloat(duration) > 0)
      )
    })
    return {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      rect: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
      hit: hit ? action === hit || action.contains(hit) || hit.contains(action) : false,
      offscreen: offscreen.length,
      moving: moving.length,
    }
  })
}

async function verifyLayoutAt(
  browser: Browser,
  base: string,
  width: number,
  colorScheme: 'light' | 'dark',
): Promise<void> {
  const height = width === 390 ? 844 : 900
  const { context, page, blocked, apiCalls } = await openOfflinePage(
    browser,
    base,
    { draft: '{"bad"', grant: 'valid' },
    { width, height, colorScheme },
  )
  try {
    await page.goto(offlineUrl(base), { waitUntil: 'domcontentloaded' })
    await page.locator(`html[data-theme="${colorScheme}"]`).waitFor()
    await page.getByTestId('director-offline-unavailable').waitFor({ timeout: 4000 })
    const metrics = await measureUnavailable(page)
    assert.equal(metrics.scrollWidth, metrics.clientWidth)
    assert.equal(metrics.offscreen, 0)
    assert.equal(metrics.moving, 0)
    assert.ok(metrics.rect.left >= 0 && metrics.rect.right <= width)
    assert.ok(metrics.rect.top >= 0 && metrics.rect.bottom <= height)
    assert.equal(metrics.hit, true)
    await page.screenshot({
      path: evidence + `/unavailable-${colorScheme}-${width}.png`,
      fullPage: true,
    })
    assert.deepEqual(blocked, [])
    assert.deepEqual(apiCalls, [])
  } finally {
    await context.close()
  }
}

test('IC-OFFLINE 加载、空态、授权、锁冲突及三宽双主题覆盖', { timeout: 90000 }, async (t) => {
  await mkdir(evidence, { recursive: true })
  const web = await startWeb()
  t.after(() => web.running.stop())
  const browser = await chromium.launch({ headless: true })
  t.after(() => browser.close())
  const base = `http://127.0.0.1:${web.port}`
  await t.test('加载态在减少动效下静止，随后恢复有效草稿', () => verifyLoading(browser, base))
  await t.test('离线空态只保留重试，恢复联网显示返回并支持浏览器返回', () =>
    verifyEmptyAndReturn(browser, base),
  )
  await t.test('过期或不匹配的本地授权不展示草稿', () => verifyGrantDenials(browser, base))
  await t.test('草稿被另一窗口持锁时显示恢复失败态', () => verifyLockConflict(browser, base))
  await t.test('损坏记录在 390/820/1440 双主题下无溢出遮挡并禁用动效', async () => {
    for (const width of [390, 820, 1440])
      for (const colorScheme of ['light', 'dark'] as const)
        await verifyLayoutAt(browser, base, width, colorScheme)
  })
})
