import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Browser, type Locator, type Page } from '@playwright/test'
import { cameraBasis, projectPoint } from '../../app/ic-005/director-lab/math.ts'
import type { DirectorProject } from '../../app/ic-005/director-lab/model.ts'
import { cameraTarget } from '../../app/ic-005/director-lab/camera-target.ts'
import { root } from './identity-fixtures.mts'
import { create, owner } from './ic-005-services.mts'
import { openProject } from './ic-005-migration.mts'
import { parseDirectorProject } from '../../app/ic-005/director-lab/validation.ts'
import { asRecord, parseCanvas } from '../../lib/canvas-archive-wire.ts'

const evidence = resolve(root, '.cache/dir-view')
const cameraFields = [
  'camera-position-x',
  'camera-position-y',
  'camera-position-z',
  'camera-rotation-x',
  'camera-rotation-y',
  'camera-fov',
]
type User = Awaited<ReturnType<typeof owner>>

async function number(page: Page, id: string): Promise<number> {
  return Number(await page.getByTestId(id).inputValue())
}

async function readNumbers(page: Page): Promise<number[]> {
  return Promise.all(cameraFields.map((id) => number(page, id)))
}

async function savedProject(user: User, id: string) {
  const response = await fetch(user.base + '/' + id, { headers: user.headers })
  assert.equal(response.status, 200)
  const canvas = parseCanvas(asRecord(await response.json())?.canvas)
  assert.ok(canvas)
  const project = parseDirectorProject(canvas.document.nodes[0]?.metadata.directorProject)
  return { version: canvas.version, project }
}

async function assertTargetControls(page: Page) {
  const by = (id: string) => page.getByTestId(id)
  await expect(by('camera-rotation-x')).toBeDisabled()
  await expect(by('camera-rotation-y')).toBeDisabled()
  await expect(by('camera-rotation-z')).toBeEnabled()
  await expect(by('camera-fov')).toBeEnabled()
  await by('camera-rotation-z').fill('12')
  await by('camera-fov').fill('60')
  await expect(by('camera-target')).toHaveValue('char_2')
  const before = await readNumbers(page)
  await by('camera-target').selectOption('')
  await expect(by('camera-rotation-x')).toBeEnabled()
  assert.deepEqual(await readNumbers(page), before)
  await by('camera-target').selectOption('char_2')
  await expect(by('camera-rotation-x')).toBeDisabled()
  assert.deepEqual(await readNumbers(page), before)
}

async function dragView(page: Page, canvas: Locator, dx: number, dy: number, pan = false) {
  const box = await canvas.boundingBox()
  assert.ok(box)
  if (pan) await page.keyboard.down('Shift')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy)
  await page.mouse.up()
  if (pan) await page.keyboard.up('Shift')
}

async function assertInteractions(page: Page, canvas: Locator) {
  const before = await number(page, 'camera-rotation-y')
  await dragView(page, canvas, 36, 12)
  await expect.poll(() => number(page, 'camera-rotation-y')).not.toBe(before)
  await expect(page.getByTestId('camera-target')).toHaveValue('char_2')
  const moved = await number(page, 'camera-position-x')
  await dragView(page, canvas, 30, 0, true)
  await expect.poll(() => number(page, 'camera-position-x')).not.toBe(moved)
  await expect(page.getByTestId('camera-target')).toHaveValue('char_2')
  const wheelBefore = await number(page, 'camera-position-z')
  await canvas.hover()
  await page.mouse.wheel(0, -100)
  await expect.poll(() => number(page, 'camera-position-z')).not.toBe(wheelBefore)
  const outsidePrevented = await page.evaluate(() => {
    const event = new WheelEvent('wheel', { deltaY: 80, bubbles: true, cancelable: true })
    return !document.querySelector('[data-testid="director-camera-panel"]')!.dispatchEvent(event)
  })
  assert.equal(outsidePrevented, false)
}

async function assertPresets(page: Page) {
  const by = (id: string) => page.getByTestId(id)
  await by('director-camera-cam_1').click()
  await by('camera-target').selectOption('char_1')
  const cam1 = await readNumbers(page)
  await by('director-camera-cam_2').click()
  const canvas = by('director-stage-canvas')
  const specs: string[] = []
  const frames: string[] = []
  for (const preset of ['side', 'top', 'front', 'far']) {
    const prior = await canvas.getAttribute('data-render-key')
    await by('camera-preset-' + preset).click()
    await expect(by('camera-target')).toHaveValue('')
    await expect(canvas).not.toHaveAttribute('data-render-key', prior ?? '')
    specs.push(await by('camera-spec').innerText())
    frames.push((await canvas.screenshot()).toString('base64'))
  }
  assert.equal(new Set(specs).size, 4)
  assert.equal(new Set(frames).size, 4)
  await by('director-camera-cam_1').click()
  assert.deepEqual(await readNumbers(page), cam1)
  await by('director-camera-cam_2').click()
  await by('camera-preset-far').click()
  await by('camera-reset').click()
  await expect(by('camera-fov')).toHaveValue('45')
  await by('director-camera-cam_1').click()
  assert.deepEqual(await readNumbers(page), cam1)
  await by('director-camera-cam_2').click()
  await by('camera-target').selectOption('char_2')
  await by('director-edit-object').selectOption('char_2')
  await by('director-position-x').fill('-0.5')
  await expect(by('camera-target')).toHaveValue('char_2')
}

function assertBound(project: DirectorProject) {
  assert.equal(project.cameras[0]?.targetObjectId, 'char_1')
  assert.equal(project.cameras[1]?.targetObjectId, 'char_2')
  for (const camera of project.cameras) {
    const point = projectPoint(cameraTarget(project, camera)!, cameraBasis(camera), 100, 100)
    assert.ok(Math.abs(point.x - 50) < 1e-4 && Math.abs(point.y - 50) < 1e-4)
  }
}

async function reopenView(browser: Browser, webBase: string, user: User, spec: string) {
  const reopened = await openProject(browser, webBase, user, 'dir-view')
  await reopened.getByTestId('canvas-director-director-1').click()
  await expect(reopened.getByTestId('director-capture')).toBeEnabled()
  await reopened.getByTestId('director-camera-cam_2').click()
  await expect(reopened.getByTestId('camera-target')).toHaveValue('char_2')
  assert.equal(await reopened.getByTestId('camera-spec').innerText(), spec)
  await reopened.screenshot({ path: resolve(evidence, 'ic-dir-view-reopen.png'), fullPage: true })
  await reopened.context().close()
}

export async function verifyView(
  browser: Browser,
  { apiBase, webBase }: { apiBase: string; webBase: string },
) {
  await mkdir(evidence, { recursive: true })
  const user = await owner(apiBase, 'dir-view-owner')
  const prior = await create(user, 'dir-view', false)
  const page = await openProject(browser, webBase, user, 'dir-view')
  const by = (id: string) => page.getByTestId(id)
  await by('canvas-director-new').click()
  await expect(by('director-capture')).toBeEnabled()
  await by('director-add-character').click()
  await by('director-edit-object').selectOption('char_2')
  await by('director-position-x').fill('-1.25')
  await by('director-add-camera').click()
  await by('camera-target').selectOption('char_2')
  await assertTargetControls(page)
  const canvas = by('director-stage-canvas')
  await assertInteractions(page, canvas)
  await assertPresets(page)
  const spec = await by('camera-spec').innerText()
  await page.getByRole('button', { name: '保存工程与机位' }).click()
  await expect(by('director-capture-status')).toContainText('已保存')
  assertBound((await savedProject(user, prior.id)).project)
  assert.ok((await canvas.screenshot()).length > 1000)
  await page.screenshot({ path: resolve(evidence, 'ic-dir-view.png'), fullPage: true })
  await page.context().close()
  await reopenView(browser, webBase, user, spec)
}
