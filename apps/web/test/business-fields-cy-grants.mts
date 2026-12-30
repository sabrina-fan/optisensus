import { createHash } from 'node:crypto'
import { expect, type Locator } from '@playwright/test'
import type { AssetsPlatformStub } from '../../api/test/support/assets-platform-stub.mts'

export async function checkMediaGrant(element: Locator, platform: AssetsPlatformStub, digest: string | null) {
  await expect(element).toBeVisible({ timeout: 45000 })
  const src = await element.evaluate(async (node) => {
    if (node instanceof HTMLImageElement) {
      await node.decode()
      return node.naturalWidth > 0 && node.naturalHeight > 0 ? node.currentSrc : ''
    }
    if (!(node instanceof HTMLVideoElement)) throw new Error('缺少播放器')
    node.muted = true
    await node.play()
    return node.videoWidth > 0 && node.videoHeight > 0 ? node.currentSrc : ''
  })
  const url = new URL(src)
  expect(url.origin).toBe(new URL(platform.url).origin)
  const grant = /^\/v1\/cos\/grants\/([^/]+)$/u.exec(url.pathname)?.[1]
  if (!grant) throw new Error('未使用合成平台签发的媒体链接')
  const read = () => element.page().request.get(src, { maxRedirects: 0 })
  const response = await read()
  expect(response.status()).toBe(200)
  expect(
    createHash('sha256')
      .update(await response.body())
      .digest('hex'),
  ).toBe(digest)
  platform.revokeGrant(grant)
  const denied = await read()
  expect(denied.status()).toBe(403)
  expect(await denied.json()).toMatchObject({ code: 'GRANT_INVALID' })
}
