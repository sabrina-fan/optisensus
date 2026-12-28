import assert from 'node:assert/strict'
import type { Page } from '@playwright/test'
import { text } from './ic-005-director-lab-harness.mts'
async function deferRead(page: Page, file: string) {
  await page.evaluate(() => {
    class DelayedReader extends FileReader {
      override readAsDataURL(blob: Blob) {
        const callback = this.onload
        window.FileReader = Object.getPrototypeOf(DelayedReader) as typeof FileReader
        this.onload = async (event) => {
          await new Promise<void>((resolve) => {
            window.addEventListener('pano-resume', () => resolve(), { once: true })
            document.body.dataset.paused = 'yes'
          })
          document.body.dataset.paused = 'no'
          callback?.call(this, event)
        }
        super.readAsDataURL(blob)
      }
    }
    window.FileReader = DelayedReader
  })
  await page.getByLabel('导入本机全景图').setInputFiles(file)
  await page.waitForFunction(() => document.body.dataset.paused === 'yes')
}
async function resumeRead(page: Page) {
  await page.evaluate(() => {
    window.dispatchEvent(new Event('pano-resume'))
  })
  await page.waitForFunction(() => document.body.dataset.paused === 'no')
}
export async function racePanorama(page: Page, altSha: string, file: string) {
  const source = page.getByLabel('全景图来源')
  await deferRead(page, file)
  await page.getByRole('button', { name: '移除背景' }).click()
  await resumeRead(page)
  assert.equal(await source.inputValue(), '')
  assert.equal(await source.locator('option').count(), 3)
  await source.selectOption({ label: 'grid.png' })
  await page.getByTestId('panorama-strip').waitFor()
  await deferRead(page, file)
  await source.selectOption({ label: 'grid-alt.png' })
  await page.waitForFunction(
    (digest) => document.querySelector('[data-testid="panorama-meta"]')?.textContent?.includes(digest),
    altSha.slice(0, 12),
  )
  await resumeRead(page)
  await page.getByTestId('panorama-strip').waitFor()
  assert.equal(await source.locator('option').count(), 3)
  assert.equal(
    await source.evaluate((element) => (element as HTMLSelectElement).selectedOptions[0]?.textContent),
    'grid-alt.png',
  )
  assert.match(await text(page, 'panorama-meta'), new RegExp(altSha.slice(0, 12)))
}
