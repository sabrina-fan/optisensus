import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { MOD, dragBy, dragFromTo, node, openApp, waitStable, wires } from './helpers.ts'

test.describe('离线画布首稿', () => {
  test('断网加载示例项目：全部节点类型、连线、图例，无外联与浏览器错误', async ({ page }) => {
    const watcher = await openApp(page)
    await expect(page.locator('article.node')).toHaveCount(6)
    await expect(wires(page)).toHaveCount(5)

    for (const [name, kind] of [
      ['镜头脚本', '文本'],
      ['场景参考', '图片'],
      ['镜头预览', '视频'],
      ['环境声', '音频'],
      ['时间轴', '剪辑'],
      ['成片输出', '交付'],
    ] as const) {
      await expect(node(page, name, kind)).toBeVisible()
    }

    const legend = page.getByRole('group', { name: '按节点类别高亮' })
    await expect(legend.getByRole('button')).toHaveCount(6)
    await expect(legend.getByRole('button', { name: '高亮视频类节点' })).toHaveAttribute('aria-pressed', 'false')

    await expect(page.getByText('示例', { exact: true }).first()).toBeVisible()
    expect(watcher.external).toEqual([])
    expect(watcher.errors).toEqual([])
  })

  test('浅深主题切换并在刷新后保持', async ({ page }) => {
    await openApp(page)
    const toggle = page.getByRole('button', { name: '切换主题' })
    const bg = () => page.locator('html').evaluate((el) => getComputedStyle(el).getPropertyValue('--os-color-bg').trim())
    expect(await bg()).toBe('#f4eee4')
    await toggle.click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    expect(await bg()).toBe('#191511')
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await page.getByRole('button', { name: '切换主题' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  })

  test('新建节点、撤销与重做', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: '新建节点', exact: true }).click()
    await page.getByRole('menuitem', { name: '新建文本' }).click()
    await expect(page.locator('article.node')).toHaveCount(7)
    await expect(page.getByRole('group', { name: /文本，文本节点/ })).toHaveCount(1)
    await expect(page.locator('#selCount')).toContainText('已选 1 / 7')

    await page.getByRole('button', { name: '撤销', exact: true }).click()
    await expect(page.locator('article.node')).toHaveCount(6)
    await page.getByRole('button', { name: '重做', exact: true }).click()
    await expect(page.locator('article.node')).toHaveCount(7)
    await page.keyboard.press(`${MOD}+z`)
    await expect(page.locator('article.node')).toHaveCount(6)
    await expect(page.getByRole('button', { name: '重做', exact: true })).toBeEnabled()
  })

  test('连线工具：新建连线、阻止重复与环路、点击输入端口断开', async ({ page }) => {
    await openApp(page)
    const link = page.getByRole('button', { name: '连线', exact: true })
    // 环境声 → 成片输出（新增）
    await link.click()
    await node(page, '环境声', '音频').click({ position: { x: 120, y: 14 } })
    await node(page, '成片输出', '交付').click({ position: { x: 120, y: 14 } })
    await expect(wires(page)).toHaveCount(6)

    // 重复连接被拒绝
    await link.click()
    await node(page, '环境声', '音频').click({ position: { x: 120, y: 14 } })
    await node(page, '成片输出', '交付').click({ position: { x: 120, y: 14 } })
    await expect(wires(page)).toHaveCount(6)
    await expect(page.locator('#note')).toContainText('不可重复连接或形成环路')
    await page.keyboard.press('Escape')

    // 环路被拒绝：成片输出没有输出端口，用 镜头预览 → 镜头脚本 的环路尝试
    await link.click()
    await node(page, '镜头预览', '视频').click({ position: { x: 120, y: 14 } })
    await node(page, '镜头脚本', '文本').click({ position: { x: 120, y: 14 } })
    await expect(wires(page)).toHaveCount(6)
    await expect(page.locator('#note')).toContainText('不可重复连接或形成环路')
    await page.keyboard.press('Escape')

    // 点击输入端口断开 音频→时间轴
    await page.getByRole('button', { name: /断开.*环境声.*时间轴/ }).click()
    await expect(wires(page)).toHaveCount(5)
    await page.getByRole('button', { name: '撤销', exact: true }).click()
    await expect(wires(page)).toHaveCount(6)
  })

  test('多选、组合、整体移动、取消组合与快捷键', async ({ page }) => {
    await openApp(page)
    const text = node(page, '镜头脚本', '文本')
    const image = node(page, '场景参考', '图片')
    await text.click({ position: { x: 120, y: 14 } })
    await image.click({ position: { x: 120, y: 14 }, modifiers: ['Shift'] })
    await expect(page.locator('#selCount')).toContainText('已选 2')

    await page.keyboard.press(`${MOD}+g`)
    await expect(text).toHaveAttribute('data-group', /.+/)
    await expect(image).toHaveAttribute('data-group', /.+/)

    // 只点其中一个，整组移动
    const before = await text.boundingBox()
    const imageBefore = await image.boundingBox()
    await page.keyboard.press('Escape')
    await text.click({ position: { x: 120, y: 14 } })
    await expect(page.locator('#selCount')).toContainText('已选 2')
    await dragBy(page, { x: before!.x + 110, y: before!.y + 16 }, 70, 36)
    const after = await text.boundingBox()
    const imageAfter = await image.boundingBox()
    expect(after!.x - before!.x).toBeGreaterThan(40)
    expect(imageAfter!.x - imageBefore!.x).toBeGreaterThan(40)

    await page.keyboard.press(`${MOD}+${MOD === 'Meta' ? 'Shift' : 'Shift'}+g`)
    await expect(text).not.toHaveAttribute('data-group', /.+/)
  })

  test('框选多个节点，复制并粘贴保留内部连线', async ({ page }) => {
    await openApp(page)
    const box = await page.locator('#surface').boundingBox()
    await page.getByRole('button', { name: '框选', exact: true }).click()
    // 框住左侧的脚本与参考图
    const text = await node(page, '镜头脚本', '文本').boundingBox()
    const image = await node(page, '场景参考', '图片').boundingBox()
    const left = Math.min(text!.x, image!.x) - 14
    const top = Math.min(text!.y, image!.y) - 14
    const right = Math.max(text!.x + text!.width, image!.x + image!.width) + 10
    const bottom = Math.max(text!.y + text!.height, image!.y + image!.height) + 10
    expect(left).toBeGreaterThan(box!.x - 1)
    await dragFromTo(page, { x: left, y: top }, { x: right, y: bottom })
    await expect(page.locator('#selCount')).toContainText('已选 2')
    await page.getByRole('button', { name: '框选', exact: true }).click()

    // 复制粘贴两个节点（复制后先取消选择，再粘贴）
    await page.keyboard.press(`${MOD}+c`)
    await page.keyboard.press('Escape')
    await page.keyboard.press(`${MOD}+v`)
    await expect(page.locator('article.node')).toHaveCount(8)
    await expect(page.locator('#selCount')).toContainText('已选 2 / 8')
    await page.keyboard.press(`${MOD}+z`)
    await expect(page.locator('article.node')).toHaveCount(6)
  })

  test('删除节点移除相关连线，撤销后恢复', async ({ page }) => {
    await openApp(page)
    const audio = node(page, '环境声', '音频')
    await audio.click({ position: { x: 120, y: 14 } })
    await page.keyboard.press('Delete')
    await expect(page.locator('article.node')).toHaveCount(5)
    await expect(wires(page)).toHaveCount(4)
    await page.keyboard.press(`${MOD}+z`)
    await expect(page.locator('article.node')).toHaveCount(6)
    await expect(wires(page)).toHaveCount(5)
  })

  test('缩放、平移与适应窗口', async ({ page }) => {
    await openApp(page)
    const percent = page.locator('#percent')
    const before = await percent.textContent()
    await page.getByRole('button', { name: '放大', exact: true }).click()
    const zoomed = await percent.textContent()
    expect(zoomed).not.toBe(before)
    await page.getByRole('button', { name: '缩小', exact: true }).click()
    await expect(percent).toHaveText(before!)
    await page.getByRole('button', { name: '适应窗口', exact: true }).click()
    await expect(percent).toHaveText(before!)

    const surface = await page.locator('#surface').boundingBox()
    await page.mouse.move(surface!.x + surface!.width / 2, surface!.y + surface!.height / 2)
    const beforeWheel = await percent.textContent()
    await page.mouse.wheel(0, -400)
    await expect(percent).not.toHaveText(beforeWheel!)
    await page.getByRole('button', { name: '适应', exact: true }).click()
    await expect(percent).toHaveText(before!)

    // 空格 + 拖动平移
    const transform = () => page.locator('#stage').evaluate((el) => el.style.transform)
    const t0 = await transform()
    await page.keyboard.down('Space')
    await dragFromTo(page, { x: surface!.x + surface!.width / 2, y: surface!.y + surface!.height / 2 }, { x: surface!.x + surface!.width / 2 + 80, y: surface!.y + surface!.height / 2 + 40 })
    await page.keyboard.up('Space')
    expect(await transform()).not.toBe(t0)
  })

  test('画布库：新建空白画布、空状态、再切回示例项目', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: '画布库', exact: true }).click()
    const library = page.getByRole('region', { name: '画布库' })
    await expect(library).toBeVisible()
    await library.getByRole('button', { name: '新建画布', exact: true }).click()
    await expect(page.getByRole('region', { name: '画布库' })).toBeHidden()
    await expect(page.locator('article.node')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '添加节点', exact: true })).toBeVisible()

    await page.getByRole('button', { name: '添加节点', exact: true }).click()
    await page.getByRole('menuitem', { name: '新建图片' }).click()
    await expect(page.locator('article.node')).toHaveCount(1)
    await expect(node(page, '图片', '图片')).toBeVisible()

    await page.getByRole('button', { name: '画布库', exact: true }).click()
    await library.getByRole('button', { name: /沙丘之上/ }).click()
    await expect(page.locator('article.node')).toHaveCount(6)
    await expect(wires(page)).toHaveCount(5)
  })

  test('左侧画布面板：展开、切换标签、调整宽度、添加元素、收起', async ({ page }) => {
    await openApp(page)
    const panel = page.getByRole('complementary', { name: '画布面板' })
    await expect(panel).toBeHidden()
    await page.getByRole('button', { name: '画布元素', exact: true }).click()
    await expect(panel).toBeVisible()
    await waitStable(panel)
    await expect(panel.getByRole('tab', { name: '元素' })).toHaveAttribute('aria-selected', 'true')

    const width0 = (await panel.boundingBox())!.width
    const handle = panel.getByRole('separator', { name: '调整面板宽度' })
    const hb = (await handle.boundingBox())!
    await dragBy(page, { x: hb.x + hb.width / 2, y: hb.y + hb.height / 2 }, 64, 0)
    const width1 = (await panel.boundingBox())!.width
    expect(width1 - width0).toBeGreaterThan(30)

    // 用键盘也能调整宽度
    await handle.focus()
    await page.keyboard.press('ArrowLeft')
    expect((await panel.boundingBox())!.width).toBeLessThan(width1)

    await panel.getByRole('tab', { name: '资产' }).click()
    await expect(panel.getByRole('button', { name: /暮色沙丘.*放入画布/ })).toBeVisible()
    await panel.getByRole('tab', { name: '提示词' }).click()
    await expect(panel.getByRole('button', { name: /电影逆光.*放入画布/ })).toBeVisible()
    await panel.getByRole('tab', { name: '元素' }).click()

    await panel.getByRole('button', { name: '新建全景图节点' }).click()
    await expect(page.getByRole('group', { name: /全景图，全景图节点/ })).toBeVisible()
    await page.getByRole('button', { name: '收起画布面板', exact: true }).click()
    await expect(panel).toBeHidden()
  })

  test('镜头设置面板与动效预览', async ({ page }) => {
    await openApp(page)
    const inspector = page.getByRole('complementary', { name: '检查器' })
    await expect(inspector).toBeHidden()
    await node(page, '镜头预览', '视频').getByRole('button', { name: '镜头设置' }).click()
    await expect(inspector).toBeVisible()
    await expect(inspector.getByRole('heading', { name: '镜头设置' })).toBeVisible()
    await inspector.getByRole('radio', { name: '平稳横移' }).check()
    await inspector.getByRole('radio', { name: '8 s' }).check()
    await expect(node(page, '镜头预览', '视频')).toHaveAttribute('data-motion', '平稳横移')
    await inspector.getByRole('button', { name: '预览动效' }).click()
    await expect(node(page, '镜头预览', '视频')).toHaveClass(/playing/)
    await expect(inspector.getByRole('button', { name: '暂停预览' })).toBeVisible()
    await inspector.getByRole('button', { name: '暂停预览' }).click()
    await expect(node(page, '镜头预览', '视频')).not.toHaveClass(/playing/)
    await inspector.getByRole('button', { name: '关闭右侧面板' }).click()
    await expect(inspector).toBeHidden()
  })

  test('摄像机与全景：确认视角写入节点并显示镜头参数', async ({ page }) => {
    await openApp(page)
    await node(page, '场景参考', '图片').click({ position: { x: 120, y: 40 } })
    await page.getByRole('button', { name: '摄像机与全景', exact: true }).click()
    const inspector = page.getByRole('complementary', { name: '检查器' })
    await expect(inspector.getByRole('heading', { name: '摄像机与全景' })).toBeVisible()
    await inspector.getByLabel('启用摄像机').check()
    await inspector.getByLabel('焦距 mm').fill('65')
    await inspector.getByLabel('光圈 f/').fill('5.6')
    await inspector.getByRole('button', { name: '确认视角' }).click()
    await expect(inspector).toBeHidden()
    await expect(node(page, '场景参考', '图片')).toContainText('65 mm · f/5.6')
    await expect(page.locator('#toast')).toContainText('已更新视角参数')
  })

  test('画布助手：模拟失败保留草稿、重试创建、撤销助手创作恢复原画布', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: '画布助手', exact: true }).click()
    const inspector = page.getByRole('complementary', { name: '检查器' })
    await expect(inspector.getByRole('heading', { name: '画布助手' })).toBeVisible()
    await inspector.getByLabel('创作要求').fill('生成一组日落的分镜')
    await inspector.getByRole('button', { name: '查看操作建议' }).click()
    await inspector.getByLabel('模拟创建失败，保留草稿').check()
    await inspector.getByRole('button', { name: '确认创建' }).click()
    await expect(inspector).toContainText('原画布和输入已保留')
    await expect(page.locator('article.node')).toHaveCount(6)

    await inspector.getByRole('button', { name: '重试创建' }).click()
    await expect(page.getByRole('group', { name: /生成一组日落的分镜，文本节点/ })).toBeVisible()
    await expect(page.locator('article.node')).not.toHaveCount(6)
    await expect(page.getByText('模拟', { exact: true }).first()).toBeVisible()

    await page.getByRole('button', { name: '撤销助手创作', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '撤销助手创作' })
    await dialog.getByRole('button', { name: '确认撤销' }).click()
    await expect(page.locator('article.node')).toHaveCount(6)
    await expect(page.getByRole('button', { name: '撤销助手创作', exact: true })).toBeHidden()
  })

  test('节点右键菜单：复制生成配置、存素材、删除；Esc 关闭', async ({ page }) => {
    await openApp(page)
    await node(page, '场景参考', '图片').click({ button: 'right', position: { x: 120, y: 40 } })
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    await menu.getByRole('menuitem', { name: '复制生成配置' }).click()
    await expect(page.locator('article.node')).toHaveCount(7)
    await expect(page.getByRole('group', { name: /生成配置，生成配置节点/ })).toBeVisible()

    await node(page, '场景参考', '图片').click({ button: 'right', position: { x: 120, y: 40 } })
    await page.getByRole('menuitem', { name: '存素材' }).click()
    await expect(page.locator('#toast')).toContainText('已加入我的素材')
    await page.getByRole('button', { name: '资产', exact: true }).click()
    await expect(page.getByRole('complementary', { name: '画布面板' }).getByRole('button', { name: /场景参考.*放入画布/ })).toBeVisible()

    await page.keyboard.press('Escape')
    await node(page, '场景参考', '图片').click({ button: 'right', position: { x: 120, y: 40 } })
    await expect(menu).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()

    await node(page, '场景参考', '图片').click({ button: 'right', position: { x: 120, y: 40 } })
    await page.getByRole('menuitem', { name: '删除', exact: true }).click()
    await expect(page.locator('article.node')).toHaveCount(6)
  })

  test('粘贴文本创建文本节点，快捷键对话框可关闭', async ({ page }) => {
    await openApp(page)
    await page.locator('#surface').click({ position: { x: 40, y: 200 } })
    await page.evaluate(() => {
      const evt = new Event('paste', { bubbles: true }) as Event & { clipboardData: unknown }
      evt.clipboardData = { files: [], getData: () => '沿山脊走进暮色' }
      document.dispatchEvent(evt)
    })
    await expect(page.getByRole('group', { name: /文本，文本节点/ })).toHaveCount(1)
    await expect(page.locator('article.node')).toHaveCount(7)

    await page.getByRole('button', { name: '快捷键', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '快捷键' })
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  })

  test('图片裁剪工具生成带连线的新图片节点', async ({ page }) => {
    await openApp(page)
    await node(page, '场景参考', '图片').click({ button: 'right', position: { x: 120, y: 40 } })
    await page.getByRole('menuitem', { name: '裁剪', exact: true }).click()
    const inspector = page.getByRole('complementary', { name: '检查器' })
    await expect(inspector.getByRole('heading', { name: '裁剪' })).toBeVisible()
    await inspector.getByLabel('缩放比例').fill('180')
    await inspector.getByRole('button', { name: '生成图片节点' }).click()
    await expect(page.locator('article.node')).toHaveCount(7)
    await expect(wires(page)).toHaveCount(6)
  })

  test('分类高亮与键盘焦点可见', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: '高亮视频类节点' }).click()
    await expect(page.getByRole('button', { name: '高亮视频类节点' })).toHaveAttribute('aria-pressed', 'true')
    await expect(node(page, '镜头脚本', '文本')).toHaveClass(/dim/)
    await expect(node(page, '镜头预览', '视频')).not.toHaveClass(/dim/)
    await page.keyboard.press('Escape')
    await expect(node(page, '镜头脚本', '文本')).not.toHaveClass(/dim/)

    await page.keyboard.press('Tab')
    const focused = await page.evaluate(() => document.activeElement?.tagName)
    expect(['BUTTON', 'A', 'ARTICLE', 'INPUT', 'SELECT', 'TEXTAREA']).toContain(focused)
  })

  test('减少动态效果：面板与节点操作仍可用且无长动画', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openApp(page)
    await page.getByRole('button', { name: '画布元素', exact: true }).click()
    await expect(page.getByRole('complementary', { name: '画布面板' })).toBeVisible()
    const duration = await page
      .getByRole('complementary', { name: '画布面板' })
      .evaluate((el) => getComputedStyle(el).transitionDuration)
    expect(duration.split(',').every((part) => parseFloat(part) <= 0.01)).toBe(true)
    await page.getByRole('button', { name: '收起画布面板', exact: true }).click()
    await expect(page.getByRole('complementary', { name: '画布面板' })).toBeHidden()
  })
})

test.describe('可访问性与视口', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`axe 无严重违规：${theme} 1440`, async ({ page }) => {
      await openApp(page, { theme })
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      const serious = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''))
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([])
    })
  }

  test('axe 无严重违规：390 窄屏与面板打开状态', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openApp(page, { theme: 'dark' })
    await page.getByRole('button', { name: '画布元素', exact: true }).click()
    const panel = page.getByRole('complementary', { name: '画布面板' })
    await expect(panel).toBeVisible()
    await waitStable(panel)
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    const serious = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''))
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([])
  })

  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
  ]) {
    test(`无横向溢出且关键控件可操作：${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await openApp(page)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(overflow).toBeLessThanOrEqual(0)
      await expect(page.getByRole('button', { name: '新建节点', exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: '画布库', exact: true })).toBeVisible()
      await page.getByRole('button', { name: '画布元素', exact: true }).click()
      const found = page.getByRole('complementary', { name: '画布面板' })
      await expect(found).toBeVisible()
      await waitStable(found)
      const box = await found.boundingBox()
      expect(box!.x).toBeGreaterThanOrEqual(0)
      expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1)
    })
  }
})
