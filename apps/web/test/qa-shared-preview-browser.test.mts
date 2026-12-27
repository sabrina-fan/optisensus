import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { setImmediate } from 'node:timers/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { chromium, webkit, type Browser } from '@playwright/test'
import { startPreviewWebServices } from './support/preview-web-services.mts'
import {
  closeOtherWorkbenchesSequentially,
  runPreviewEngineFlow,
} from './support/qa-shared-preview-checks.mts'
import { withWindowsBrowser } from './support/qa-windows-browser.mts'

function cachedWebkitExecutable(): string | undefined {
  const cache = join(homedir(), 'Library/Caches/ms-playwright')
  if (!existsSync(cache)) return undefined
  const candidates = readdirSync(cache)
    .filter((name) => /^webkit-\d+$/u.test(name))
    .sort()
    .reverse()
  for (const name of candidates) {
    const executable = join(cache, name, 'pw_run.sh')
    if (existsSync(executable)) return executable
  }
  return undefined
}

async function launchWebkit(): Promise<Browser> {
  try {
    return await webkit.launch({ headless: true })
  } catch (error) {
    const executablePath = cachedWebkitExecutable()
    if (executablePath === undefined) throw error
    return webkit.launch({ headless: true, executablePath })
  }
}

test('预览测试数据库启动失败时释放全部回环监听', async () => {
  const listeners = () => process.getActiveResourcesInfo().filter((kind) => kind === 'TCPServerWrap').length
  const initial = listeners()
  const failure = new Error('synthetic_database_unavailable')
  await assert.rejects(
    startPreviewWebServices(async () => {
      throw failure
    }),
    failure,
  )
  await setImmediate()
  assert.equal(listeners(), initial)
})

const windows = process.env.QA_SHARED_WINDOWS === '1'
const engines = windows ? 'Windows Chrome 与 Edge' : 'Chromium 与 WebKit'

test(
  `依次关闭其他工作台后 ${engines} 验证预览与原片保护`,
  { timeout: windows ? 290000 : 240000 },
  async () => {
    const services = await startPreviewWebServices()
    const browsers: Browser[] = []
    try {
      const initialHolds = await closeOtherWorkbenchesSequentially(services)
      if (windows) {
        const origins = [services.webBase, services.platform.url, services.simulator.url]
        for (const engine of ['chrome', 'edge'] as const) {
          await withWindowsBrowser(engine, origins, async (browser, check) => {
            await runPreviewEngineFlow(browser, `windows-${engine}`, services, initialHolds, check)
            console.log('Windows 预览、播放和清理后原片核对通过', engine, browser.version())
          })
        }
        return
      }
      const chromiumBrowser = await chromium.launch({
        headless: true,
        args: ['--autoplay-policy=no-user-gesture-required'],
      })
      browsers.push(chromiumBrowser)
      await runPreviewEngineFlow(chromiumBrowser, 'chromium', services, initialHolds)
      const webkitBrowser = await launchWebkit()
      browsers.push(webkitBrowser)
      await runPreviewEngineFlow(webkitBrowser, 'webkit', services, initialHolds)
    } finally {
      for (const browser of browsers) await browser.close().catch(() => undefined)
      await services.close()
    }
  },
)
