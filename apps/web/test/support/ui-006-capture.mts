import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import { loginNarration } from './jm-001-narration-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'

export function captureStudio(getServices: () => NarrationWebServices, dir: string) {
  return test.extend<{ studio: Page }>({
    studio: async ({ page, browser }, use, info) => {
      const services = getServices()
      const blocked: string[] = []
      await blockExternal(page, services.webBase, blocked)
      await loginNarration(page, services)
      const record = process.env.UI006_RECORD === '1'
      const viewport = { width: 1440, height: 960 }
      const context = await browser.newContext({
        viewport,
        serviceWorkers: 'block',
        storageState: await page.context().storageState(),
        ...(record ? { recordVideo: { dir, size: viewport } } : {}),
      })
      const studio = await context.newPage()
      const video = studio.video()
      await blockExternal(studio, services.webBase, blocked, [services.assetsBase])
      try {
        await use(studio)
        expect(blocked).toEqual([])
      } finally {
        await context.close()
        if (video) {
          await video.saveAs(dir + '/' + info.title.split(' · ')[0] + '.webm')
          await video.delete()
        }
      }
    },
  })
}
