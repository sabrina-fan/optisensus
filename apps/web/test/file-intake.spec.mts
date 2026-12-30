import { createHash } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { bundle, context, serve } from './business-host-support.mts'

const base = 'http://127.0.0.1/api/workbench/workspaces/w/workbenches/cy/projects/p/assets'
const png = {
  name: '月光.png',
  mimeType: 'image/png',
  buffer: Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'),
}
const invalid = { name: '脚本.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('unsupported') }
async function openControl(page: Page, kind: 'ic' | 'cy' | 'jm' = 'cy') {
  const state = await serve(page, await bundle(['host', 'shared']))
  state.canWrite = true
  await page.setContent(`<!doctype html><div id="intake"></div>
    <script type="module">
    import { bindBusinessHost } from './host.js'
    import * as shared from './shared.js'
    const scope = ${JSON.stringify(context(kind, true))}
    const root = document.querySelector('#intake')
    let dispose
    bindBusinessHost({...scope,clear:()=>dispose?.(),onLoss:()=>root.textContent='访问已变化'})
    dispose = shared.fileIntake.mountFileIntake(root,{workspaceId:'w',workbench:scope.detail.workbench,projectId:'p'},()=>{})
    </script>`)
  await expect(page.getByRole('button', { name: '选择文件' })).toBeVisible({ timeout: 3000 })
  return state
}

test('SH-FILE-INTAKE HTML 混选逐项拒绝，重试仅针对中断项，切号清空', async ({ page }) => {
  const state = await openControl(page)
  const calls: string[] = []
  await page.route(base + '/uploads', (route) => {
    calls.push(route.request().postData() ?? '')
    return route.fulfill({ status: 503, json: { message: '存储暂不可用' } })
  })
  const pick = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '选择文件' }).click()
  await (await pick).setFiles([invalid, png])
  await expect(page.getByText(/不支持/)).toBeVisible()
  await expect(page.getByText(/存储暂不可用/)).toBeVisible()
  expect(calls).toHaveLength(1)
  expect(calls[0]).toContain(png.name)
  await page.getByRole('button', { name: '重试上传' }).click()
  await expect(page.getByText('存储暂不可用')).toBeVisible()
  expect(calls).toHaveLength(2)
  state.id = 'other'
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('访问已变化')).toBeVisible()
  await expect(page.getByText(png.name)).toHaveCount(0)
  expect(state.blocked).toEqual([])
})

async function transfer(page: Page, action: 'drop' | 'paste', type: string, text = '') {
  await page.getByRole('group', { name: '上传到当前项目' }).evaluate(
    (zone, input) => {
      const data = new DataTransfer()
      if (input.text) data.setData('text/plain', input.text)
      if (input.type)
        data.items.add(
          new File(['synthetic'], input.type === 'audio/wav' ? '雨声.wav' : '清晨.png', { type: input.type }),
        )
      const event =
        input.action === 'paste'
          ? new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
          : new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true })
      zone.dispatchEvent(event)
    },
    { action, type, text },
  )
}

test('SH-FILE-INTAKE HTML 拖入音频与粘贴图片，忽略普通文字、节点令牌及音频粘贴', async ({ page }) => {
  const state = await openControl(page)
  const calls: string[] = []
  await page.route(base + '/uploads', (route) => {
    calls.push(route.request().postData() ?? '')
    return route.fulfill({ status: 415, json: { message: '文件格式校验未通过' } })
  })
  await transfer(page, 'paste', '', '一段文字')
  await transfer(page, 'paste', 'image/png', 'cbc_' + 'a'.repeat(43))
  await transfer(page, 'paste', 'audio/wav')
  await expect(page.getByRole('listitem')).toHaveCount(0)
  await transfer(page, 'drop', 'audio/wav')
  await transfer(page, 'paste', 'image/png')
  await expect(page.getByText('文件格式校验未通过')).toHaveCount(2)
  expect(calls).toEqual([expect.stringContaining('雨声.wav'), expect.stringContaining('清晨.png')])
  expect(state.blocked).toEqual([])
})

const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
function uploadView(parts: number[], ready: boolean) {
  const uploadedParts = parts.map((partNumber) => ({
    partNumber,
    byteSize: 8,
    sha256: hash(png.buffer.subarray((partNumber - 1) * 8, partNumber * 8)),
  }))
  return {
    status: 'ok',
    upload: {
      uploadId: 'u1',
      fileName: png.name,
      contentType: png.mimeType,
      byteSize: 16,
      partSizeBytes: 8,
      partCount: 2,
      uploadedParts,
      status: ready ? 'ready' : 'pending',
      ...(ready
        ? { versionId: 'v1' }
        : {
            uploadGrant: {
              method: 'PUT',
              url: 'http://127.0.0.1/upload',
              expiresAt: new Date(Date.now() + 60000).toISOString(),
            },
          }),
    },
  }
}

function completion(versionId: string) {
  return {
    status: 'ok',
    asset: { id: 'a1', projectId: 'p', status: 'active' },
    version: { versionId, byteSize: 16, contentType: png.mimeType, sha256: hash(png.buffer) },
    reference: { assetId: 'a1', projectId: 'p', versionId, state: 'active' },
  }
}

test('SH-FILE-INTAKE 分片中断仅补缺片，完成丢回执先查原单，拒绝错版回读', async ({ page }) => {
  const state = await openControl(page)
  const parts: number[] = []
  let creates = 0,
    queries = 0,
    completed = 0
  await page.route(base + '/uploads**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/uploads')) {
      creates++
      return route.fulfill({ json: uploadView([], false) })
    }
    if (path.endsWith('/complete')) {
      completed++
      if (completed === 1) return route.abort()
      return route.fulfill({ json: completion(completed === 2 ? 'wrong' : 'v1') })
    }
    if (path.endsWith('/u1')) queries++
    return route.fulfill({ json: uploadView([...new Set(parts)], completed > 0) })
  })
  await page.route('http://127.0.0.1/upload?*', async (route) => {
    const part = Number(new URL(route.request().url()).searchParams.get('partNumber'))
    if (part === 2) await expect(page.getByRole('progressbar')).toHaveJSProperty('value', 1)
    if (part === 2 && parts.length === 1 && queries === 0) return route.abort()
    parts.push(part)
    return route.fulfill({ status: 200 })
  })
  await page.locator('input[type=file]').setInputFiles(png)
  for (const reason of [/分片上传中断/, /上传中断/, /尚未确认/]) {
    await expect(page.getByText(reason)).toBeVisible()
    await expect(page.getByText('已保存到项目')).toHaveCount(0)
    await page.getByRole('button', { name: '重试上传' }).click()
  }
  await expect(page.getByText('已保存到项目')).toBeVisible()
  expect({ parts, creates, queries, completed }).toEqual({
    parts: [1, 2],
    creates: 1,
    queries: 3,
    completed: 3,
  })
  expect(state.blocked).toEqual([])
})

test('SH-FILE-INTAKE 点击上传区后接收粘贴，切号使未完成授权失效', async ({ page }) => {
  const state = await openControl(page)
  const zone = page.getByRole('group', { name: '上传到当前项目' })
  await zone.getByText('上传到当前项目').click()
  await expect(zone).toBeFocused()
  let sent = 0
  await page.route(base + '/uploads', async (route) => {
    state.id = 'other'
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByText('访问已变化')).toBeVisible()
    await route.fulfill({ json: uploadView([], false) }).catch(() => {})
  })
  await page.route('http://127.0.0.1/upload?*', (route) => {
    sent++
    return route.abort()
  })
  await page.locator('input[type=file]').setInputFiles([png, png])
  await expect(page.getByText('访问已变化')).toBeVisible()
  expect(sent).toBe(0)
  expect(state.blocked).toEqual([])
})

test('SH-FILE-INTAKE 项目成功后显式入库，失败单独重试且固定版本和请求号', async ({ page }) => {
  const state = await openControl(page)
  let uploads = 0
  await page.route(base + '/uploads**', (route) => {
    uploads++
    return route.fulfill({
      json: route.request().url().endsWith('/complete') ? completion('v1') : uploadView([1, 2], true),
    })
  })
  const requests: unknown[] = []
  await page.route('http://127.0.0.1/api/workbench/workspaces/w/workbenches/cy/asset-catalog**', (route) => {
    requests.push(route.request().postDataJSON())
    return route.fulfill({ status: 403, json: { message: '个人库写入被拒绝' } })
  })
  await page.locator('input[type=file]').setInputFiles(png)
  await expect(page.getByText('已保存到项目')).toBeVisible()
  expect(requests).toHaveLength(0)
  await expect(page.getByRole('button', { name: '加入个人库' })).toBeVisible()
  await page.getByRole('button', { name: '加入个人库' }).click()
  await expect(page.getByText(/已保存到项目.*个人库写入被拒绝/)).toBeVisible()
  await page.getByRole('button', { name: '重试入库' }).click()
  await expect(page.getByText(/个人库写入被拒绝/)).toBeVisible()
  expect(requests).toHaveLength(2)
  expect(requests[0]).toMatchObject({
    assetId: 'a1',
    version: 'v1',
    projectId: 'p',
    title: png.name,
    requestId: expect.any(String),
  })
  expect(requests[1]).toEqual(requests[0])
  expect(uploads).toBe(2)
  expect(state.blocked).toEqual([])
})

for (const kind of ['ic', 'jm'] as const) {
  test('SH-FILE-INTAKE ' + kind + ' 选择器按当前工作台上传并在撤权后清空', async ({ page }) => {
    const state = await openControl(page, kind)
    const path = base.replace('/cy/', '/' + kind + '/') + '/uploads'
    await page.route(path + '**', (route) =>
      route.fulfill({ json: route.request().url() === path ? uploadView([1, 2], true) : completion('v1') }),
    )
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: '选择文件' }).click()
    await (await chooser).setFiles(png)
    await expect(page.getByText('已保存到项目')).toBeVisible()
    state.revoked = true
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByText('访问已变化')).toBeVisible()
    await expect(page.getByRole('button', { name: '加入个人库' })).toHaveCount(0)
    expect(state.blocked).toEqual([])
  })
}
