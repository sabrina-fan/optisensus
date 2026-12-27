import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { dragBy, node, openApp, waitStable, wires } from './helpers.ts'
import * as editing from './canvas-editing.ts'

async function switchBoards({ page }: { page: Page }) {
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
}

async function editPanel({ page }: { page: Page }) {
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
}

async function previewShot({ page }: { page: Page }) {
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
}

async function confirmCamera({ page }: { page: Page }) {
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
}

async function retryAssistant({ page }: { page: Page }) {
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
}

async function useNodeMenu({ page }: { page: Page }) {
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
}

async function pasteText({ page }: { page: Page }) {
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
}

async function cropImage({ page }: { page: Page }) {
  await openApp(page)
  await node(page, '场景参考', '图片').click({ button: 'right', position: { x: 120, y: 40 } })
  await page.getByRole('menuitem', { name: '裁剪', exact: true }).click()
  const inspector = page.getByRole('complementary', { name: '检查器' })
  await expect(inspector.getByRole('heading', { name: '裁剪' })).toBeVisible()
  await inspector.getByLabel('缩放比例').fill('180')
  await inspector.getByRole('button', { name: '生成图片节点' }).click()
  await expect(page.locator('article.node')).toHaveCount(7)
  await expect(wires(page)).toHaveCount(6)
}

async function inspectFocus({ page }: { page: Page }) {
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
}

async function reduceMotion({ page }: { page: Page }) {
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
}

test.describe('离线画布首稿', () => {
  test('断网加载示例项目：全部节点类型、连线、图例，无外联与浏览器错误', editing.loadProject)
  test('浅深主题切换并在刷新后保持', editing.persistTheme)
  test('新建节点、撤销与重做', editing.createNode)
  test('连线工具：新建连线、阻止重复与环路、点击输入端口断开', editing.editConnections)
  test('多选、组合、整体移动、取消组合与快捷键', editing.groupNodes)
  test('框选多个节点，复制并粘贴保留内部连线', editing.copySelection)
  test('删除节点移除相关连线，撤销后恢复', editing.deleteNode)
  test('缩放、平移与适应窗口', editing.navigateCanvas)
  test('画布库：新建空白画布、空状态、再切回示例项目', switchBoards)
  test('左侧画布面板：展开、切换标签、调整宽度、添加元素、收起', editPanel)
  test('镜头设置面板与动效预览', previewShot)
  test('摄像机与全景：确认视角写入节点并显示镜头参数', confirmCamera)
  test('画布助手：模拟失败保留草稿、重试创建、撤销助手创作恢复原画布', retryAssistant)
  test('节点右键菜单：复制生成配置、存素材、删除；Esc 关闭', useNodeMenu)
  test('粘贴文本创建文本节点，快捷键对话框可关闭', pasteText)
  test('图片裁剪工具生成带连线的新图片节点', cropImage)
  test('分类高亮与键盘焦点可见', inspectFocus)
  test('减少动态效果：面板与节点操作仍可用且无长动画', reduceMotion)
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
