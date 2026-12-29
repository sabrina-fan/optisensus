import { expect, test, type Browser, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SAFE_FRAGMENT, checkAstPreview } from '../app/mp-007/render-lab/ast-preview.ts'
import { recipeScenarioById } from '../app/mp-007/render-lab/recipe-scenarios.ts'
import {
  defaultLabApprovals,
  evaluateRecipeSpec,
  injectedRemotionApprovals,
} from '../app/mp-007/render-lab/render-lab-model.ts'
import { startOnFreePort, type RunningProcess } from '../../../tools/dev/services-harness.mts'

const root = resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const webDir = resolve(root, 'apps/web')
const shotPhase = process.env.LABS_FOUNDATION_SHOT_PHASE ?? 'after'
const shotDir = resolve(root, '.cache/labs-foundation-1229', shotPhase)
const VIEWPORTS = [
  [1440, 900],
  [820, 900],
  [390, 844],
] as const
const THEMES = ['light', 'dark'] as const

let server: RunningProcess
let base: string

type RequestRecord = { method: string; url: string }

function shotPath(name: string): string {
  return resolve(shotDir, name)
}

function sideEffectRequests(requests: readonly RequestRecord[], start: number): RequestRecord[] {
  return requests.slice(start).filter((request) => {
    if (request.method !== 'GET') return true
    try {
      return new URL(request.url).pathname.startsWith('/api/')
    } catch {
      return true
    }
  })
}

test.beforeAll(async () => {
  await mkdir(shotDir, { recursive: true })
  const started = await startOnFreePort({
    args: [resolve(webDir, 'scripts/start.mts')],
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
  server = started.running
  base = `http://127.0.0.1:${started.port}`
})

test.afterAll(async () => {
  await server?.stop().catch(() => undefined)
})

async function openRoute(
  browser: Browser,
): Promise<{ page: Page; blocked: string[]; requests: RequestRecord[] }> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const blocked: string[] = []
  const requests: RequestRecord[] = []
  await context.route('**/*', (route) => {
    const url = route.request().url()
    if (url.startsWith(base) || url.startsWith('blob:') || url.startsWith('data:')) {
      return route.continue()
    }
    blocked.push(url)
    return route.abort('blockedbyclient')
  })
  await context.routeWebSocket(/^wss?:/iu, async (socket) => {
    blocked.push(socket.url())
    await socket.close()
  })
  const page = await context.newPage()
  page.on('request', (request) => requests.push({ method: request.method(), url: request.url() }))
  await page.goto(`${base}/mp-007/render-lab`, { waitUntil: 'domcontentloaded' })
  return { page, blocked, requests }
}

async function settlePage(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready
    window.scrollTo(0, 0)
    await new Promise((resolveFrame) => requestAnimationFrame(resolveFrame))
  })
}

test('渲染实验室：AST 标签白名单拒绝大小写变形和非白名单组件标签', async ({ browser }) => {
  const { page, blocked } = await openRoute(browser)
  try {
    await page.getByTestId('render-ast-source').fill(SAFE_FRAGMENT.replace('<div>', '<Iframe>'))
    await page.getByTestId('render-ast-check-button').click()
    await expect(page.getByTestId('render-ast-result')).toHaveAttribute('data-state', 'rejected')
    await expect(page.getByTestId('render-ast-result')).toHaveAttribute('data-detail', 'JSX_TAG:iframe')
    await page.screenshot({ path: shotPath('render-ast-rejected.png'), fullPage: true })
    expect(blocked).toEqual([])
  } finally {
    await page.context().close()
  }
})

test('渲染实验室：AST 空输入可恢复，重复校验保持结果且不增加请求', async ({ browser }) => {
  const { page, blocked, requests } = await openRoute(browser)
  try {
    const start = requests.length
    await page.getByTestId('render-ast-source').fill('')
    await expect(page.getByTestId('render-ast-result')).toHaveAttribute('data-state', 'rejected')
    await expect(page.getByTestId('render-ast-result')).toHaveAttribute('data-detail', 'SOURCE_EMPTY')
    await page.getByTestId('render-ast-sample-safe').click()
    await expect(page.getByTestId('render-ast-result')).toHaveAttribute('data-state', 'allowed')
    for (let index = 0; index < 3; index += 1) {
      await page.getByTestId('render-ast-check-button').click()
    }
    await expect(page.getByTestId('render-ast-result')).toHaveAttribute('data-code', 'OK')
    expect(Number(await page.getByTestId('render-ast-result').getAttribute('data-bytes'))).toBeGreaterThan(0)
    expect(sideEffectRequests(requests, start)).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await page.context().close()
  }
})

test('渲染实验室：注入许可后仍不可执行，撤权立即恢复门禁阻断', async ({ browser }) => {
  const { page, blocked, requests } = await openRoute(browser)
  try {
    const start = requests.length
    await expect(page.getByTestId('render-lab')).toHaveAttribute('data-approval-mode', 'default')
    await page.getByTestId('render-recipe-scenario-remotion-blocked').click()
    await expect(page.getByTestId('render-recipe-result')).toHaveAttribute(
      'data-code',
      'RENDER_LICENSE_BLOCKED',
    )
    await page.getByTestId('render-remotion-inject').click()
    await expect(page.getByTestId('render-lab')).toHaveAttribute('data-approval-mode', 'injected')
    await expect(page.getByTestId('render-license-result')).toHaveAttribute(
      'data-remotion-license',
      'approved',
    )
    await expect(page.getByTestId('render-license-result')).toHaveAttribute('data-remotion-runtime', 'false')
    await expect(page.getByTestId('render-recipe-result')).toHaveAttribute(
      'data-code',
      'RENDER_ENGINE_UNAVAILABLE',
    )
    await expect(page.getByTestId('render-recipe-result')).toHaveAttribute('data-executed', 'false')
    await page.getByTestId('render-remotion-inject').click()
    await expect(page.getByTestId('render-lab')).toHaveAttribute('data-approval-mode', 'default')
    await expect(page.getByTestId('render-license-result')).toHaveAttribute(
      'data-remotion-license',
      'blocked',
    )
    await expect(page.getByTestId('render-recipe-result')).toHaveAttribute(
      'data-code',
      'RENDER_LICENSE_BLOCKED',
    )
    await expect(page.getByTestId('render-recipe-result')).toHaveAttribute('data-executed', 'false')
    await page.screenshot({ path: shotPath('render-license-revoked.png'), fullPage: true })
    expect(sideEffectRequests(requests, start)).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await page.context().close()
  }
})

test('渲染实验室：沙箱策略为只读展示，键盘定位不触发请求或执行', async ({ browser }) => {
  const { page, blocked, requests } = await openRoute(browser)
  try {
    const start = requests.length
    const nav = page.getByRole('navigation', { name: '实验室工具' })
    await nav.getByRole('link', { name: '沙箱策略' }).press('Enter')
    await expect(page.locator('#sandbox')).toBeFocused()
    await expect(page.getByTestId('render-sandbox-panel')).toHaveAttribute('data-network', 'none')
    await expect(page.getByTestId('render-sandbox-panel')).toHaveAttribute('data-credentials', 'cleared')
    expect(
      await page.locator('#sandbox button, #sandbox input, #sandbox select, #sandbox textarea').count(),
    ).toBe(0)
    expect(sideEffectRequests(requests, start)).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await page.context().close()
  }
})

test('底层模型：许可门禁先于配方校验，AST 与超时边界拒绝变形输入', () => {
  const safe = checkAstPreview(SAFE_FRAGMENT)
  expect(safe.ok).toBe(true)
  for (const tag of ['Iframe', 'Script', 'svg:script']) {
    const result = checkAstPreview(SAFE_FRAGMENT.replace('<div>', `<${tag}>`))
    expect(result.ok).toBe(false)
    expect(result.code).toBe('RENDER_AST_REJECTED')
  }

  const remotion = recipeScenarioById('remotion-blocked')
  expect(remotion).toBeDefined()
  if (!remotion) return
  const tampered = { ...remotion, fragment: SAFE_FRAGMENT.replace('<div>', '<Iframe>') }
  const blocked = evaluateRecipeSpec(tampered, defaultLabApprovals())
  expect(blocked.code).toBe('RENDER_LICENSE_BLOCKED')
  expect(blocked.executed).toBe(false)
  expect(blocked.output).toBeUndefined()
  const injected = evaluateRecipeSpec(tampered, injectedRemotionApprovals())
  expect(injected.code).toBe('RENDER_ENGINE_UNAVAILABLE')
  expect(injected.executed).toBe(false)

  const card = recipeScenarioById('card-allowed')
  expect(card).toBeDefined()
  if (!card) return
  const invalidTimeout = evaluateRecipeSpec({ ...card, timeoutMs: 120_001 }, defaultLabApprovals())
  expect(invalidTimeout.code).toBe('RENDER_RECIPE_INVALID')
  expect(invalidTimeout.detail).toBe('RANGE:timeoutMs')
  expect(invalidTimeout.executed).toBe(false)
})

test('渲染正式入口：390/820/1440 明暗主题保持状态、焦点与可见布局', async ({ browser }) => {
  const { page, blocked, requests } = await openRoute(browser)
  try {
    await expect(page.getByTestId('render-lab')).toHaveAttribute('data-hydrated', 'true')
    const scenario = page.getByTestId('render-recipe-scenario-font-forbidden')
    await scenario.focus()
    await scenario.press('Enter')
    await expect(page.getByTestId('render-recipe-result')).toHaveAttribute(
      'data-code',
      'RENDER_FONT_FORBIDDEN',
    )
    const start = requests.length
    for (const [width, height] of VIEWPORTS) {
      await page.setViewportSize({ width, height })
      for (const colorScheme of THEMES) {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
        await settlePage(page)
        await expect(scenario).toBeFocused()
        await expect(scenario).toHaveAttribute('aria-pressed', 'true')
        await expect(page.getByTestId('render-recipe-result')).toHaveAttribute(
          'data-code',
          'RENDER_FONT_FORBIDDEN',
        )
        await expect(page.getByTestId('render-recipe-result')).toHaveAttribute('data-executed', 'false')
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        await page.screenshot({
          path: shotPath(`render-${width}-${colorScheme}.png`),
          fullPage: true,
          animations: 'disabled',
        })
      }
    }
    expect(sideEffectRequests(requests, start)).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await page.context().close()
  }
})
