import { expect, test } from '@playwright/test'
import { mountDeliveryClient, startDeliveryFixture } from './business-fields-shared-delivery-fixture.mts'

test('SH-007 清除缓存及更换素材版本后重新签发，实下载文件和清单对应当前版本', async ({ page }) => {
  const fixture = await startDeliveryFixture(page)
  try {
    const download = await mountDeliveryClient(page)
    expect(await download("download('v1')", '作品.txt')).toBe('素材/files/v1/1')
    await page.evaluate('downloads.clearGrants()')
    expect(await download("download('v1')", '作品.txt')).toBe('素材/files/v1/2')
    expect(await download("download('v2')", '作品.txt')).toBe('素材/files/v2/3')
    const text = await download(
      "downloads.downloadManifest({id:'archive', archiveDate:'2026-12-30', manifestSha256:'digest'})",
      '2026-12-30-manifest.json',
    )
    expect(JSON.parse(text)).toEqual({ items: [{ versionId: 'v2' }] })
    expect(fixture.requests).toEqual([
      'POST ' + fixture.base + '/archive/items/item/download-grants',
      'GET /files/v1/1',
      'POST ' + fixture.base + '/archive/items/item/download-grants',
      'GET /files/v1/2',
      'POST ' + fixture.base + '/archive/items/item/download-grants',
      'GET /files/v2/3',
      'GET ' + fixture.base + '/archive/manifest',
    ])
  } finally {
    await fixture.close()
  }
})
