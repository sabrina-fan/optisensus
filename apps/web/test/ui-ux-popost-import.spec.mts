import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { bundleFixture, bundleItem, pixel } from '../../api/test/support/bundle-fixtures.mts'
import { harnessAdminSession } from '../../api/test/support/platform-admin-http.mts'
import { login, withAssistant, type Harness } from './support/qa-ica-browser.mts'

import { runPopostLoggedInFlow } from './support/ic-014-popost-browser.mts'
import { IC014_EMAIL, IC014_VIEWER_EMAIL, setupPopostRuntime } from './support/ic-014-popost-runtime.mts'
import { uploadNewAsset } from '../../api/test/support/assets-http-flow.mts'
import { makeWav } from '../../api/test/support/popost-fixtures.mts'
import {
  openPopostPage,
  createPopostThroughUi,
  renderPopostThroughUi,
  requestPopostGrant,
} from './support/ic-014-popost-ui.mts'

const samples = [
  { title: '海上来信', heading: '晨光', kind: 'ic-popost' },
  { title: '山中小路', heading: '松林', kind: 'ic-popost' },
  { title: '图文手记', heading: '潮声', kind: 'ic-pages' },
]
function releaseSamples(files: ReturnType<typeof bundleFixture>) {
  const video = readFileSync(new URL('../public/ic-013/fixtures/cuts.mp4', import.meta.url))
  const items = samples.map(({ title, heading, kind }, index) => {
    const pages = kind === 'ic-pages'
    const media = pages
      ? [files.asset(pixel, 'first'), files.asset(pixel, 'last')]
      : [files.asset(video, 'clip', 'shared', 'video/mp4')]
    const scenes = [heading, '结束'].map((text) => ({
      heading: text,
      body: '海浪与风',
      narration: '',
      seconds: 3,
    }))
    return {
      ...bundleItem('sample-' + index, media),
      kind,
      title,
      payload: { documents: { 'canvas.json': { ratio: pages ? '4:5' : '9:16', scenes } } },
    }
  })
  return files.release([...items, { ...bundleItem('other'), kind: 'ic-remake', title: '其他工具' }])
}
async function openProject(page: Page, h: Harness, origin: string, release: string) {
  const admin = await harnessAdminSession({
    base: h.base,
    space: h.space,
    request: h.context().client.request,
  })
  const { group, project } = await h.scenario('popost-import')
  await login(page, origin, admin.cookie)
  await page.goto(origin + '/admin/bundles')
  await page.getByLabel('批次摘要', { exact: true }).fill(release)
  for (const name of ['预检', '发布', '确认发布'])
    await page.getByRole('button', { name, exact: true }).click()
  await expect(page.getByRole('status')).toContainText('已发布')
  await login(page, origin, group.account.cookie)
  await page.goto(
    origin + '/workbench/ic/projects/' + project.id + '/popost?workspaceId=' + group.workspaceId,
  )
  await expect(page.getByTestId('popost-editor-panel')).toBeVisible()
}
async function seeOriginal(page: Page, sample: (typeof samples)[number]) {
  const dialog = page.getByRole('dialog', { name: '导入工程' })
  const trigger = page.getByRole('button', { name: '导入工程', exact: true })
  await expect(trigger).toBeVisible()
  await trigger.click()
  await expect(dialog.getByText('其他工具')).toHaveCount(0)
  await dialog.getByRole('button', { name: sample.title, exact: true }).click()
  await expect(dialog).toContainText(sample.heading)
  if (sample.kind === 'ic-pages') {
    const images = dialog.getByRole('img')
    await expect(images).toHaveCount(2)
    for (const image of await images.all())
      await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
  } else {
    const film = dialog.locator('video').first()
    await film.evaluate(async (el: HTMLVideoElement) => {
      await el.play()
      el.pause()
    })
    await expect.poll(() => film.evaluate((el: HTMLVideoElement) => el.videoWidth)).toBeGreaterThan(0)
  }
  await page.screenshot({ path: test.info().outputPath(sample.title + '.png') })
  return dialog.getByRole('button', { name: '导入为新草稿' })
}
async function editAndReopen(page: Page, sample: (typeof samples)[number], writes: string[]) {
  await page.getByTestId('popost-scene-1-heading').focus()
  const before = writes.length
  const load = await seeOriginal(page, sample)
  await load.click()
  const heading = page.getByTestId('popost-scene-0-heading')
  await expect(heading).toHaveValue(sample.heading)
  await expect(page.getByTestId('popost-format-select')).toHaveValue(
    sample.kind === 'ic-pages' ? 'graphic' : 'video',
  )
  await expect(page.getByTestId('popost-name-input')).toHaveValue(sample.title)
  await expect(page.getByRole('region', { name: '分镜草稿预览' })).toContainText(sample.heading)
  await expect(page.getByTestId('popost-save-button')).toBeDisabled()
  await heading.fill(sample.title + ' 副本')
  expect(writes).toHaveLength(before)
  await page.getByTestId('popost-create-button').click()
  await expect(page.getByTestId('popost-save-button')).toBeEnabled()
  await heading.fill(sample.title + ' 二稿')
  await page.getByTestId('popost-save-button').click()
  await expect(page.getByTestId('popost-version-item')).toHaveCount(2)
  await page.reload()
  await page.getByTestId('popost-project-item').filter({ hasText: sample.title }).first().click()
  await expect(heading).toHaveValue(sample.title + ' 二稿')
  await expect(page.getByTestId('popost-version-item')).toHaveCount(2)
  expect(writes).toHaveLength(before + 2)
}
test('Popost 逐项查看视频和多页图文、导入、编辑并重开，不覆盖草稿或派发渲染', async ({ page }) => {
  const files = bundleFixture()
  try {
    const release = releaseSamples(files)
    await withAssistant(
      page,
      async (h, origin) => {
        await openProject(page, h, origin, release)
        const writes: string[] = []
        page.on('request', (req) => {
          if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method()))
            writes.push(new URL(req.url()).pathname)
        })
        const name = page.getByTestId('popost-name-input')
        const initial = await name.inputValue()
        await name.fill('保留草稿')
        await expect(await seeOriginal(page, samples[0]!)).toBeDisabled()
        await page.keyboard.press('Escape')
        await expect(page.getByRole('button', { name: '导入工程' })).toBeFocused()
        await expect(name).toHaveValue('保留草稿')
        await name.fill(initial)
        await page.route('**/bundles/bnd_*', (route) => route.fulfill({ status: 409, json: {} }), {
          times: 1,
        })
        await page.getByRole('button', { name: '导入工程' }).click()
        const dialog = page.getByRole('dialog', { name: '导入工程' })
        await dialog.getByRole('button', { name: samples[0]!.title, exact: true }).click()
        await expect(dialog.getByRole('alert')).toContainText('已更新')
        await expect(dialog.getByRole('button', { name: '导入为新草稿' })).toHaveCount(0)
        await page.keyboard.press('Escape')
        await expect(name).toHaveValue(initial)
        expect(writes).toEqual([])
        for (const sample of samples) await editAndReopen(page, sample, writes)
        expect(writes.filter((p) => /render|model|preview/u.test(p))).toEqual([])
      },
      { OPTISENSUS_BUNDLE_ROOT: files.root },
    )
  } finally {
    files.close()
  }
})

test('只读成员没有工程导入入口，也不自动读取共享资料', async () => {
  const runtime = await setupPopostRuntime()
  try {
    await runPopostLoggedInFlow({
      runtime,
      email: IC014_VIEWER_EMAIL,
      run: async ({ page }) => {
        const reads: string[] = []
        page.on('request', (req) => {
          if (req.url().includes('/bundles')) reads.push(req.url())
        })
        await openPopostPage(page, runtime, false)
        await expect(page.getByTestId('popost-editor-panel')).toBeVisible()
        await expect(page.getByRole('button', { name: '导入工程' })).toHaveCount(0)
        expect(reads).toEqual([])
      },
    })
  } finally {
    await runtime.close()
  }
})

test('分镜按文件名选用画面和配音，共用一次素材目录，不申请读取授权', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const { group, project } = await h.scenario('post-media')
    const art = await uploadNewAsset(h.context(), group, project, {
      name: '日出',
      fileName: 'dawn.png',
      category: 'image',
      purpose: 'reference',
      contentType: 'image/png',
      bytes: pixel,
    })
    const audio = await uploadNewAsset(h.context(), group, project, {
      name: '读白',
      fileName: 'voice.wav',
      category: 'audio',
      purpose: 'reference',
      contentType: 'audio/wav',
      bytes: makeWav(),
    })
    await login(page, origin, group.account.cookie)
    const requests: string[] = []
    page.on('request', (req) => {
      const path = new URL(req.url()).pathname
      if (path.includes('/assets') || path.includes('grant') || req.method() === 'POST')
        requests.push(path.split('/').at(-1)!)
    })
    await page.goto(
      origin + '/workbench/ic/projects/' + project.id + '/popost?workspaceId=' + group.workspaceId,
    )
    const scene = page.getByTestId('popost-scene-item').first()
    const select = scene.getByRole('button', { name: '选择画面' })
    await expect(select).toBeVisible()
    expect(requests).toEqual([])
    await select.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText(/voice.wav/)).toHaveCount(0)
    await dialog.getByRole('button', { name: /dawn.png/ }).click()
    await expect(scene).toContainText('dawn.png')
    await scene.getByRole('button', { name: '选择配音' }).click()
    await expect(dialog.getByText(/dawn.png/)).toHaveCount(0)
    await dialog.getByRole('button', { name: /voice.wav/ }).click()
    await expect(scene).toContainText('voice.wav')
    await expect(page.getByTestId('popost-scene-0-visual')).toHaveValue(art.version.versionId)
    await expect(page.getByTestId('popost-scene-0-audio')).toHaveValue(audio.version.versionId)
    await page.setViewportSize({ width: 390, height: 900 })
    await page.screenshot({ path: test.info().outputPath('media.png') })
    expect(requests).toEqual(['assets'])
    await createPopostThroughUi(page, '素材绑定')
    await page.reload()
    await expect(page.getByTestId('popost-scene-0-audio')).toHaveValue(audio.version.versionId)
    await expect(page.getByTestId('popost-scene-0-visual')).toHaveValue(art.version.versionId)
  })
})

test('下载记录可用键盘展开完整 SHA-256，展开不续签', async () => {
  const runtime = await setupPopostRuntime()
  try {
    await runPopostLoggedInFlow({
      runtime,
      email: IC014_EMAIL,
      run: async ({ page }) => {
        await openPopostPage(page, runtime)
        await page.getByTestId('popost-width-input').fill('180')
        await page.getByTestId('popost-height-input').fill('320')
        await createPopostThroughUi(page, '摘要复核')
        const id = await renderPopostThroughUi(page)
        await requestPopostGrant(page, id)
        const sha = await page
          .locator('[data-output-sha][data-render-id="' + id + '"]')
          .evaluateAll((nodes) =>
            nodes.map((n) => n.getAttribute('data-output-sha')).find((v) => v?.length === 64),
          )
        expect(sha).toMatch(/^[a-f0-9]{64}$/u)
        const requests: string[] = []
        page.on('request', (req) => requests.push(req.method()))
        const grant = page.getByTestId('popost-grant-panel')
        const summary = grant.locator('summary')
        await expect(summary).toBeVisible()
        await summary.focus()
        await page.keyboard.press('Enter')
        await expect(grant.locator('code')).toHaveText(sha!)
        await expect(grant.locator('code')).toBeVisible()
        await page.setViewportSize({ width: 390, height: 900 })
        await grant.screenshot({ path: test.info().outputPath('digest.png') })
        await summary.click()
        await expect(grant.locator('code')).toBeHidden()
        expect(requests).toEqual([])
      },
    })
  } finally {
    await runtime.close()
  }
})

async function checkVoiceIsolation(page: Page) {
  const voice = page.getByTestId('popost-voice-input')
  const profile = page.getByTestId('popost-profilekey-input')
  const toggle = page.getByTestId('popost-voice-enabled')
  await toggle.check()
  await expect(voice).toHaveValue('voice-forest')
  await expect(profile).toHaveValue('profile-forest')
  await toggle.uncheck()
  await page.getByTestId('popost-save-button').click()
  await expect(page.getByTestId('popost-version-item')).toHaveCount(2)
  await toggle.check()
  await expect(voice).toHaveValue('voice-forest')
  await expect(profile).toHaveValue('profile-forest')
  await toggle.uncheck()
  await page.getByTestId('popost-refresh-button').click()
  await expect(page.getByTestId('popost-action-status')).toHaveAttribute('data-label', '刷新工程')
  await expect(toggle).toBeEnabled()
  await toggle.check()
  await expect(voice).toHaveValue('voice-forest')
  await page.getByTestId('popost-project-item').filter({ hasText: '早先工程' }).click()
  await expect(page.getByTestId('popost-name-input')).toHaveValue('早先工程')
  await expect(voice).toHaveValue('authorized-voice-a')
  await page.getByTestId('popost-project-item').filter({ hasText: '静音版本' }).click()
  await expect(page.getByTestId('popost-name-input')).toHaveValue('静音版本')
  await expect(toggle).not.toBeChecked()
  await toggle.check()
  await expect(voice).toHaveValue('')
  await expect(profile).toHaveValue('')
}
test('关闭旁白创建与保存发空音色和配置，同工程可恢复，切换或撤权不带入', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const { group, project } = await h.scenario('voice-off')
    await login(page, origin, group.account.cookie)
    await page.goto(
      origin + '/workbench/ic/projects/' + project.id + '/popost?workspaceId=' + group.workspaceId,
    )
    const toggle = page.getByTestId('popost-voice-enabled')
    const voice = page.getByTestId('popost-voice-input')
    const profile = page.getByTestId('popost-profilekey-input')
    await createPopostThroughUi(page, '早先工程')
    const writes: string[] = []
    page.on('request', (r) => {
      if (['POST', 'PATCH'].includes(r.method())) writes.push(new URL(r.url()).pathname)
    })
    await voice.fill('voice-forest')
    await profile.fill('profile-forest')
    await toggle.uncheck()
    await page.getByTestId('popost-name-input').fill('静音版本')
    const pending = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/popost/projects'))
    await page.getByTestId('popost-create-button').click()
    const body: unknown = (await pending).postDataJSON()
    expect(body).toMatchObject({ spec: { voice: { enabled: false, voice: null, profileKey: null } } })
    await expect(page.getByTestId('popost-action-status')).toHaveAttribute('data-state', 'succeeded')
    await checkVoiceIsolation(page)
    expect(writes).toHaveLength(2)
    expect(writes.every((path) => /\/popost\/projects(?:\/[^/]+)?$/u.test(path))).toBe(true)
    await voice.fill('voice-old')
    await profile.fill('profile-old')
    await toggle.uncheck()
    await page.route(
      '**/popost/projects/*',
      (route) => route.fulfill({ status: 403, json: { code: 'DENIED' } }),
      { times: 1 },
    )
    await page.getByTestId('popost-save-button').click()
    await expect(page.getByTestId('popost-action-status')).toHaveAttribute('data-state', 'failed')
    await toggle.check()
    await expect(voice).toHaveValue('')
    await expect(profile).toHaveValue('')
    await page.reload()
    await expect(page.getByTestId('popost-name-input')).toHaveValue('静音版本')
    await expect(toggle).not.toBeChecked()
    await expect(voice).toHaveValue('')
    await expect(profile).toHaveValue('')
  })
})
