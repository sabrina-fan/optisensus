import { returnToOverviewAfterLogin, submitLoginForm } from './permissions-web-browser.mts'
import assert from 'node:assert/strict'
import { chromium, expect, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import type { ScriptVideoRuntime } from './ic-017-script-video-runtime.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'

export type BrowserFlowInput = {
  readonly page: Page
  readonly context: BrowserContext
  readonly blocked: string[]
  readonly runtime: ScriptVideoRuntime
}

async function openBlockedContext(
  browser: Browser,
  runtime: ScriptVideoRuntime,
): Promise<{ context: BrowserContext; page: Page; blocked: string[] }> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1040 } })
  const page = await context.newPage()
  const blocked: string[] = []
  await blockExternal(page, new URL(runtime.services.webBase).origin, blocked, [
    runtime.services.platformUrl,
    runtime.services.assets.url,
  ])
  return { context, page, blocked }
}

async function loginScriptVideoUser(page: Page, runtime: ScriptVideoRuntime, email: string): Promise<void> {
  await page.goto(`${runtime.services.webBase}/login`, { waitUntil: 'networkidle' })
  await submitLoginForm(page, email, permissionPasswords.changed)
  if (email !== runtime.owner.email) await returnToOverviewAfterLogin(page)
  await expect(page).toHaveURL(/\/workbench$/u)
}

export async function runLoggedInFlow(input: {
  runtime: ScriptVideoRuntime
  email: string
  run: (flow: BrowserFlowInput) => Promise<void>
}): Promise<void> {
  const { runtime, email, run } = input
  let browser: Browser | undefined
  try {
    browser = await chromium.launch({ headless: true })
    const { context, page, blocked } = await openBlockedContext(browser, runtime)
    try {
      await loginScriptVideoUser(page, runtime, email)
      await run({ page, context, blocked, runtime })
      assert.deepEqual(blocked, [])
    } finally {
      await context.close().catch(() => undefined)
    }
  } finally {
    await browser?.close().catch(() => undefined)
  }
}
