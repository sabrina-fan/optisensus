import { returnToOverviewAfterLogin, submitLoginForm } from './permissions-web-browser.mts'
import assert from 'node:assert/strict'
import { chromium, expect, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import type { PopostRuntime } from './ic-014-popost-runtime.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'

export type PopostBrowserFlowInput = {
  readonly page: Page
  readonly context: BrowserContext
  readonly blocked: string[]
  readonly runtime: PopostRuntime
}

async function openBlockedContext(
  browser: Browser,
  runtime: PopostRuntime,
): Promise<{ context: BrowserContext; page: Page; blocked: string[] }> {
  const context = await browser.newContext({ viewport: { width: 1520, height: 1180 } })
  const page = await context.newPage()
  const blocked: string[] = []
  await blockExternal(page, new URL(runtime.services.webBase).origin, blocked, [
    runtime.services.platformUrl,
    runtime.services.assets.url,
  ])
  return { context, page, blocked }
}

async function loginPopostUser(page: Page, runtime: PopostRuntime, email: string): Promise<void> {
  await page.goto(`${runtime.services.webBase}/login`, { waitUntil: 'networkidle' })
  await submitLoginForm(page, email, permissionPasswords.changed)
  if (email !== runtime.owner.email) await returnToOverviewAfterLogin(page)
  await expect(page).toHaveURL(/\/workbench$/u)
}

export async function runPopostLoggedInFlow(input: {
  runtime: PopostRuntime
  email: string
  run: (flow: PopostBrowserFlowInput) => Promise<void>
}): Promise<void> {
  const { runtime, email, run } = input
  let browser: Browser | undefined
  try {
    browser = await chromium.launch({ headless: true })
    const { context, page, blocked } = await openBlockedContext(browser, runtime)
    try {
      await loginPopostUser(page, runtime, email)
      await run({ page, context, blocked, runtime })
      assert.deepEqual(blocked, [])
    } finally {
      await context.close().catch(() => undefined)
    }
  } finally {
    await browser?.close().catch(() => undefined)
  }
}
