import { expect, type Browser, type Page } from '@playwright/test'
import assert from 'node:assert/strict'
import { writeFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { create, owner, type Owner } from './ic-005-services.mts'
import { openProject } from './ic-005-migration.mts'
import { root } from './identity-fixtures.mts'
import { asRecord, parseCanvas } from '../../lib/canvas-archive-wire.ts'

const shots = resolve(root, '.cache/ic-glb/scenes')

async function frame(page: Page, pose: string) {
  const by = (id: string) => page.getByTestId(id)
  await by('canvas-director-new').click()
  await expect(by('director-capture')).toBeEnabled()
  await expect(by('director-object-color')).toHaveValue('#4f8ef7')
  await by('director-add-character').click()
  await by('director-edit-object').selectOption('char_2')
  await expect(by('director-object-color')).toHaveValue('#e0524d')
  await expect(by('director-position-x')).toHaveValue('-1.25')
  await by('director-pose').selectOption(pose)
  await by('director-add-camera').click()
  await by('director-add-camera').click()
  await expect(by('camera-aspect').locator('option[value="1908:802"]')).toHaveCount(1)
  await by('camera-aspect').selectOption('1908:802')
  // 原机位标示机身坐标，镜头沿视线前移 1.82，取景使用光心坐标。
  for (const [key, value] of Object.entries({
    'position-x': 0,
    'position-y': 1.55,
    'position-z': 5.4,
    'rotation-x': (-Math.atan2(0.5, 5.4) * 180) / Math.PI,
    'rotation-y': 0,
    'rotation-z': 0,
    fov: 50,
  })) {
    await by('camera-' + key).fill(String(value))
  }
  await by('director-capture').click()
  await expect(by('director-capture-status')).toHaveAttribute('data-state', 'ok')
}
async function checkShot(user: Owner, id: string, pose: string) {
  const response = await fetch(user.base + '/' + id, { headers: user.headers })
  assert.equal(response.status, 200)
  const doc = parseCanvas(asRecord(await response.json())?.canvas)?.document
  assert.ok(doc)
  const image = doc.nodes[1]!.metadata
  assert.equal(image.cameraId, 'cam_3')
  assert.equal(doc.edges[0]?.toNodeId, doc.nodes[1]?.id)
  assert.equal(doc.media.length, 1)
  const bytes = Buffer.from(String(image.dataUrl).split(',')[1]!, 'base64')
  assert.equal(bytes.readUInt32BE(16), 1908)
  assert.equal(bytes.readUInt32BE(20), 802)
  await writeFile(resolve(shots, pose + '.png'), bytes)
  return image.sha256
}
async function reopen(browser: Browser, base: string, user: Owner, pose: string) {
  const page = await openProject(browser, base, user, pose)
  await page.getByTestId('canvas-director-director-1').click()
  await expect(page.getByTestId('director-capture')).toBeEnabled()
  await page.getByTestId('director-edit-object').selectOption('char_2')
  await expect(page.getByTestId('director-pose')).toHaveValue(pose)
  await expect(page.getByTestId('camera-aspect')).toHaveValue('1908:802')
  await page.getByTestId('director-viewport').screenshot({ path: resolve(shots, pose + '-preview.png') })
  await page.getByTestId('director-view-overview').click()
  await page.getByTestId('director-viewport').screenshot({ path: resolve(shots, pose + '-overview.png') })
}
export async function simultaneousStages(
  browser: Browser,
  { apiBase, webBase }: { apiBase: string; webBase: string },
) {
  await mkdir(shots, { recursive: true })
  const actors = await Promise.all(
    ['stand', 'wave'].map(async (pose) => {
      const user = await owner(apiBase, pose)
      const { id } = await create(user, pose, false)
      const page = await openProject(browser, webBase, user, pose)
      return { user, id, page, pose }
    }),
  )
  await Promise.all(actors.map(({ page, pose }) => frame(page, pose)))
  const digests = await Promise.all(
    actors.map(async ({ user, id, page, pose }, i) => {
      const other = actors[1 - i]!
      const denied = await fetch(other.user.base + '/' + other.id, { headers: user.headers })
      assert.ok([403, 404].includes(denied.status))
      const digest = await checkShot(user, id, pose)
      await page.context().close()
      await reopen(browser, webBase, user, pose)
      return digest
    }),
  )
  assert.notEqual(digests[0], digests[1])
}
