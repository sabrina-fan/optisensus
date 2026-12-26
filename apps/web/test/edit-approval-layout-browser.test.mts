import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { chromium, expect, type Page } from '@playwright/test'
import { ffmpegPathForTests } from '../../api/test/support/hypit-fixtures.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { root } from './support/identity-fixtures.mts'
import { startEditApprovalWebServices } from './support/cy-006-edit-approval-web-services.mts'

const dir = resolve(root, '.cache/cy-approval-layout')
function pixels(input: Buffer) {
  return execFileSync(
    ffmpegPathForTests(),
    [
      '-loglevel',
      'error',
      '-i',
      'pipe:0',
      '-frames:v',
      '1',
      '-vf',
      'scale=160:90',
      '-pix_fmt',
      'rgb24',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { input, timeout: 10000 },
  )
}

async function videoFrame(page: Page, kind: string, origin: string) {
  const src = await page.getByTestId('edit-' + kind + '-video').getAttribute('src')
  assert.ok(src)
  assert.equal(new URL(src).origin, origin)
  const response = await fetch(src, { redirect: 'error', signal: AbortSignal.timeout(10000) })
  assert.ok(response.ok)
  const bytes = Buffer.from(await response.arrayBuffer())
  await writeFile(resolve(dir, kind + '.mp4'), bytes)
  return pixels(bytes)
}

test('审批重开后，换一轮的 A 案截图与样片和成片首帧一致', { timeout: 145000 }, async () => {
  await mkdir(dir, { recursive: true })
  const services = await startEditApprovalWebServices()
  try {
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 1000 },
        deviceScaleFactor: 1,
        colorScheme: 'light',
      })
      const blocked: string[] = []
      const origin = new URL(services.platform.url).origin
      await blockExternal(page, new URL(services.webBase).origin, blocked, [origin])
      const byId = (id: string) => page.getByTestId(id)
      await loginBrowserAccount(page, services.webBase, services.email)
      const approvals = new URL(
        '/workbench/cy/projects/' + services.projectId + '/edit-approvals',
        services.webBase,
      )
      approvals.searchParams.set('workspaceId', services.workspaceId)
      await page.goto(approvals.href)
      await byId('edit-options-snapshot-select').selectOption(services.snapshotId)
      await byId('edit-create-button').click()
      await byId('edit-rechoose-button').click()
      await expect(byId('edit-detail')).toHaveAttribute('data-version', '2')
      const preview = byId('edit-layout-preview').first()
      await preview.locator('img').evaluate(async (img) => {
        if (img instanceof HTMLImageElement) await img.decode()
      })
      const shot = pixels(await preview.screenshot({ path: resolve(dir, 'preview.png') }))
      await byId('edit-candidate')
        .first()
        .locator('..')
        .screenshot({ path: resolve(dir, 'candidates.png') })
      await byId('edit-select-layout').first().click()
      await expect(byId('edit-detail')).toHaveAttribute('data-stage', 'sample', { timeout: 50000 })
      await page.reload()
      const sample = await videoFrame(page, 'sample', origin)
      await byId('edit-approve-sample-button').click()
      await expect(byId('edit-detail')).toHaveAttribute('data-stage', 'final', { timeout: 50000 })
      assert.ok(sample.equals(await videoFrame(page, 'final', origin)))
      const mae = sample.reduce((sum, v, i) => sum + Math.abs(v - shot.readUInt8(i)), 0) / sample.length
      console.log('截图与样片首帧平均通道差', mae)
      assert.ok(mae < 9, '缩放截图与解码首帧平均通道差 ' + mae)
      assert.deepEqual(blocked, [])
    } finally {
      await browser.close()
    }
  } finally {
    await services.close()
  }
})
