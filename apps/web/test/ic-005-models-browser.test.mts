import { fbx, materialPixels } from './support/ic-005-color-panels.mts'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { expect, type Page } from '@playwright/test'
import { installDirectorLab } from './support/ic-005-director-lab-runner.mts'

const active = installDirectorLab()
const evidence = resolve(import.meta.dirname, '../../../.cache/ic-005-models')

async function openStage(page: Page) {
  await page.setViewportSize({ width: 1440, height: 1460 })
  await expect(page.getByTestId('director-lab')).toHaveAttribute('data-hydrated', 'true')
  await page.getByTestId('director-open').click()
  await expect(page.getByTestId('director-stage')).toHaveAttribute('data-ready', 'true')
}
test('IC-005 本地 FBX 分材质、场景编辑、截图和原字节重绑', { timeout: 60000 }, async () => {
  const { page, context, blocked } = await active().openPage()
  try {
    await openStage(page)
    const file = page.getByTestId('director-local-file')
    const input = { name: 'panels.FBX', mimeType: 'application/octet-stream', buffer: fbx }
    await file.setInputFiles(input)
    await expect(page.getByTestId('director-load-status')).toHaveAttribute('data-state', 'ok')
    await expect(file).toHaveAttribute('accept', /\.fbx/)
    await expect(page.getByTestId('director-asset-asset_local_1')).toHaveAttribute(
      'data-sha256',
      createHash('sha256').update(fbx).digest('hex'),
    )
    await page.getByTestId('director-edit-object').selectOption('model_1')
    await page.getByTestId('director-position-x').fill('1.1')
    await page.getByTestId('director-rotation-y').fill('20')
    const pixels = await materialPixels(page, 'director-stage-canvas')
    assert.ok(pixels.red > 300 && pixels.green > 300, JSON.stringify(pixels))
    await page.getByTestId('director-stage').screenshot({ path: resolve(evidence, 'materials.png') })
    await page.getByTestId('director-capture').click()
    await expect(page.getByTestId('director-capture-status')).toHaveAttribute('data-state', 'ok')
    await page.getByTestId('director-close').click()
    const shot = await materialPixels(page, 'graph-image-director-shot-1')
    assert.ok(shot.red > 300 && shot.green > 300)
    await page.reload()
    await openStage(page)
    await expect(page.getByTestId('director-capture')).toBeDisabled()
    await file.setInputFiles({ ...input, buffer: Buffer.concat([fbx, Buffer.from('\n')]) })
    await expect(page.getByTestId('director-load-status')).toContainText('摘要与保存版本不一致')
    await file.setInputFiles(input)
    await expect(page.getByTestId('director-load-status')).toContainText('已重新导入')
    await page.getByTestId('director-edit-object').selectOption('model_1')
    await expect(page.getByTestId('director-rotation-y')).toHaveValue('20')
    await expect(page.getByTestId('director-stage')).toHaveAttribute('data-objects', '2')
    await file.setInputFiles({ ...input, name: 'fake.glb' })
    await expect(page.getByTestId('director-load-status')).toHaveAttribute('data-state', 'error')
    await expect(page.getByTestId('director-capture')).toBeDisabled()
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('IC-005 内置合成人偶独立摆姿、改色并恢复取景', { timeout: 45000 }, async () => {
  const { page, context, blocked } = await active().openPage()
  try {
    await openStage(page)
    await expect(page.getByTestId('director-pose')).toBeVisible()
    await page.getByTestId('director-add-character').click()
    await page.getByTestId('director-edit-object').selectOption('char_1')
    const pose = page.getByTestId('director-pose')
    await pose.selectOption('stand')
    await page.getByTestId('director-object-color').fill('#ff0000')
    await expect(page.getByTestId('director-capture')).toBeEnabled()
    const standing = await materialPixels(page, 'director-stage-canvas')
    assert.ok(standing.red > 200)
    await pose.selectOption('t')
    await expect(page.getByTestId('director-capture')).toBeEnabled()
    const raised = await materialPixels(page, 'director-stage-canvas')
    assert.notEqual(standing.red, raised.red)
    await page.getByTestId('director-edit-object').selectOption('char_2')
    await expect(pose).toHaveValue('fixture')
    await expect(page.getByTestId('director-body')).toBeVisible()
    await page.getByTestId('director-body').selectOption('broad')
    await pose.selectOption('walk')
    await page.getByTestId('director-position-x').fill('1.45')
    await expect(page.getByTestId('director-capture')).toBeEnabled()
    await page.getByTestId('director-stage').screenshot({ path: resolve(evidence, 'pose.png') })
    await page.getByTestId('director-capture').click()
    await expect(page.getByTestId('director-capture-status')).toHaveAttribute('data-state', 'ok')
    await page.reload()
    await openStage(page)
    await expect(pose).toHaveValue('t')
    await page.getByTestId('director-edit-object').selectOption('char_2')
    await expect(page.getByTestId('director-body')).toHaveValue('broad')
    await expect(pose).toHaveValue('walk')
    await page.getByTestId('director-edit-object').selectOption('char_1')
    await expect(page.getByTestId('director-object-color')).toHaveValue('#ff0000')
    await page.getByTestId('director-close').click()
    const shot = await materialPixels(page, 'graph-image-director-shot-1')
    assert.ok(shot.red > 200)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('IC-005 OBJ 顶点色与原色恢复，外部材质不外联', { timeout: 40000 }, async () => {
  const { page, context, blocked } = await active().openPage()
  try {
    await openStage(page)
    const obj = Buffer.from(`mtllib https://example.invalid/never.mtl
v 0 0 0 1 0 0
v 1 0 0 1 0 0
v 0 1 0 1 0 0
v 1 0 0 0 1 0
v 1 1 0 0 1 0
v 0 1 0 0 1 0
f 1 2 3
f 4 5 6`)
    await page
      .getByTestId('director-local-file')
      .setInputFiles({ name: 'color.obj', mimeType: 'model/obj', buffer: obj })
    await expect(page.getByTestId('director-load-status')).toContainText('缺少材质库')
    await page
      .getByTestId('director-local-file')
      .setInputFiles({ name: 'color.obj', mimeType: 'model/obj', buffer: obj.subarray(obj.indexOf(10) + 1) })
    await expect(page.getByTestId('director-load-status')).toHaveAttribute('data-state', 'ok')

    const original = await materialPixels(page, 'director-stage-canvas')
    assert.ok(original.red > 300 && original.green > 300, JSON.stringify(original))
    await page.getByTestId('director-edit-object').selectOption('model_1')
    await page.getByTestId('director-object-color').fill('#5555ff')
    assert.equal((await materialPixels(page, 'director-stage-canvas')).green, 0)
    await page.getByRole('button', { name: '恢复模型原色' }).click()
    assert.deepEqual(await materialPixels(page, 'director-stage-canvas'), original)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

// Synthetic FBX 7400 binary: one uncompressed three-vertex mesh, model and OO links.
const binary = Buffer.from(
  'S2F5ZGFyYSBGQlggQmluYXJ5ICAAGgDoHAAATQEAAAAAAAAAAAAAB09iamVjdHMPAQAAAwAAABwAAAAIR2VvbWV0cnlMAQAAAAAAAABTBQAAAFBhbmVsUwQAAABNZXNoygAAAAEAAABVAAAACFZlcnRpY2VzZAkAAAAAAAAASAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPA/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA8D8AAAAAAAAAAAIBAAABAAAAGQAAABJQb2x5Z29uVmVydGV4SW5kZXhpAwAAAAAAAAAMAAAAAAAAAAEAAAD9////AAAAAAAAAAAAAAAAAEABAAADAAAAHwAAAAVNb2RlbEwCAAAAAAAAAFMIAAAAVHJpYW5nbGVTBAAAAE1lc2gAAAAAAAAAAAAAAAAAwAEAAAAAAAAAAAAAC0Nvbm5lY3Rpb25zjAEAAAMAAAAZAAAAAUNTAgAAAE9PTAEAAAAAAAAATAIAAAAAAAAAswEAAAMAAAAZAAAAAUNTAgAAAE9PTAIAAAAAAAAATAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
  'base64',
)
test('IC-005 二进制 FBX 原字节摘要、截断拒绝和场景保护', { timeout: 45000 }, async () => {
  const { page, context, blocked } = await active().openPage()
  try {
    await openStage(page)
    const file = page.getByTestId('director-local-file')
    const input = { name: 'triangle.fbx', mimeType: 'application/octet-stream', buffer: binary }
    await file.setInputFiles(input)
    await expect(page.getByTestId('director-load-status')).toHaveAttribute('data-state', 'ok')
    await expect(page.getByTestId('director-asset-asset_local_1')).toHaveAttribute(
      'data-sha256',
      createHash('sha256').update(binary).digest('hex'),
    )
    await file.setInputFiles({ ...input, buffer: binary.subarray(0, 42) })
    await expect(page.getByTestId('director-load-status')).toHaveAttribute('data-state', 'error')
    await expect(page.getByTestId('director-stage')).toHaveAttribute('data-objects', '2')
    await expect(page.getByTestId('director-capture')).toBeDisabled()
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('IC-005 同一人偶连续切换已核实的姿势，不创建多余对象或堆积素材', { timeout: 45000 }, async () => {
  const { page, context, blocked } = await active().openPage()
  try {
    await openStage(page)
    const pose = page.getByTestId('director-pose')
    const shapes = new Set<string>()
    for (const label of [
      '站立',
      'T 型',
      '行走',
      '跑步',
      '坐姿',
      '蹲下',
      '单膝跪',
      '双膝跪',
      '叉腰',
      '倚靠',
      '鞠躬',
      '思考',
      '格斗',
      '踢球',
      '投掷',
      '推进',
      '招手',
      '伸手',
      '抱臂',
      '看手机',
    ]) {
      await expect(pose.getByRole('option', { name: label, exact: true })).toHaveCount(1)
      await pose.selectOption({ label })
      await expect(page.getByTestId('director-capture')).toBeEnabled()
      const key = await page.getByTestId('director-stage-canvas').evaluate(async (el) => {
        const png = (el as HTMLCanvasElement).toDataURL()
        return Array.from(
          new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(png))),
        ).join(',')
      })
      shapes.add(key)
    }
    assert.equal(shapes.size, 20)
    await expect(page.getByTestId('director-stage')).toHaveAttribute('data-objects', '1')
    await expect(page.getByTestId('director-stage')).toHaveAttribute('data-assets', '2')
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

const filesAt = (...names: string[]) =>
  names.map((n) => resolve(import.meta.dirname, '../public/ic-005/fixtures', n))
async function verifyDownload(page: Page) {
  const pending = page.waitForEvent('download', { timeout: 10000 })
  await page.getByRole('link', { name: '下载 PNG' }).first().click()
  const download = await pending
  const png = await readFile(await download.path())
  assert.equal(png.readUInt32BE(16), 1280)
  assert.equal(png.readUInt32BE(20), 720)
  await expect(page.getByTestId('graph-node-director-shot-1')).toHaveAttribute(
    'data-sha256',
    createHash('sha256').update(png).digest('hex'),
  )
}
test('贴图、批量机位、下载与来源在重开后可核验', { timeout: 80000 }, async () => {
  const lab = active()
  const { page, context, blocked } = await lab.openPage()
  try {
    await openStage(page)
    const input = page.getByTestId('director-local-file')
    const obj = filesAt('textured-synth.obj', 'textured-synth.mtl', 'synth-checker.png')
    await input.setInputFiles(obj.slice(0, 2))
    await expect(page.getByTestId('director-load-failure')).toContainText('缺少纹理')
    await expect(page.getByTestId('director-capture')).toBeDisabled()
    await input.setInputFiles(obj)
    await expect(page.getByTestId('director-asset-asset_local_1')).toHaveAttribute('data-status', 'ready')
    const pixels = await materialPixels(page, 'director-stage-canvas')
    assert.ok(pixels.red > 300 && pixels.green > 300, JSON.stringify(pixels))
    await input.setInputFiles(filesAt('character-synth.fbx', 'synth-checker.png'))
    await expect(page.getByTestId('director-asset-asset_local_2')).toHaveAttribute('data-status', 'ready')
    const both = await materialPixels(page, 'director-stage-canvas')
    assert.ok(both.red > pixels.red + 300 && both.green > pixels.green + 300, JSON.stringify(both))
    await page.getByTestId('director-add-camera').click()
    await page.getByTestId('camera-aspect').selectOption('1:1')
    await page.getByTestId('director-add-camera').click()
    const all = page.getByLabel('全选机位')
    await all.uncheck()
    const batch = page.getByRole('button', { name: /批量截图/ })
    await expect(batch).toBeDisabled()
    await all.check()
    await page.getByLabel('选择机位 2').uncheck()
    await page.getByTestId('director-camera-cam_1').click()
    await batch.click()
    await expect(page.getByTestId('graph-summary')).toHaveAttribute('data-shots', '2')
    await expect(page.getByTestId('graph-summary')).toHaveAttribute('data-edges', '2')
    await expect(page.getByTestId('graph-node-director-shot-1')).toHaveAttribute('data-camera-id', 'cam_1')
    await expect(page.getByTestId('graph-node-director-shot-2')).toHaveAttribute('data-camera-id', 'cam_3')
    await expect(page.getByTestId('graph-node-director-shot-2')).toHaveAttribute('data-width', '1024')
    const shot = await materialPixels(page, 'graph-image-director-shot-1')
    assert.ok(shot.red > 600 && shot.green > 600)
    await page.getByTestId('director-stage').screenshot({ path: lab.screenshotPath('batch.png') })
    await page.getByTestId('director-close').click()
    await verifyDownload(page)
    await page.screenshot({ path: lab.screenshotPath('batch-nodes.png'), fullPage: true })
    await page.reload()
    await openStage(page)
    await expect(page.getByLabel('选择机位 2')).not.toBeChecked()
    await expect(page.getByTestId('graph-summary')).toHaveAttribute('data-shots', '2')
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

async function normalLighting(normal: string) {
  const { page, context, blocked } = await active().openPage()
  try {
    await openStage(page)
    const source = await readFile(filesAt('textured-synth.obj')[0]!, 'utf8')
    await page.getByTestId('director-local-file').setInputFiles([
      {
        name: 'panel.obj',
        mimeType: 'model/obj',
        buffer: Buffer.from(source.replace('vn 0 0 1', 'vn ' + normal)),
      },
      {
        name: 'textured-synth.mtl',
        mimeType: 'text/plain',
        buffer: Buffer.from('newmtl Paint\nKd 0.7 0 0\n'),
      },
    ])
    await expect(page.getByTestId('director-asset-asset_local_1')).toHaveAttribute('data-status', 'ready')
    await page.getByTestId('director-capture').click()
    await expect(page.getByTestId('director-capture-status')).toHaveAttribute('data-state', 'ok')
    const red = await page.getByTestId('graph-image-director-shot-1').evaluate(async (element) => {
      if (!(element instanceof HTMLImageElement)) throw new Error('截图缺失')
      await element.decode()
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(element, 820, 420, 10, 10, 0, 0, 10, 10)
      return Array.from(ctx.getImageData(0, 0, 1, 1).data)
    })
    assert.deepEqual(blocked, [])
    assert.ok(red[0]! > 65 && red[1]! < 40 && red[2]! < 40, JSON.stringify(red))
    return red[0]!
  } finally {
    await context.close()
  }
}
test('相同几何和 Kd 红色的 OBJ 只翻转法线时，输出 PNG 受光强度变化', async () => {
  const lit = await normalLighting('0 0 1')
  const dark = await normalLighting('0 0 -1')
  assert.ok(lit > dark + 20, JSON.stringify({ lit, dark }))
})
