import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { expect, type Page } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import type { Owner } from './ic-005-services.mts'

export function actorPath(user: Owner, id: string) {
  return (
    '/api/ic/director/actor?' + new URLSearchParams({ workspaceId: user.workspace, canvasId: id }).toString()
  )
}
export function loadRig(url: string, cookie = '') {
  return fetch(url, { method: 'POST', headers: { cookie, 'x-director-render': 'ue-v1' } })
}
export async function verifyModelBoundary(base: string, user: Owner, other: Owner, id: string) {
  const url = base + actorPath(user, id)
  assert.equal((await fetch(url, { headers: user.headers })).status, 405)
  assert.equal((await loadRig(url)).status, 401)
  assert.equal((await loadRig(url, other.headers.Cookie)).status, 403)
  assert.equal((await loadRig(base + actorPath(other, id), other.headers.Cookie)).status, 403)
  const res = await loadRig(url, user.headers.Cookie)
  assert.equal(res.status, 200)
  assert.match(res.headers.get('cache-control') ?? '', /no-store/)
  const data = new Uint8Array(await res.arrayBuffer())
  assert.equal(data.length, 750464)
  assert.equal(
    createHash('sha256').update(data).digest('hex'),
    '5622c6150467fb96ff70d30eb3393286131c8523feaa3b78f80515d499cb1a14',
  )
  for (const legacy of [
    'models/director-mannequin-original.glb',
    'fixtures/mannequin-synth.obj',
    'models/ue-mannequin-retopology.glb',
  ]) {
    assert.equal((await fetch(base + '/ic-005/' + legacy)).status, 404)
  }
}

export async function prepareTray(guest: Page, web: string, blocked: string[]) {
  const tray = await guest.context().newPage()
  tray.setDefaultTimeout(10000)
  await blockExternal(tray, web, blocked)
  await tray.goto(web + '/ic-001/canvas')
  await tray.getByTestId('canvas-item').filter({ hasText: '双导演' }).click()
  await tray.getByTestId('canvas-director-left').click()
  const writes: string[] = []
  tray.on('request', (request) => {
    if (request.method() === 'PUT') writes.push(request.url())
  })
  await selectShot(tray)
  const hash = await selectShot(guest)
  return { tray, writes, hash }
}

async function selectShot(page: Page) {
  await page.getByRole('button', { name: '暂存当前机位' }).click()
  const shot = page.getByTestId('pending-shot')
  await shot.getByRole('checkbox').check()
  await expect(page.getByRole('button', { name: '写回所选（1）' })).toBeEnabled()
  const hash = await shot.getAttribute('data-sha256')
  assert.ok(hash)
  return hash
}

export async function verifyTrayDenial(
  guest: Page,
  { tray, writes, hash }: Awaited<ReturnType<typeof prepareTray>>,
  screenshot: string,
) {
  const write = guest.getByRole('button', { name: '写回所选（1）' })
  const denied = guest.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/document'))
  await write.click()
  assert.equal((await denied).status(), 403)
  const status = guest.getByTestId('director-capture-status')
  await expect(status).toHaveAttribute('data-state', 'error')
  await expect(status).toContainText('无权写入')
  await expect(write).toBeDisabled()
  const shot = guest.getByTestId('pending-shot')
  await expect(shot).toHaveAttribute('data-sha256', hash)
  await expect(shot.getByRole('checkbox')).toBeChecked()

  // 另一窗口收到撤权通知后直接关闭导演台，不再展示会话暂存图。
  const panel = tray.getByTestId('canvas-directors')
  await expect(panel.getByRole('alert')).toContainText('无权写入')
  await expect(tray.getByTestId('director-overlay')).toHaveCount(0)
  await expect(tray.getByTestId('pending-shot')).toHaveCount(0)
  await expect(tray.getByTestId('canvas-director-left')).toBeDisabled()
  await panel.screenshot({ path: screenshot })
  await tray.close()
  assert.deepEqual(writes, [])
}
