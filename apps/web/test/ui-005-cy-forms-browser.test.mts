import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { resolve } from 'node:path'
import { generateReplacementPng } from './support/editor-web-media.mts'
import { chromium, expect, type Page, type Locator } from '@playwright/test'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  startScriptPairingWebServices,
  syntheticVideo,
} from './support/cy-004-script-pairing-web-services.mts'
import {
  startReferenceWebServices,
  type ReferenceWebServices,
} from './support/cy-005-reference-web-services.mts'
import { startVisionFixture } from './support/qa-cyref-model.mts'
import { openReference } from './support/cy-005-reference-page.mts'
import {
  animationsUrl,
  animationTemplateSnapshot,
  createExternalTemplate,
} from './support/animation-web-services.mts'
import { uploadCyAsset } from './support/editor-web-infra.mts'
import { chromiumPathForTests } from '../../api/test/support/hypit-fixtures.mts'

const dir = resolve(root, '.cache/cy-forms', process.env.CY_FORMS_EVIDENCE ?? 'shots')
type Services = Awaited<ReturnType<typeof startScriptPairingWebServices>>
async function browserFlow(
  t: TestContext,
  services: Services | ReferenceWebServices,
  flow: (page: Page) => Promise<void>,
) {
  t.after(() => services.close())
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 } })
    page.setDefaultTimeout(9000)
    const blocked: string[] = []
    await blockExternal(page, new URL(services.webBase).origin, blocked, [
      new URL(services.platform.url).origin,
    ])
    await flow(page)
    assert.deepEqual(blocked, [])
  } finally {
    await browser.close()
  }
}
async function shot(page: Page, target: Locator, label: string) {
  await target.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.screenshot({ path: resolve(dir, label + '.png') })
}
async function audit(page: Page, workspace: string) {
  return page.getByTestId(workspace).evaluate((el) => {
    const over = [
      ...el.querySelectorAll(
        'a,button,select,textarea,input:not([type=hidden]),summary,pre,article,label,section,aside,span',
      ),
    ]
      .filter((e) => {
        const b = e.getBoundingClientRect()
        return b.width > 0 && (b.right > innerWidth + 1 || b.left < -1)
      })
      .map((e) => e.getAttribute('data-testid') || e.tagName)
      .slice(0, 6)
    return { overflow: document.documentElement.scrollWidth - innerWidth, over }
  })
}
async function matrix(page: Page, workspace: string, exercise: (tag: string) => Promise<void>) {
  const errors: string[] = []
  const modes = [
    { colorScheme: 'light', reducedMotion: 'no-preference' },
    { colorScheme: 'dark', reducedMotion: 'reduce' },
  ] as const
  for (const mode of modes) {
    await page.emulateMedia(mode)
    const { colorScheme } = mode
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    await expect
      .poll(() => page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches))
      .toBe(mode.reducedMotion === 'reduce')
    for (const width of [390, 768, 1440]) {
      const tag = colorScheme + '-' + width
      await page.setViewportSize({ width, height: 900 })
      await exercise(tag)
      const result = await audit(page, workspace)
      console.log(workspace, tag, result)
      if (result.overflow > 0 || result.over.length)
        errors.push(workspace + ' ' + tag + ' ' + JSON.stringify(result))
    }
  }
  return errors
}
async function toggle(box: Locator) {
  const before = await box.isChecked()
  await box.press('Space')
  await expect(box).toBeChecked({ checked: !before })
  await expect(box).toBeFocused()
  await box.press('Space')
  await expect(box).toBeChecked({ checked: before })
}
const stem = 'ClipsForAnUninterruptedAutumnEveningWalkInTheBotanicalGarden2026'
async function upload(page: Page, services: Services) {
  const field = (id: string) => page.getByTestId(id)
  await page.goto(services.webBase + '/login')
  await field('login-email').fill(services.email)
  await field('login-password').fill(services.password)
  await field('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  await page.goto(
    services.webBase +
      '/workbench/cy/projects/' +
      services.projectId +
      '/script-pairing?workspaceId=' +
      services.workspaceId,
  )
  await expect(field('pairing-video-empty')).toBeVisible()
  await field('pairing-video-input').setInputFiles(
    [stem, '秋日'].map((n, i) => ({
      name: n + '.mp4',
      mimeType: 'video/mp4',
      buffer: syntheticVideo(i + 1),
    })),
  )
  await expect(field('pairing-video-item')).toHaveCount(2, { timeout: 18000 })
  await field('pairing-script-input').setInputFiles(
    ['txt', 'md'].map((ext) => ({
      name: stem + '.' + ext,
      mimeType: ext === 'txt' ? 'text/plain' : 'text/markdown',
      buffer: Buffer.from((ext + ' 原稿\n').repeat(35)),
    })),
  )
  await expect(field('pairing-ambiguous-note')).toHaveCount(1)
}
test('CY-004 多行配稿、同名选择与手稿', async (t) => {
  const services = await startScriptPairingWebServices()
  await browserFlow(t, services, async (page) => {
    await upload(page, services)
    const field = (id: string) => page.getByTestId(id)
    const choice = field('pairing-video-item')
      .filter({ has: field('pairing-candidates') })
      .getByTestId('pairing-choice-select')
    const manuscript = '同一段口播，保留换行。\n'.repeat(22).trim()
    await field('pairing-manuscript-input').fill(manuscript)
    const errors = await matrix(page, 'script-pairing-workspace', async (tag) => {
      await toggle(field('model-param-punctuation'))
      await choice.focus()
      await expect(choice).toBeFocused()
      await expect(field('pairing-model-select')).toHaveAccessibleName('语音转写模型')
      await expect(field('pairing-status').first()).toContainText('按同名自动配对')
      await shot(page, choice, 'pair-' + tag)
      assert.doesNotMatch(
        await field('script-pairing-workspace').innerText(),
        /choice=|speech\.transcribe|SH-004|MP-006/u,
      )
      const rename = field('pairing-rename-input').first()
      await rename.focus()
      await shot(page, rename, 'rename-' + tag)
      await expect(field('pairing-manuscript-input')).toHaveValue(manuscript)
    })
    await page.setViewportSize({ width: 390, height: 900 })
    await choice.focus()
    await choice.selectOption({ label: 'MD · ' + stem + '.md' })
    await expect(field('pairing-paired-script')).toHaveAttribute('data-format', 'md')
    await expect(choice).toBeFocused()
    await expect(choice).toHaveAccessibleName('文案选择 · ' + stem + '.mp4')
    await expect(field('pairing-status').filter({ hasText: '已选择' })).toContainText('手动指定文案')
    await shot(page, choice, 'selected')
    const manual = field('pairing-draft-panel')
    await manual.getByTestId('pairing-save-manuscript').press('Enter')
    await expect(field('pairing-manuscript-preview')).toContainText('保留换行')
    await page.reload()
    await expect(manual.getByTestId('pairing-manuscript-input')).toHaveValue(manuscript)
    await expect(field('pairing-paired-script')).toHaveAttribute('data-format', 'md')
    assert.deepEqual(errors, [])
  })
})
test('CY-005 研究许可与证据折叠', async (t) => {
  const fixture = await startVisionFixture()
  t.after(() => fixture.close())
  const services = await startReferenceWebServices(fixture.url)
  await browserFlow(t, services, async (page) => {
    await openReference(page, services)
    const panel = page.getByTestId('reference-vision')
    await panel.getByLabel('原片视频').selectOption({ label: '合成参考片 A · reference-a.mp4' })
    await panel.getByLabel('参考视频').selectOption({ label: '合成参考片 B · reference-b.mp4' })
    await panel.getByLabel('分析起点').fill('0')
    await panel.getByLabel('分析终点').fill('3')
    await panel.getByLabel('口播文案').fill('风起时，公园里的树叶轻轻摇动。\n'.repeat(18))
    await panel.getByLabel('图文模型').selectOption('qa-cy-vision')
    const check = panel.getByRole('checkbox')
    await check.press('Space')
    await panel.getByRole('button', { name: '开始图文分析' }).press('Enter')
    await expect(panel.getByText('左侧人物，右侧留白')).toBeVisible({ timeout: 30000 })
    const errors = await matrix(page, 'reference-workspace', async (tag) => {
      await toggle(check)
      const summary = panel.locator('summary')
      await summary.press('Enter')
      await expect(panel.locator('details')).toHaveJSProperty('open', true)
      await shot(page, summary, 'vision-' + tag)
      await summary.press('Space')
      await expect(panel.locator('details')).toHaveJSProperty('open', false)
      await expect(summary).toBeFocused()
    })
    assert.equal(fixture.calls.length, 3)
    assert.deepEqual(errors, [])
  })
})
async function seedInput(page: Page, services: ReferenceWebServices) {
  const name = '键盘换帧样片'
  const template = await createExternalTemplate(services, { name, snapshot: animationTemplateSnapshot(name) })
  const { apiBase, cookie, workspaceId, projectId } = services
  const { assetId, versionId } = await uploadCyAsset(apiBase, cookie, workspaceId, projectId, {
    bytes: await generateReplacementPng(),
    fileName: 'subject.png',
    name: '合成主体',
    contentType: 'image/png',
    category: 'image',
    purpose: 'reference',
  })
  const response = await page.request.post(animationsUrl(services, projectId, '/snapshots'), {
    headers: { cookie },
    maxRedirects: 0,
    data: {
      template,
      asset: { assetId, versionId },
      output: { width: 160, height: 90, fps: 2, frames: 20 },
    },
  })
  assert.equal(response.status(), 201)
  const result: unknown = await response.json()
  expect(result).toMatchObject({ snapshot: { snapshotId: expect.stringMatching(/.+/u) } })
}

async function verifySource(page: Page, tag: string) {
  await expect(page.getByTestId('reference-profile-select')).toHaveAccessibleName('风格提案模型')
  const source = page.getByTestId('reference-proposal-source')
  const version = await source.getAttribute('data-version-id')
  const analysis = await source.getAttribute('data-analysis-id')
  assert.ok(version && analysis)
  const visible = await page.getByTestId('reference-workspace').innerText()
  assert.ok(!visible.includes(version) && !visible.includes(analysis))
  assert.doesNotMatch(visible, /succeeded|style\.propose/u)
  const summary = source.locator('summary')
  await expect(summary).toHaveAccessibleName('核验提案来源')
  await summary.press('Enter')
  const expanded = await source.innerText()
  assert.ok(expanded.includes(version) && expanded.includes(analysis))
  await shot(page, summary, 'source-' + tag)
  assert.deepEqual(await audit(page, 'reference-workspace'), { overflow: 0, over: [] })
  await summary.press('Space')
  await expect(summary).toBeFocused()
  assert.ok(!(await source.innerText()).includes(version))
  const trace = page.getByTestId('reference-trace')
  await expect(trace).toHaveAttribute('data-status', 'succeeded')
  const id = await trace.getAttribute('data-invocation-id')
  assert.ok(id)
  await trace.locator('summary').press('Enter')
  assert.ok((await trace.innerText()).includes(id))
  await expect(trace).toContainText('调用参数{}')
  await trace.locator('summary').press('Space')
}

test('CY-005/006 提案长表单、侧栏与审批复选', async (t) => {
  if (!process.env.HYPIT_CHROMIUM_PATH) {
    const previous = process.env.HYPIT_CHROMIUM_PATH
    process.env.HYPIT_CHROMIUM_PATH = chromiumPathForTests()
    t.after(() => {
      if (previous === undefined) delete process.env.HYPIT_CHROMIUM_PATH
      else process.env.HYPIT_CHROMIUM_PATH = previous
    })
  }
  const services = await startReferenceWebServices()
  await browserFlow(t, services, async (page) => {
    await openReference(page, services)
    const byId = (id: string) => page.getByTestId(id)
    const asset = services.videoA
    await byId('reference-asset-select').selectOption(asset.assetId + ':' + asset.versionId)
    await byId('reference-start-seconds').fill('0.5')
    await byId('reference-end-seconds').fill('2')
    await byId('reference-analyze').click()
    await expect(byId('reference-frame')).toHaveCount(4, { timeout: 20000 })
    await byId('reference-generate-proposal').click()
    const title = 'AutumnEveningInTheGardenLongUnbrokenSequenceOfDifferentFrames'
    await byId('reference-edit-title').fill(title)
    await byId('reference-edit-summary').fill('树叶轻轻摇动。\n'.repeat(16).trim())
    await byId('reference-edit-save').press('Enter')
    await expect(byId('reference-proposal-item')).toContainText(title)
    const errors = await matrix(page, 'reference-workspace', async (tag) => {
      await shot(page, byId('reference-activate'), 'activate-' + tag)
      await verifySource(page, tag)
      const edit = byId('reference-edit-summary')
      await edit.focus()
      await shot(page, edit, 'form-' + tag)
      const item = byId('reference-proposal-item')
      await item.focus()
      await shot(page, item, 'proposal-' + tag)
    })
    await seedInput(page, services)
    await page.setViewportSize({ width: 390, height: 900 })
    await expect(byId('reference-activate')).toBeEnabled()
    await byId('reference-activate').press('Enter')
    errors.push(
      ...(await matrix(page, 'reference-workspace', async (tag) =>
        shot(page, byId('reference-to-sample'), 'handoff-' + tag),
      )),
    )
    await page.setViewportSize({ width: 390, height: 900 })
    await byId('reference-to-sample').press('Enter')
    errors.push(...(await checkApproval(page)))
    assert.deepEqual(errors, [])
  })
})

async function checkApproval(page: Page) {
  const byId = (id: string) => page.getByTestId(id)
  const errors: string[] = []
  await expect(byId('edit-create-button')).toBeEnabled()
  await byId('edit-create-button').press('Enter')
  await expect(byId('edit-candidate')).toHaveCount(3)
  await expect(byId('edit-current-version')).toContainText('截图确认')
  const reason = '核对每段转场和字幕。\n'.repeat(14)
  await byId('edit-reason-input').fill(reason)
  errors.push(
    ...(await matrix(page, 'edit-approvals-workspace', async (tag) => {
      await shot(page, byId('edit-create-button'), 'create-' + tag)
      const frames = byId('edit-frame-toggle')
      await expect(frames).toHaveCount(4)
      await expect(frames.first()).toHaveAccessibleName('选择此关键帧 · 帧 1')
      await expect(frames.last()).toBeDisabled()
      await frames.first().press('Space')
      await expect(byId('edit-confirm-screenshots')).toBeDisabled()
      await expect(frames.last()).toBeEnabled()
      await frames.first().press('Space')
      await expect(byId('edit-confirm-screenshots')).toBeEnabled()
      await shot(page, frames.first(), 'frames-' + tag)
      await expect(byId('edit-pause-frame-toggle').first()).toHaveAccessibleName('检查点关键帧 · 帧 1')
      await toggle(byId('edit-pause-frame-toggle').first())
      await expect(byId('edit-pause-frame-toggle').last()).toBeDisabled()
      await shot(page, byId('edit-pause-button'), 'pause-' + tag)
      await expect(byId('edit-reason-input')).toHaveValue(reason)
      await byId('edit-reason-input').press('Tab')
      await expect(byId('edit-reject-button')).toBeFocused()
      const item = byId('edit-list-item')
      await item.focus()
      await shot(page, item, 'flows-' + tag)
    })),
  )
  await page.setViewportSize({ width: 390, height: 900 })
  await confirmReplacement(page)
  errors.push(
    ...(await matrix(page, 'edit-approvals-workspace', async (tag) => {
      await expect(byId('edit-sample-video')).toBeVisible()
      await expect(byId('edit-current-version')).toContainText('样片确认')
      assert.doesNotMatch(
        await byId('edit-trace-panel').innerText(),
        /screenshots|sample|recorded|approved|阶段 flow/u,
      )
      await expect(byId('edit-approval-event').filter({ hasText: '已通过' })).toHaveCount(1)
      await shot(page, byId('edit-approve-sample-button'), 'sample-' + tag)
    })),
  )
  return errors
}

async function confirmReplacement(page: Page) {
  const byId = (id: string) => page.getByTestId(id)
  const frames = byId('edit-frame-toggle')
  await frames.nth(2).press('Space')
  await page.keyboard.press('Tab')
  await expect(frames.last()).toBeFocused()
  await page.keyboard.press('Space')
  await expect(frames.last()).toBeChecked()
  await expect(byId('edit-pause-frame-toggle').last()).not.toBeChecked()
  await byId('edit-confirm-screenshots').press('Enter')
  await expect(byId('edit-detail')).toHaveAttribute('data-stage', 'sample', { timeout: 45000 })
  await expect(byId('edit-locked-summary')).toContainText('#1、#2、#4')
  await page.reload()
  await expect(byId('edit-locked-summary')).toContainText('#1、#2、#4')
}
