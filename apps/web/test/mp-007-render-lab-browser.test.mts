import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Page } from '@playwright/test'
import { RenderLabHarness, attr, text, waitAttr } from './support/mp-007-render-lab-harness.mts'

async function verifyLicenseGate(page: Page, shot: string): Promise<void> {
  assert.equal(await attr(page, 'render-version', 'recipe-format'), 'optisensus.render-recipe@1')
  assert.equal(await attr(page, 'render-version', 'recipe-version'), '1')
  assert.equal(await attr(page, 'render-version', 'sandbox-profile'), 'optisensus-render-sandbox@1')
  assert.equal(await attr(page, 'render-license-result', 'remotion-license'), 'blocked')
  assert.equal(await attr(page, 'render-license-result', 'remotion-runtime'), 'false')
  assert.equal(await attr(page, 'render-license-result', 'remotion-executed'), 'false')
  assert.equal(await attr(page, 'render-license-result', 'remotion-blocked-code'), 'RENDER_LICENSE_BLOCKED')
  assert.equal(await attr(page, 'render-license-result', 'remotion-injected'), 'false')
  assert.equal(await attr(page, 'render-engine-remotion', 'license'), 'blocked')
  assert.equal(await attr(page, 'render-engine-remotion', 'runtime'), 'false')
  assert.equal(await attr(page, 'render-engine-remotion', 'executed'), 'false')
  assert.equal(await attr(page, 'render-engine-ffmpeg', 'license'), 'approved')
  assert.equal(await attr(page, 'render-engine-chromium-static', 'license'), 'approved')
  assert.match(await text(page, 'render-license-result'), /RENDER_LICENSE_BLOCKED/u)
  assert.match(await text(page, 'render-engine-remotion'), /ENG-RIGHTS#04/u)
  assert.match(await text(page, 'render-engine-remotion'), /书面放行/u)
  await page.getByTestId('render-license-section').screenshot({ path: shot })
}

async function verifyInjectedApproval(page: Page, shot: string): Promise<void> {
  await page.getByTestId('render-remotion-inject').click()
  await waitAttr(page, 'render-license-result', 'remotion-license', 'approved')
  assert.equal(await attr(page, 'render-license-result', 'remotion-runtime'), 'false')
  assert.equal(await attr(page, 'render-license-result', 'remotion-executed'), 'false')
  assert.equal(
    await attr(page, 'render-license-result', 'remotion-blocked-code'),
    'RENDER_ENGINE_UNAVAILABLE',
  )
  assert.equal(await attr(page, 'render-license-result', 'remotion-injected'), 'true')
  assert.equal(await attr(page, 'render-engine-remotion', 'license'), 'approved')
  assert.equal(await attr(page, 'render-engine-remotion', 'runtime'), 'false')
  assert.equal(await attr(page, 'render-engine-remotion', 'executed'), 'false')
  assert.match(await text(page, 'render-engine-remotion'), /PREVIEW#remotion-approval/u)
  assert.match(await text(page, 'render-license-result'), /RENDER_ENGINE_UNAVAILABLE/u)
  await page.getByTestId('render-license-section').screenshot({ path: shot })
}

async function verifyAllowedScenarios(page: Page, shot: string): Promise<void> {
  await page.getByTestId('render-recipe-scenario-card-allowed').click()
  await waitAttr(page, 'render-recipe-result', 'state', 'allowed')
  assert.equal(await attr(page, 'render-recipe-result', 'code'), 'OK')
  assert.equal(await attr(page, 'render-recipe-result', 'engine'), 'chromium-static')
  assert.equal(await attr(page, 'render-recipe-result', 'template'), 'card@1')
  assert.equal(await attr(page, 'render-recipe-result', 'executed'), 'false')
  const cardText = await text(page, 'render-recipe-result')
  assert.match(cardText, /320×180/u)
  assert.match(cardText, /3 帧/u)
  assert.match(cardText, /（silent）/u)
  assert.match(cardText, /已执行 false/u)
  await page.getByTestId('render-recipe-section').screenshot({ path: shot })
  await page.getByTestId('render-recipe-scenario-transcode-allowed').click()
  await waitAttr(page, 'render-recipe-result', 'engine', 'ffmpeg')
  assert.equal(await attr(page, 'render-recipe-result', 'state'), 'allowed')
  assert.equal(await attr(page, 'render-recipe-result', 'code'), 'OK')
  const transcodeText = await text(page, 'render-recipe-result')
  assert.match(transcodeText, /48000Hz 2ch（source）/u)
  assert.match(transcodeText, /8 帧/u)
}

async function verifyScenarioOnResize(page: Page) {
  const original = page.viewportSize()!
  const button = page.getByTestId('render-recipe-scenario-font-forbidden')
  await button.press('Enter')
  await waitAttr(page, 'render-recipe-result', 'code', 'RENDER_FONT_FORBIDDEN')
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    assert.equal(await button.getAttribute('aria-pressed'), 'true')
    assert.equal(await attr(page, 'render-recipe-result', 'code'), 'RENDER_FONT_FORBIDDEN')
    assert.equal(await attr(page, 'render-recipe-result', 'executed'), 'false')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
  }
  const result = page.getByRole('region', { name: '配方预检结果' })
  assert.equal(await result.getByTestId('render-recipe-result').isVisible(), true)
  assert.equal(await button.evaluate((el) => el === document.activeElement), true)
  await page.setViewportSize(original)
}

async function verifyBlockedScenarios(page: Page, shot: string): Promise<void> {
  const cases: [string, string, string][] = [
    ['version-mismatch', 'RENDER_VERSION_MISMATCH', 'VERSION:2'],
    ['template-invalid', 'RENDER_TEMPLATE_INVALID', 'TEMPLATE:unknown'],
    ['font-forbidden', 'RENDER_FONT_FORBIDDEN', 'FONT:Microsoft YaHei'],
    ['path-forbidden', 'RENDER_PATH_FORBIDDEN', 'PATH:input.path'],
    ['audio-invalid', 'RENDER_RECIPE_INVALID', 'AUDIO_MODE:card'],
    ['frame-invalid', 'RENDER_RECIPE_INVALID', 'RANGE:output.frames'],
    ['ast-rejected', 'RENDER_AST_REJECTED', 'BLOCKED_IDENTIFIER:fetch'],
  ]
  for (const [id, code, detail] of cases) {
    await page.getByTestId(`render-recipe-scenario-${id}`).click()
    await waitAttr(page, 'render-recipe-result', 'detail', detail)
    assert.equal(await attr(page, 'render-recipe-result', 'state'), 'blocked', id)
    assert.equal(await attr(page, 'render-recipe-result', 'code'), code, id)
    assert.equal(await attr(page, 'render-recipe-result', 'executed'), 'false', id)
    assert.match(await text(page, 'render-recipe-result'), /未生成输出/u)
  }
  await page.getByTestId('render-recipe-scenario-remotion-blocked').click()
  await waitAttr(page, 'render-recipe-result', 'code', 'RENDER_LICENSE_BLOCKED')
  assert.equal(await attr(page, 'render-recipe-result', 'detail'), 'remotion:ENG-RIGHTS#04:license-blocked')
  await page.getByTestId('render-recipe-section').screenshot({ path: shot })
}

async function verifyInjectedRemotionPreflight(page: Page): Promise<void> {
  await page.getByTestId('render-remotion-inject').click()
  await waitAttr(page, 'render-license-result', 'remotion-injected', 'true')
  await waitAttr(page, 'render-recipe-result', 'code', 'RENDER_ENGINE_UNAVAILABLE')
  assert.equal(await attr(page, 'render-recipe-result', 'state'), 'blocked')
  assert.equal(await attr(page, 'render-recipe-result', 'executed'), 'false')
  assert.equal(await attr(page, 'render-recipe-result', 'detail'), 'remotion:runtime-unavailable')
  await page.getByTestId('render-remotion-inject').click()
  await waitAttr(page, 'render-recipe-result', 'code', 'RENDER_LICENSE_BLOCKED')
  await waitAttr(page, 'render-license-result', 'remotion-license', 'blocked')
}

async function verifyAstGuard(page: Page, shot: string): Promise<void> {
  assert.equal(await attr(page, 'render-ast-result', 'state'), 'allowed')
  assert.equal(await attr(page, 'render-ast-result', 'code'), 'OK')
  const samples: [string, string][] = [
    ['fetch', 'BLOCKED_IDENTIFIER:fetch'],
    ['env', 'BLOCKED_IDENTIFIER:process'],
    ['window', 'BLOCKED_IDENTIFIER:window'],
    ['iframe', 'JSX_TAG:iframe'],
    ['url', 'FORBIDDEN_STRING'],
    ['eval', 'BLOCKED_IDENTIFIER:eval'],
    ['ref', 'JSX_ATTRIBUTE:ref'],
    ['missing-export', 'MISSING_EXPORT:CaptionArt'],
    ['extra-export', 'EXPORT_NAME:Extra'],
    ['loop', 'BLOCKED_NODE:ForStatement'],
  ]
  for (const [sample, detail] of samples) {
    await page.getByTestId(`render-ast-sample-${sample}`).click()
    await waitAttr(page, 'render-ast-result', 'detail', detail)
    assert.equal(await attr(page, 'render-ast-result', 'state'), 'rejected', sample)
    assert.equal(await attr(page, 'render-ast-result', 'code'), 'RENDER_AST_REJECTED', sample)
  }
  await page.getByTestId('render-ast-source').fill('export const Creative = () => null;')
  await waitAttr(page, 'render-ast-result', 'detail', 'IMPORT_PREFIX')
  await page.getByTestId('render-ast-sample-safe').click()
  await waitAttr(page, 'render-ast-result', 'state', 'allowed')
  assert.equal(await attr(page, 'render-ast-result', 'code'), 'OK')
  assert.match(await text(page, 'render-ast-result'), /@babel\/parser/u)
  await page.getByTestId('render-ast-sample-fetch').click()
  await waitAttr(page, 'render-ast-result', 'detail', 'BLOCKED_IDENTIFIER:fetch')
  await page.getByTestId('render-ast-check-button').click()
  assert.equal(await attr(page, 'render-ast-result', 'state'), 'rejected')
  await page.getByTestId('render-ast-section').screenshot({ path: shot })
}

async function verifySandboxPolicy(page: Page, shot: string): Promise<void> {
  const panel = page.getByTestId('render-sandbox-panel')
  assert.equal(await panel.getAttribute('data-network'), 'none')
  assert.equal(await panel.getAttribute('data-env-inherit'), 'false')
  assert.equal(await panel.getAttribute('data-credentials'), 'cleared')
  assert.equal(await panel.getAttribute('data-rootfs'), 'read-only')
  assert.equal(await panel.getAttribute('data-cleanup'), 'always')
  assert.equal(await panel.getAttribute('data-publish'), 'atomic-rename')
  assert.equal(await panel.getAttribute('data-cdp-guard'), 'true')
  const policyText = await text(page, 'render-sandbox-section')
  assert.match(policyText, /data:, about:/u)
  assert.match(policyText, /平台凭据 cleared/u)
  assert.match(policyText, /超时/u)
  assert.match(policyText, /原片不变/u)
  await page.getByTestId('render-sandbox-section').screenshot({ path: shot })
}

test('许可门禁、可注入批准、固定配方预检、AST 白名单与沙箱策略', { timeout: 120000 }, async () => {
  const active = await RenderLabHarness.start()
  const opened = await active.openPage()
  try {
    const { page } = opened
    await waitAttr(page, 'render-lab', 'hydrated', 'true')
    const primary = await page.getByTestId('render-recipe-result').boundingBox()
    assert.ok(
      primary && primary.y >= 0 && primary.y < page.viewportSize()!.height * 0.5,
      '首屏直接显示工作区',
    )
    await verifyLicenseGate(page, active.screenshotPath('01-license-gate.png'))
    await verifyInjectedApproval(page, active.screenshotPath('02-license-injectable.png'))
    await page.getByTestId('render-remotion-inject').click()
    await waitAttr(page, 'render-license-result', 'remotion-license', 'blocked')
    await verifyAllowedScenarios(page, active.screenshotPath('03-recipe-card-allowed.png'))
    await verifyScenarioOnResize(page)
    await verifyBlockedScenarios(page, active.screenshotPath('04-recipe-remotion-blocked.png'))
    await verifyInjectedRemotionPreflight(page)
    await verifyAstGuard(page, active.screenshotPath('05-ast-whitelist.png'))
    await verifySectionKeys(page)
    await verifySandboxPolicy(page, active.screenshotPath('06-sandbox-policy.png'))
    await page.screenshot({
      path: active.screenshotPath('00-render-lab-overview.png'),
      fullPage: true,
    })
    assert.deepEqual(opened.blocked, [])
  } finally {
    await opened.context.close().catch(() => undefined)
    await active.close()
  }
})

async function verifySectionKeys(page: Page) {
  const nav = page.getByRole('navigation', { name: '实验室工具' })
  const source = await page.getByTestId('render-ast-source').inputValue()
  for (const [name, id] of [
    ['引擎许可', 'license'],
    ['AST 检查', 'ast'],
    ['沙箱策略', 'sandbox'],
  ] as const) {
    await nav.getByRole('link', { name }).press('Enter')
    await page.locator('#' + id + ':focus').waitFor({ timeout: 3000 })
  }
  assert.equal(await page.getByTestId('render-ast-source').inputValue(), source)
  assert.equal(await attr(page, 'render-ast-result', 'state'), 'rejected')
  assert.equal(await attr(page, 'render-recipe-result', 'executed'), 'false')
}
