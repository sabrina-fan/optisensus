import { expect, test, type Page } from '@playwright/test'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { verifyBrowserDirectUpload, verifyBrowserDirectUploadFailures } from './ui-006-direct-upload.mts'
import { verifyCloseResponsive, verifyTaskDraftIsolation, verifyTourResponsive } from './ui-006-close.mts'

export function registerUi006CloseTests(options: {
  getServices: () => NarrationWebServices
  open: (page: Page) => Promise<string[]>
  dir: string
}) {
  const { getServices, open, dir } = options

  test('人物音色素材经官方 COS 直传，412 冲突只核验摘要，不覆盖不泄露', async ({ page }) => {
    const blocked = await open(page)
    await verifyBrowserDirectUpload(page, dir)
    expect(blocked).toEqual([])
  })

  test('官方 COS 直传准备、写入或确认失败均不续签、不重投、不降级', async ({ page }) => {
    const blocked = await open(page)
    await verifyBrowserDirectUploadFailures(page, dir)
    expect(blocked).toEqual([])
  })

  test('任务新建、切换与刷新重开后各自恢复素材和草稿，互不串用', async ({ page }) => {
    const blocked = await open(page)
    await verifyTaskDraftIsolation(page, getServices())
    expect(blocked).toEqual([])
  })

  test('制作台在 1440、768、390 双主题下无横向溢出，键盘焦点和减少动效可用', async ({ page }) => {
    const blocked = await open(page)
    await verifyCloseResponsive(page, getServices(), dir)
    expect(blocked).toEqual([])
  })

  test('场景带看在 768 与 390 双主题下侧栏和设置可操作且无溢出', async ({ page }) => {
    const blocked = await open(page)
    await verifyTourResponsive(page, dir)
    expect(blocked).toEqual([])
  })
}
