import { verifyFrames } from './support/cy-layout-frame.mts'
import { verifyLayoutChoice } from './support/cy-007-layout-choice.mts'
import { readFile, rm } from 'node:fs/promises'
import { loginQa } from './support/qa-cy-editor-flow.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, expect, type Browser, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  chromiumPathForTests,
  startEditRevisionWebServices,
  type EditRevisionWebServices,
} from './support/cy-007-edit-revision-web-services.mts'

async function loginAndOpen(page: Page, services: EditRevisionWebServices): Promise<void> {
  await loginQa(page, services)
  const query = new URLSearchParams({ workspaceId: services.workspaceId, editId: services.editId })
  await page.goto(`${services.webBase}/workbench/cy/projects/${services.projectId}/revisions?${query}`, {
    waitUntil: 'domcontentloaded',
  })
  await expect(page.getByTestId('rev-workspace')).toBeVisible({ timeout: 30000 })
  await expect(page.getByTestId('rev-loading')).toHaveCount(0, { timeout: 30000 })
  await expect(page.getByTestId('rev-frame-job-item')).toHaveCount(1)
  await expect(page.getByTestId('rev-active-target')).toContainText('R1')
}

async function captureWhilePlaying(page: Page) {
  const seconds = await page.getByTestId('rev-player-video').evaluate(async (node) => {
    const video = node as HTMLVideoElement
    const ready = new Promise<void>((resolve) =>
      video.addEventListener('seeked', () => resolve(), { once: true }),
    )
    video.currentTime = 1.235
    await ready
    await video.play()
    const at = video.currentTime.toFixed(3)
    document.querySelector<HTMLButtonElement>('[data-testid="rev-capture-button"]')!.click()
    video.currentTime = 1.5
    video.pause()
    return at
  })
  const chip = page.getByTestId('rev-draft-chip')
  await expect(chip).toBeVisible({ timeout: 20000 })
  assert.ok((await chip.innerText()).includes('seconds=' + seconds), await chip.innerText())
  await expect(chip).toContainText(Number(seconds).toFixed(2) + ' 秒 · ')
  const note = page.getByTestId('rev-annotation-input')
  await note.fill('请调整这一帧的标题位置 ' + (await note.inputValue()))
  await page.getByTestId('rev-save-annotation-button').click()
  await expect(page.getByTestId('rev-saved-attachment')).toContainText('seconds=' + seconds)
  await expect(page.getByTestId('rev-saved-attachment')).toContainText(Number(seconds).toFixed(2) + ' 秒 · ')
  await page.getByTestId('rev-saved-annotation').screenshot({ path: '../../.cache/cyrevise34/frame.png' })
  await page.getByRole('checkbox').first().check()
}

test('CY-007 改片页播放中附图与丢回执重试', { timeout: 180000 }, async (t) => {
  const services = await startEditRevisionWebServices(true)
  let browser: Browser | undefined
  try {
    browser = await chromium.launch({
      executablePath: chromiumPathForTests(),
      args: ['--autoplay-policy=no-user-gesture-required'],
    })
    const page = await browser.newPage({ viewport: { width: 1440, height: 1040 } })
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked, [services.platformOrigin, services.apiBase])
    await setCapability(page, false)
    await loginAndOpen(page, services)
    const model = await verifyPatchSelection(page)
    await t.test('JPEG 编码期间跳转，保留点击时的播放器时间和标签', async () => {
      await captureWhilePlaying(page)
      await verifyFrameChoice(page)
    })
    await t.test('首个预览已保存但响应丢失，再按生成只取回一份', async () => {
      const keys: string[] = []
      await page.route('**/patches/generate', async (route) => {
        const payload: unknown = route.request().postDataJSON()
        assert.ok(
          payload &&
            typeof payload === 'object' &&
            'idempotencyKey' in payload &&
            typeof payload.idempotencyKey === 'string',
        )
        assert.ok('includeCurrentFrames' in payload && payload.includeCurrentFrames === true)
        keys.push(payload.idempotencyKey)
        const response = await route.fetch()
        if (keys.length === 1 && response.status() === 201) await route.abort()
        else await route.fulfill({ response })
      })
      const input = page.getByTestId('rev-patch-prompt-input')
      await input.fill('  标题改为“甲”  ')
      const generate = page.getByTestId('rev-generate-patch-button')
      await generate.click()
      await expect(page.getByTestId('rev-error')).toBeVisible({ timeout: 20000 })
      await expect(input).toHaveValue('  标题改为“甲”  ')
      await generate.click()
      await expect(page.getByTestId('rev-patch-card').first()).toBeVisible({ timeout: 20000 })
      assert.equal(keys.length, 2)
      assert.equal(keys[1], keys[0])
      await expect(page.getByTestId('rev-patch-card')).toHaveCount(1)
      await page.reload()
      await expect(model).toHaveValue('recipe-patch-selected')
      await expect(page.getByTestId('rev-patch-card')).toHaveCount(1)
      await expect(page.getByTestId('rev-active-target')).toContainText('R1')
      await page.getByTestId('rev-patch-card').scrollIntoViewIfNeeded()
      await page.screenshot({ path: '../../.cache/cyrevise34/recovered.png' })
    })
    await t.test('新版长说明在上限内完整提交', () => verifyLongPrompt(page))
    await t.test('旧 API 未声明长说明时保留原有上限', () => verifyLegacyPrompt(page))
    assert.deepEqual(blocked, [])
  } finally {
    await browser?.close()
    await closeRevisionServices(services)
  }
})

async function verifyPatchSelection(page: Page) {
  const model = page.getByTestId('rev-model-select')
  await expect(model).toHaveValue('recipe-patch-selected')
  await model.locator('..').screenshot({ path: '../../.cache/cyrevise34/selected-model.png' })
  await model.selectOption('recipe-patch-default')
  await expect(model).toHaveValue('recipe-patch-default')
  return model
}

async function verifyLongPrompt(page: Page) {
  await page.unroute('**/patches/generate')
  const input = page.getByTestId('rev-patch-prompt-input')
  const generate = page.getByTestId('rev-generate-patch-button')
  const long = '甲'.repeat(13_999) + '尾'
  await input.fill(long + '乙')
  await expect(generate).toBeDisabled()
  await input.fill(long)
  await expect(generate).toBeEnabled()
  await input.locator('..').screenshot({ path: '../../.cache/cyrevise34/long-prompt.png' })
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/patches/generate')),
    generate.click(),
  ])
  assert.equal(response.status(), 201)
  const sent: unknown = response.request().postDataJSON()
  assert.ok(sent && typeof sent === 'object' && 'prompt' in sent)
  assert.equal(sent.prompt, long)
  await expect(page.getByTestId('rev-patch-card')).toHaveCount(2)
}

async function verifyLegacyPrompt(page: Page) {
  await page.route(
    '**/edits/*/revisions',
    async (route) => {
      const response = await route.fetch()
      const json: unknown = await response.json()
      assert.ok(json && typeof json === 'object' && 'workspace' in json)
      const workspace = json.workspace
      assert.ok(workspace && typeof workspace === 'object' && 'patchInputVersion' in workspace)
      Reflect.deleteProperty(workspace, 'patchInputVersion')
      await route.fulfill({ response, json })
    },
    { times: 1 },
  )
  await page.reload()
  const input = page.getByTestId('rev-patch-prompt-input')
  await expect(input.locator('..')).toContainText('/4000')
  await input.fill('甲'.repeat(4001))
  await expect(page.getByTestId('rev-generate-patch-button')).toBeDisabled()
}

async function verifyFrameChoice(page: Page) {
  await expect(page.getByText('此模型仅接收批注文字和定位信息')).toBeVisible()
  await page.getByTestId('rev-model-select').selectOption('recipe-patch-selected')
  const send = page.getByRole('checkbox', { name: '向模型发送 1 张当前画面' })
  await expect(send).not.toBeChecked()
  await send.check()
  const model = page.getByTestId('rev-model-select')
  await model.selectOption('recipe-patch-default')
  await expect(send).toHaveCount(0)
  await model.selectOption('recipe-patch-selected')
  await expect(send).not.toBeChecked()
  await send.check()
  await send.locator('../..').screenshot({ path: '../../.cache/cyrevise34/frame-consent.png' })
}

test('CY-007 视觉改片先发勾选的批注图，再自动附当前版本', { timeout: 180000 }, async () => {
  const services = await startEditRevisionWebServices(true)
  let browser: Browser | undefined
  try {
    browser = await chromium.launch({ executablePath: chromiumPathForTests() })
    const page = await browser.newPage({ viewport: { width: 1440, height: 1040 } })
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked, [services.platformOrigin, services.apiBase])
    await setCapability(page, true)
    await loginAndOpen(page, services)
    await page.route('**/patches/generate', (route) =>
      route.fulfill({
        status: 403,
        json: { code: 'FORBIDDEN', message: '合成撤权' },
      }),
    )
    await verifyAutomaticVision(page)
    await verifyMixed(page, services)
    await verifyOtherStages(page)
    assert.deepEqual(blocked, [])
  } finally {
    await browser?.close()
    await closeRevisionServices(services)
  }
})

async function checkVisionRequest(page: Page, ids: string[], vision: boolean) {
  const [sent] = await Promise.all([
    page.waitForRequest('**/patches/generate'),
    page.getByTestId('rev-generate-patch-button').click(),
  ])
  const body = sent.postDataJSON() as Record<string, unknown>
  assert.equal(body.inputVersion, 2)
  assert.equal(body.expectedRevision, 1)
  assert.deepEqual(body.annotationIds, ids)
  assert.equal('includeCurrentFrames' in body, false)
  if (vision) assert.equal(body.visionMode, 'original')
  else assert.equal('visionMode' in body, false)
  await expect(page.getByTestId('rev-error')).toBeVisible()
  await expect(page.getByTestId('rev-generate-patch-button')).toBeEnabled()
}

async function verifyAutomaticVision(page: Page) {
  const vision = page.getByRole('checkbox', { name: '启用视觉改片' })
  await expect(vision).toBeVisible()
  await expect(vision).not.toBeChecked()
  await page.getByTestId('rev-patch-prompt-input').fill('请调整当前标题')
  await checkVisionRequest(page, [], false)
  await vision.check()
  const summary = page.getByTestId('rev-vision-scope')
  await expect(summary).toContainText('12%、50%、88%')
  await summary.screenshot({ path: '../../.cache/cy007-vision/auto.png' })
  const model = page.getByTestId('rev-model-select')
  await model.selectOption('recipe-patch-default')
  await expect(vision).toHaveCount(0)
  await model.selectOption('recipe-patch-selected')
  await expect(vision).not.toBeChecked()
  await vision.check()
  await checkVisionRequest(page, [], true)
  await expect(vision).not.toBeChecked()
  await expect(page.getByTestId('rev-patch-card')).toHaveCount(0)
}

async function setCapability(page: Page, enabled: boolean, stage?: string) {
  await page.route('**/edits/*/{revisions,annotations}', async (route) => {
    const response = await route.fetch()
    const json = (await response.json()) as {
      workspace: { patchVisionVersion?: number; edit: { stage: string } }
    }
    if (json.workspace) {
      if (stage) json.workspace.edit.stage = stage
      if (enabled) json.workspace.patchVisionVersion = 1
      else delete json.workspace.patchVisionVersion
    }
    await route.fulfill({ response, json })
  })
}

async function verifyMixed(page: Page, services: EditRevisionWebServices) {
  await page.getByTestId('rev-attach-frame-job').click()
  const picker = page.getByLabel('添加静图')
  await expect(picker).toBeVisible()
  await picker.setInputFiles({
    name: '示例.png',
    mimeType: 'image/png',
    buffer: await readFile(services.replacementPngPath),
  })
  await expect(page.getByTestId('rev-draft-chip')).toHaveCount(2)
  const input = page.getByTestId('rev-annotation-input')
  await input.fill('参考旧图和排版 ' + (await input.inputValue()))
  const [save] = await Promise.all([
    page.waitForRequest('**/annotations'),
    page.getByTestId('rev-save-annotation-button').click(),
  ])
  const { attachments } = save.postDataJSON() as { attachments: Record<string, unknown>[] }
  assert.equal(attachments[1]?.kind, 'static')
  assert.ok(!('seconds' in attachments[1]) && !('sourceVersionId' in attachments[1]))
  const rows = page.getByTestId('rev-saved-annotation')
  await expect(rows).toHaveCount(1)
  const oldId = await rows.getAttribute('data-annotation-id')
  await page.getByTestId('rev-player-video').evaluate(async (node) => {
    const video = node as HTMLVideoElement
    const ready = new Promise<void>((resolve) =>
      video.addEventListener('seeked', () => resolve(), { once: true }),
    )
    video.currentTime = 1.235
    await ready
  })
  await page.getByTestId('rev-capture-button').click()
  await expect(page.getByTestId('rev-draft-chip')).toHaveCount(1)
  await input.fill('本版标题 ' + (await input.inputValue()))
  await page.getByTestId('rev-save-annotation-button').click()
  await expect(rows).toHaveCount(2)
  const currentId = await rows.filter({ hasText: '本版标题' }).getAttribute('data-annotation-id')
  assert.ok(oldId && currentId)
  const vision = page.getByRole('checkbox', { name: '启用视觉改片' })
  await page.getByRole('checkbox', { name: /历史截图、静图/ }).check()
  await vision.check()
  await page.getByRole('checkbox', { name: /当前截图/ }).check()
  await expect(vision).not.toBeChecked()
  await checkVisionRequest(page, [oldId, currentId], false)
  await vision.check()
  const scope = page.getByTestId('rev-vision-scope')
  await expect(scope).toContainText('手选 3 张，再自动附当前成片')
  await expect(scope.getByRole('listitem')).toHaveText([/历史截图/, /静图 · 示例.png$/, /当前截图/])
  await scope.locator('..').screenshot({ path: '../../.cache/cy007-vision/mixed.png' })
  await page.getByTestId('rev-patch-panel').screenshot({ path: '../../.cache/cy007-vision/panel.png' })
  await checkVisionRequest(page, [oldId, currentId], true)
  await expect(vision).not.toBeChecked()
}

async function verifyOtherStages(page: Page) {
  for (const [stage, label] of [
    ['screenshots', '自动附当前排版图 1 张'],
    ['sample', '自动附当前样片 3 帧（12%、50%、88%）'],
  ] as const) {
    await setCapability(page, true, stage)
    await page.reload()
    const vision = page.getByRole('checkbox', { name: '启用视觉改片' })
    await expect(vision).not.toBeChecked()
    await vision.check()
    await expect(page.getByTestId('rev-vision-scope')).toContainText(label)
  }
}

async function closeRevisionServices(services: EditRevisionWebServices) {
  await services.close()
  await rm(services.replacementPngPath, { force: true })
}

test('CY-007 排版图需生成并确认，切换方案撤回发送选择', { timeout: 180000 }, async () => {
  const services = await startEditRevisionWebServices(true, true)
  let browser: Browser | undefined
  try {
    browser = await chromium.launch({ executablePath: chromiumPathForTests() })
    const page = await browser.newPage({ viewport: { width: 420, height: 900 } })
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked, [services.platformOrigin, services.apiBase])
    await loginQa(page, services)
    await page.goto(
      services.webBase +
        '/workbench/cy/projects/' +
        services.projectId +
        '/edit-approvals?workspaceId=' +
        services.workspaceId,
    )
    await page.getByTestId('edit-list-item').click()
    await expect(page.getByTestId('edit-candidates-panel')).toContainText('生成排版预览')
    await page.getByTestId('edit-open-revisions-link').click()
    await expect(page.getByTestId('rev-active-target')).toContainText('R1')
    await verifyLayoutChoice(page, services)
    assert.deepEqual(blocked, [])
  } finally {
    await browser?.close()
    await closeRevisionServices(services)
  }
})

test('CY-LAYOUT-FRAME 三套真实预览、手选持久化与恢复自动', { timeout: 180000 }, async () => {
  const services = await startEditRevisionWebServices(true, true)
  let browser: Browser | undefined
  try {
    browser = await chromium.launch({ executablePath: chromiumPathForTests() })
    const page = await browser.newPage({ viewport: { width: 420, height: 900 } })
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked, [services.platformOrigin, services.apiBase])
    await loginQa(page, services)
    await page.goto(
      services.webBase +
        '/workbench/cy/projects/' +
        services.projectId +
        '/edit-approvals?workspaceId=' +
        services.workspaceId,
    )
    await page.getByTestId('edit-list-item').click()
    await expect(page.getByTestId('edit-candidates-panel')).toContainText('生成排版预览')
    await verifyFrames(page, services)
    assert.deepEqual(blocked, [])
  } finally {
    await browser?.close()
    await closeRevisionServices(services)
  }
})
