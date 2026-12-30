import { expect, test } from '@playwright/test'
import { project, node } from './business-ic-canvas-offline.mts'
import { nodeHost } from './ic-node-html.mts'

test('IC-NODE-MEDIA-EDIT HTML 原节点按当前版本保存，冲突保留旧引用', async ({ page }) => {
  const requests: unknown[] = []
  const saved = {
    ...project,
    version: 4,
    document: {
      ...project.document,
      nodes: [
        {
          ...node,
          metadata: {
            assetReference: { assetId: 'new', versionId: 'v2', versionLinkId: 'link', referenceId: 'ref' },
          },
        },
      ],
    },
  }
  const unexpected = await nodeHost(
    page,
    '../lib/ic/canvas/node-media-edit.ts',
    `
    <button>替换图片</button><output>v1</output>
    <script type="module">
      import {replaceNodeMedia} from '/entry.js'
      document.querySelector('button').onclick=async()=>{
        const out = document.querySelector('output')
        try {
          const next=await replaceNodeMedia({workspaceId:'w',projectId:'p',canvas:${JSON.stringify(project)},
            nodeId:'pic',source:{assetId:'new',versionId:'v2'}})
          out.textContent=next.document.nodes[0].metadata.assetReference.versionId
        } catch(e){out.textContent+=' · '+e.message}
      }
    </script>`,
    async (route) => {
      const req = route.request()
      requests.push([req.method(), new URL(req.url()).pathname, req.postDataJSON()])
      if (requests.length === 1)
        await route.fulfill({ status: 412, json: { code: 'CANVAS_VERSION_CONFLICT', message: '画布已变更' } })
      else await route.fulfill({ json: { status: 'ok', canvas: saved } })
    },
  )
  await page.getByRole('button').click()
  await expect(page.locator('output')).toContainText('v1 ·')
  await page.getByRole('button').click()
  await expect(page.locator('output')).toHaveText('v2')
  const one = [
    'POST',
    '/api/ic/canvas/w/canvases/c%2B1/node-media',
    { projectId: 'p', nodeId: 'pic', expectedVersion: 3, assetId: 'new', versionId: 'v2' },
  ]
  expect(requests).toEqual([one, one])
  expect(unexpected).toEqual([])
})

test('IC-NODE-MEDIA-EDIT React 选材、取消、撤销重做与重开使用固定视频版本', async ({ page }) => {
  const { nodePage } = await import('./ic-node-react.mts')
  await nodePage(page, async ({ movie, s, read, user, canvas }) => {
    const original = await read()
    const send = (body: object, auth = true) =>
      fetch(user.base + '/' + canvas.id + '/node-media', {
        method: 'POST',
        headers: auth ? user.headers : { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    const valid = {
      projectId: s.projectId,
      nodeId: movie.id,
      assetId: s.assetId,
      versionId: s.versionId,
      expectedVersion: canvas.version + 1,
    }
    expect((await send(valid, false)).status).toBe(401)
    expect((await send({ ...valid, versionId: 'missing' })).status).toBe(403)
    expect((await send({ ...valid, expectedVersion: canvas.version })).status).toBe(412)
    expect(await read()).toEqual(original)
    const board = page.getByTestId('board')
    const target = board.locator('[data-node="' + movie.id + '"]')
    await target.click()
    const replace = page.getByRole('button', { name: '替换视频' })
    await replace.click()
    const modal = page.getByRole('dialog', { name: '替换节点素材' })
    const pick = modal.getByLabel('选择已有素材')
    await pick.selectOption(s.assetId)
    await modal.getByRole('button', { name: '取消' }).click()
    expect((await read()).nodes[0]!.metadata.assetReference).toBeUndefined()
    await replace.click()
    await pick.selectOption(s.assetId)
    await modal.screenshot({ path: '../../.cache/ic-node/media-picker.png' })
    await modal.getByRole('button', { name: '确认替换' }).click()
    await expect(modal).not.toBeVisible()
    const saved = (await read()).nodes[0]!
    expect(saved).toMatchObject({
      id: movie.id,
      width: movie.width,
      height: movie.height,
      position: movie.position,
      metadata: {
        prompt: '慢慢推近',
        seconds: 6,
        assetReference: { assetId: s.assetId, versionId: s.versionId },
      },
    })
    await expect(target.locator('video')).toHaveCount(1)
    await board.getByRole('button', { name: '撤销', exact: true }).click()
    await expect(target.locator('video')).toHaveCount(0)
    await board.getByRole('button', { name: '重做', exact: true }).click()
    await expect(target.locator('video')).toHaveCount(1)
    await page.reload()
    await expect(target.locator('video')).toHaveCount(1)
    expect((await read()).nodes[0]).toEqual(saved)
    await board.screenshot({ path: '../../.cache/ic-node/media.png' })
  })
})

test('IC-NODE-MEDIA-EDIT React 图片上传失败保留原稿，同一弹窗重试成功只替换图片', async ({ page }) => {
  const { nodePage } = await import('./ic-node-react.mts')
  await nodePage(page, async ({ photo, read }) => {
    const board = page.getByTestId('board')
    const target = board.locator('[data-node="' + photo.id + '"]')
    const original = await read()
    const buffer = await target.screenshot()
    await target.click()
    await page.getByRole('button', { name: '替换图片', exact: true }).click()
    const modal = page.getByRole('dialog', { name: '替换节点素材' })
    await modal.getByLabel('或上传文件').setInputFiles({ name: 'sample.png', mimeType: 'image/png', buffer })
    await page.route(
      '**/assets/uploads',
      (route) =>
        route.fulfill({
          status: 503,
          json: { code: 'ASSET_UPLOAD_UNAVAILABLE', message: '上传服务暂不可用' },
        }),
      { times: 1 },
    )
    const confirm = modal.getByRole('button', { name: '确认替换' })
    await confirm.click()
    await expect(modal.getByRole('alert')).toBeVisible()
    expect(await read()).toEqual(original)
    await confirm.click()
    await expect(modal).not.toBeVisible()
    const next = await read()
    expect(next.nodes[0]).toEqual(original.nodes[0])
    expect(next.nodes[1]?.metadata.assetReference).not.toEqual(photo.metadata.assetReference)
    expect(next.nodes[1]?.metadata.generationSnapshot).toBeUndefined()
    expect(next.nodes[1]?.metadata.prompt).toBe('改稿')
    await page.reload()
    await expect
      .poll(() =>
        target
          .locator('img')
          .first()
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBeGreaterThan(1)
    expect(await read()).toEqual(next)
  })
})
