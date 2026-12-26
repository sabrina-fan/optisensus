import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium, expect } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { openManuscript } from './support/cy-013-manuscript-flow.mts'
import { readManuscriptRevision, startManuscriptWebServices } from './support/cy-013-manuscript-services.mts'

test('CY-013 匹配不足提示复核，修订截图提示后按字幕起点保存并重开', { timeout: 180000 }, async () => {
  const services = await startManuscriptWebServices()
  try {
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
      const blocked: string[] = []
      await blockExternal(page, new URL(services.webBase).origin, blocked, [
        services.platformOrigin,
        services.simulatorOrigin,
      ])
      await openManuscript(page, services)
      await page.getByTestId('manuscript-paste-input').fill('沿河向前走，经过两座桥。')
      await page.getByTestId('manuscript-use-paste').click()
      await page.getByTestId('manuscript-analyze').click()
      await expect(page.getByTestId('manuscript-notice')).toContainText('已保留识别字幕')
      const fields = page.getByTestId('manuscript-cue-text')
      await expect(fields.first()).toHaveValue('今天去公圆')
      await page.getByTestId('manuscript-insertion-add').click()
      await page.getByTestId('manuscript-insertion-asset').selectOption(services.imageAssetId)
      const frame = page.getByTestId('manuscript-insertion-frame')
      await expect(frame).toHaveText('起点帧 34')
      await fields.nth(1).fill('给大家看这张图！')
      await expect(frame).toHaveText('起点帧 45')
      await page.getByTestId('manuscript-draft-panel').screenshot({
        path: fileURLToPath(new URL('../.next/cache/cy-013-manuscript-parity.png', import.meta.url)),
      })
      await page.getByTestId('manuscript-save').click()
      await expect(page.getByTestId('manuscript-notice')).toContainText('初版修订 0')
      const { snapshot } = await readManuscriptRevision(services, 0)
      assert.equal(snapshot.alignment.mode, 'mismatch')
      assert.equal(snapshot.cues[1]?.edited, true)
      assert.equal(snapshot.insertions[0]?.asset.assetId, services.imageAssetId)
      assert.equal(snapshot.insertions[0]?.startFrame, 45)
      assert.equal(snapshot.insertions[0]?.endFrame, 150)
      await page.reload()
      await expect(fields.nth(1)).toHaveValue('给大家看这张图！')
      await expect(frame).toHaveText('起点帧 45')
      assert.deepEqual(blocked, [])
    } finally {
      await browser.close()
    }
  } finally {
    await services.close()
  }
})
