import { test, expect, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { assertPageHealthy } from './support/ui-001-layout-audit.mts'
test.use({ hasTouch: true, reducedMotion: 'reduce' })
async function mount(page: Page, scene = 'editor') {
  await page.evaluate((scene) => {
    document.body.dataset.scene = scene
  }, scene)
  const entry = fileURLToPath(new URL('./ui-ux-layout-fixture.tsx', import.meta.url))
  const result = await build({
    configFile: false,
    envFile: false,
    logLevel: 'error',
    oxc: { jsx: { runtime: 'automatic' } },
    build: { write: false, rolldownOptions: { input: entry } },
  })
  if (Array.isArray(result) || !('output' in result)) throw Error('离线夹具构建失败')
  page.on('pageerror', (error) => {
    throw error
  })
  await page.route('**/*', (route) => route.abort())
  for (const item of result.output) {
    if (item.type === 'asset' && typeof item.source === 'string')
      await page.addStyleTag({ content: item.source })
  }
  for (const item of result.output)
    if (item.type === 'chunk') await page.addScriptTag({ content: item.code, type: 'module' })
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}
async function capture(page: Page, scene: string) {
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value
      }, theme)
      await page.screenshot({
        path: test.info().outputPath(scene + '-' + width + '-' + theme + '.png'),
        fullPage: true,
      })
      await assertPageHealthy(page, scene + width, theme)
    }
  }
}
test('UI-UX-ALL 编辑区优先，换宽度保留草稿与焦点', async ({ page }) => {
  await mount(page)
  const text = page.getByLabel('镜头描述')
  await text.fill('傍晚，远山还留着最后一抹光。')
  await capture(page, 'editor')
  await expect(text).toBeFocused()
  await expect(text).toHaveValue('傍晚，远山还留着最后一抹光。')
  await expect(page.getByRole('button', { name: '确认生成' })).toBeInViewport()
})
test('UI-UX-ALL 减少动效时文字与按钮同步换色，保留壳的主操作强调', async ({ page }) => {
  await mount(page)
  const action = page.getByRole('button', { name: '确认生成' })
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark'
  })
  await expect.soft(action).toHaveCSS('transition-duration', '0s', { timeout: 500 })
  expect(
    await action.evaluate((el) => {
      const probe = document.createElement('button')
      probe.className = 'os-button os-button--primary'
      document.body.append(probe)
      const matches = getComputedStyle(el).backgroundColor === getComputedStyle(probe).backgroundColor
      probe.remove()
      return matches
    }),
  ).toBe(true)
})
test('UI-UX-ALL 项目切换取消、连续选择、迟到确认和撤权', async ({ page }) => {
  await mount(page, 'switch')
  const select = page.getByRole('combobox', { name: '当前项目' })
  await expect(select).toBeVisible({ timeout: 1000 })
  const second = page.getByRole('button', { name: '切到第二项' })
  const count = page.getByTestId('switch-count')
  await select.focus()
  await select.selectOption('p2')
  await expect(page.getByRole('button', { name: '留在当前项目' })).toBeVisible()
  await expect(select).toHaveJSProperty('disabled', true, { timeout: 600 })
  await expect(select).toHaveValue('p1')
  await second.click()
  await expect(count).toHaveText('1 / 0')
  await page.getByRole('button', { name: '留在当前项目' }).press('Enter')
  await expect(select).toBeFocused()
  await expect(select).toHaveValue('p1')
  await second.press('Enter')
  await page.getByRole('button', { name: '撤销目标权限' }).click()
  await page.getByRole('button', { name: '继续切换' }).click()
  await expect(count).toHaveText('2 / 0')
  await expect(select.getByRole('option', { name: '暮色' })).toHaveCount(0)
  await page.getByRole('button', { name: '恢复目标权限' }).click()
  await select.selectOption('p2')
  await page.getByRole('button', { name: '继续切换' }).click()
  await expect(select).toHaveValue('p2')
  await expect(count).toHaveText('3 / 1')
})

test('UI-UX-ALL 同一目标恢复授权后，旧决定不能替新确认放行', async ({ page }) => {
  await mount(page, 'switch')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByText('完整项目名').press('Enter')
  await page.addStyleTag({ content: 'body {font-family: MissingFont, serif}' })
  await assertPageHealthy(page, '长项目名')
  await page.screenshot({ path: test.info().outputPath('long.png'), fullPage: true })
  const select = page.getByRole('combobox', { name: '当前项目' })
  await select.selectOption('p2')
  await page.getByRole('button', { name: '撤销目标权限' }).click()
  await page.getByRole('button', { name: '恢复目标权限' }).click()
  await select.selectOption('p2')
  await page.getByRole('button', { name: '继续切换' }).click()
  await page.getByRole('button', { name: '留在当前项目' }).click()
  await expect(page.getByTestId('switch-count')).toHaveText('2 / 0', { timeout: 600 })
  await expect(select).toHaveValue('p1')
})
test('UI-UX-ALL 面板键盘、触控和隐藏入口只使用一份控件', async ({ page }) => {
  await mount(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const panel = page.getByRole('button', { name: '调整属性' })
  await panel.tap()
  await page.keyboard.press('Tab')
  const duration = page.getByLabel('时长（秒）')
  await expect(duration).toBeFocused()
  await duration.fill('12')
  await duration.press('Escape')
  await expect(panel).toBeFocused()
  await expect(duration).toBeHidden()
  await panel.press('Enter')
  await expect(duration).toHaveValue('12')
  await duration.focus()
  for (const width of [980, 981, 1440, 820, 660, 659, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(duration).toBeFocused()
  }
})
for (const scene of ['canvas', 'timeline', 'browser', 'management']) {
  test('UI-UX-ALL 三宽双主题 ' + scene, async ({ page }) => {
    await mount(page, scene)
    const slider = page.getByLabel('帧位置')
    if (scene === 'timeline') await slider.press('ArrowRight')
    await capture(page, scene)
    if (scene === 'timeline') {
      await expect(slider).toHaveValue('49')
      await expect(slider).toBeFocused()
    }
    if (scene === 'management') {
      await expect.soft(page.getByRole('heading', { name: '价格设置' })).toBeVisible({ timeout: 450 })
      await expect
        .soft(page.getByRole('button', { name: '版本详情' }))
        .toBeInViewport({ ratio: 1, timeout: 450 })
      await expect
        .soft(page.getByRole('columnheader').first())
        .toHaveCSS('text-align', 'start', { timeout: 450 })
      await page.getByText('estimate-1', { exact: true }).scrollIntoViewIfNeeded()
      await expect(page.getByRole('button', { name: '查询价格' })).toBeInViewport({ ratio: 1 })
      await expect(page.getByRole('button', { name: '保存草稿' })).toBeInViewport()
    }
  })
}

test('UI-UX-ALL 素材筛选折叠不占列表首屏', async ({ page }) => {
  await mount(page, 'browser')
  await page.setViewportSize({ width: 390, height: 844 })
  const edge = await page
    .getByRole('button', { name: '筛选' })
    .evaluate((el) => el.getBoundingClientRect().bottom)
  const top = await page
    .getByRole('img', { name: '山谷预览' })
    .evaluate((el) => el.getBoundingClientRect().top)
  expect(top - edge).toBeLessThan(24)
})

test('UI-UX-ALL 只读或隐藏主操作不预留空底栏', async ({ page }) => {
  await mount(page, 'readonly')
  await expect.soft(page.getByRole('textbox')).toHaveCount(0, { timeout: 400 })
  await expect.soft(page.getByRole('button')).toHaveCount(0, { timeout: 400 })
  await expect(page.getByRole('group', { name: '操作' })).toHaveCount(0, { timeout: 400 })
  await expect(page.getByRole('button', { name: '确认生成' })).toHaveCount(0)
  await expect(page.getByRole('img', { name: '山谷预览' })).toBeVisible()
})
test('UI-UX-ALL 阻断态隐藏业务数据，重试只恢复读取', async ({ page }) => {
  await mount(page, 'states')
  const select = page.getByLabel('访问状态')
  const submit = page.getByRole('button', { name: '确认生成' })
  await expect(submit).toBeVisible()
  for (const kind of [
    'empty',
    'loading',
    'forbidden',
    'session-expired',
    'offline-recovery',
    'in-progress',
    'error',
    'revoked',
  ]) {
    await select.selectOption(kind)
    await expect(submit).toHaveCount(0)
    await expect(page.getByText('山谷来信', { exact: false })).toHaveCount(0)
    await expect(page.getByText(/预估费用/)).toHaveCount(0)
    await capture(page, kind)
    if (kind === 'empty') {
      await page.getByRole('button', { name: '选择素材' }).press('Enter', { timeout: 800 })
      await expect(submit).toBeVisible()
    }
    if (kind === 'error') {
      await page.getByRole('button', { name: '重试读取' }).tap()
      await expect(page.getByLabel('重试次数')).toHaveText('1')
      await expect(submit).toBeVisible()
    }
  }
  await expect(page.getByText('项目权限已撤销')).toBeVisible()
})
test('UI-UX-ALL 跨形态保留单实例文件、草稿、播放时间和提交锁', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (req) => requests.push(req.method()))
  await mount(page, 'continuity')
  const file = page.getByLabel('本地素材')
  await file.setInputFiles({ name: 'demo.txt', mimeType: 'text/plain', buffer: Buffer.from('sample') })
  const player = page.getByLabel('预览片段')
  await player.evaluate((el: HTMLVideoElement) => {
    el.currentTime = 4.25
  })
  const text = page.getByLabel('镜头描述')
  await text.fill('保留选区')
  await text.press('Shift+ArrowLeft')
  await page.getByText('切换排布').evaluate((el: HTMLElement) => el.click())
  await expect(text).toBeFocused()
  expect(await text.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(3)
  await expect(text).toHaveValue('保留选区')
  await expect(player).toHaveJSProperty('currentTime', 4.25)
  await expect(file).toHaveValue(/demo.txt$/)
  const action = page.getByRole('button', { name: /提交/ })
  await action.dblclick()
  await page.getByText('切换排布').click()
  await expect(action).toHaveText('提交 1')
  await expect(action).toBeDisabled()
  expect(requests).toEqual([])
})
test('UI-UX-ALL 窄屏隐藏工具不预读，展开不移动画布，收起暂停订阅', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mount(page, 'activity')
  const panel = page.getByRole('button', { name: '选择素材' })
  const stats = page.getByTestId('activity')
  await expect(stats).toHaveText('0 / 0', { timeout: 500 })
  await page.evaluate(() => {
    document.body.hidden = true
  })
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )
  await page.evaluate(() => {
    document.body.hidden = false
  })
  await expect(stats).toHaveText('0 / 0', { timeout: 500 })
  const canvas = page.getByRole('img', { name: '山谷预览' })
  const rect = await canvas.boundingBox()
  await panel.tap()
  await expect(stats).toHaveText('1 / 1')
  expect(await canvas.boundingBox()).toEqual(rect)
  const field = page.getByLabel('素材名称')
  await field.fill('雨后')
  await field.press('Escape')
  await expect(panel).toBeFocused()
  await expect(stats).toHaveText('1 / 0')
  await panel.press('Enter')
  await expect(field).toHaveValue('雨后')
  await expect(stats).toHaveText('1 / 1')
  await panel.press('Enter')
  await page.setViewportSize({ width: 1440, height: 844 })
  await expect(stats).toHaveText('1 / 1')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(stats).toHaveText('1 / 0')
})

test('UI-UX-ALL 手机选镜头、编辑、确认和返回不重发', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mount(page, 'preview')
  const shot = page.getByLabel('镜头素材')
  await shot.selectOption('湖面倒影')
  const draft = page.getByLabel('镜头描述')
  await draft.fill('天色渐暗')
  const confirm = page.getByRole('button', { name: '确认预览' })
  await expect(confirm).toBeInViewport({ ratio: 1 })
  await confirm.tap()
  await expect(page.getByRole('status')).toHaveText('预览 1 次 湖面倒影 · 天色渐暗')
  await page.screenshot({ path: test.info().outputPath('preview.png') })
  await page.getByRole('button', { name: '返回编辑' }).press('Enter')
  await expect(draft).toBeFocused()
  await expect(shot).toHaveValue('湖面倒影')
  await expect(draft).toHaveValue('天色渐暗')
  await expect(page.getByRole('status')).toHaveText('预览 1 次')
})

test('UI-UX-ALL 保存和外部禁用同时拦截选择器与项目快捷入口', async ({ page }) => {
  await mount(page, 'switch')
  const select = page.getByRole('combobox', { name: '当前项目' })
  const second = page.getByText('切到第二项')
  const count = page.getByTestId('switch-count')
  await page.getByText('保存草稿').click()
  await expect.soft(select).toHaveJSProperty('disabled', true, { timeout: 600 })
  await expect.soft(select).toHaveAttribute('aria-busy', 'true', { timeout: 600 })
  await second.press('Enter')
  await expect(count).toHaveText('0 / 0', { timeout: 600 })
  await page.getByText('禁止切换').click()
  await page.getByText('结束保存').click()
  await expect(select).toHaveJSProperty('disabled', true)
  await expect(select).toHaveAttribute('aria-busy', 'false')
  await second.click()
  await expect(count).toHaveText('0 / 0')
  await page.getByText('允许切换').click()
  await expect(select).toBeEnabled()
  await select.focus()
  await select.selectOption('p2')
  await page.getByText('保存草稿').click()
  await page.getByText('结束保存').click()
  await page.getByText('继续切换').click()
  await expect(count).toHaveText('1 / 0')
  await expect(select).toHaveValue('p1')
})

test('UI-UX-ALL 来源变化丢弃迟到确认，切换完成前不重入', async ({ page }) => {
  await mount(page, 'switch')
  const select = page.getByRole('combobox', { name: '当前项目' })
  const count = page.getByTestId('switch-count')
  await select.selectOption('p2')
  await page.evaluate(() => {
    location.hash = 'route'
  })
  await page.getByText('继续切换').click()
  await expect(count).toHaveText('1 / 0')
  await select.selectOption('p2')
  await page.getByText('继续切换').click()
  await expect(select).toHaveJSProperty('disabled', true)
  await expect(select).toHaveValue('p1')
  await page.getByText('保存草稿').click()
  await page.getByText('结束保存').click()
  await expect(select).toHaveJSProperty('disabled', true, { timeout: 600 })
  await page.getByText('切到第二项').click()
  await expect(count).toHaveText('2 / 1')
  await page.screenshot({ path: test.info().outputPath('route.png') })
  await page.getByText('完成路由切换').click()
  await expect(select).toBeEnabled()
  await expect(select).toHaveValue('p2')
  await expect(count).toHaveText('2 / 1')
})

test('UI-UX-ALL 常驻工具在主区前后切换保持草稿、焦点与节点滚动', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mount(page, 'flow')
  const tools = page.getByRole('region', { name: '工作流工具' })
  const draft = page.getByLabel('模板名称')
  const list = page.getByRole('region', { name: '节点列表' })
  const main = page.getByRole('region', { name: '运行区' })
  const run = page.getByLabel('运行描述')
  const position = async () => {
    const a = await tools.boundingBox()
    const b = await main.boundingBox()
    if (!a || !b) throw Error('常驻工具与运行区必须同时显示')
    return a.x + a.width <= b.x
      ? 'left'
      : a.y + a.height <= b.y
        ? 'before'
        : b.y + b.height <= a.y
          ? 'after'
          : 'overlap'
  }
  const choose = async (name: string) =>
    page.getByRole('button', { name }).evaluate((el: HTMLElement) => el.click())
  await page.screenshot({ path: test.info().outputPath('tools-390.png') })
  await expect(tools).toBeVisible({ timeout: 750 })
  await expect(page.getByRole('button', { name: '工作流工具' })).toHaveCount(0)
  expect(await position()).toBe('before')
  await run.fill('已绑定')
  await draft.fill('未保存的模板')
  await list.evaluate((el) => {
    el.scrollTop = 72
  })
  await choose('运行优先')
  expect(await position()).toBe('after')
  await expect(draft).toBeFocused()
  await run.focus()
  await page.keyboard.press('Tab')
  await expect(draft).toBeFocused()
  await capture(page, 'flow')
  for (const width of [820, 940, 1440, 390]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await position()).toBe(width === 1440 ? 'left' : 'after')
    if (width === 1440) {
      await choose('底部')
      expect(await position()).toBe('after')
      await choose('运行优先')
    }
    await expect(draft).toBeFocused()
    await expect(list).toHaveJSProperty('scrollTop', 72)
  }
  await expect(draft).toHaveValue('未保存的模板')
  await expect(run).toHaveValue('已绑定')
  await expect(page.getByRole('button', { name: '调整属性' })).toHaveAttribute('aria-expanded', 'false')
})
