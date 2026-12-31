import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { archive, edge, node, picture, project, root } from './business-ic-canvas-offline.mts'
import type { CanvasProject } from '../lib/canvas-archive-types.ts'
import {
  config,
  type ConfigBoardState,
  mountConfigBoard,
  mountEntryPage,
  mountStudio,
  mountVisionBoard,
  startEntrySite,
  vision,
  type EntrySite,
  type StudioSession,
  type VisionBoardState,
} from './business-fields-ic-entry-support.mts'

let site: EntrySite
test.afterAll(async () => {
  await site.close()
})
test.beforeAll(async () => {
  site = await startEntrySite()
})

test('IC-003 配置节点仅旧稿回退，明确清空后刷新不会恢复旧正文', async ({ page }) => {
  let current: CanvasProject = {
    ...project,
    document: {
      ...project.document,
      nodes: [{ ...config, metadata: { generationMode: 'text', prompt: '仅旧稿' } }],
    },
  }
  const writes: unknown[] = []
  const state: ConfigBoardState = { current, writes }
  await mountConfigBoard(page, site, state)
  const select = () => page.getByLabel('生成节点').selectOption('target')
  await select()
  await expect(page.locator('#node-draft')).toHaveValue('仅旧稿')
  await page.locator('#node-draft').fill('')
  await page.getByRole('button', { name: '保存节点提示词' }).click()
  await expect(page.getByRole('button', { name: '保存节点提示词' })).toBeDisabled()
  await expect(page.getByLabel('生成节点')).toHaveValue('target')
  await page.reload()
  await select()
  await expect(page.locator('#node-draft')).toHaveValue('')
  await expect(page.getByRole('button', { name: '提交生成' })).toBeDisabled()
  expect(writes).toEqual([
    [
      'PUT',
      archive + '/document',
      {
        expectedVersion: 3,
        document: {
          ...project.document,
          nodes: [{ ...config, metadata: { generationMode: 'text', prompt: '' } }],
        },
      },
    ],
  ])
})

test('IC-003 保存时主动切走，迟到回执不抢回原节点，撤权不重复写入', async ({ page }) => {
  const other = { ...config, id: 'other', title: '另一个节点' }
  const state: ConfigBoardState = {
    current: { ...project, document: { ...project.document, nodes: [config, other] } },
    writes: [],
  }
  await mountConfigBoard(page, site, state)
  const selected = page.getByLabel('生成节点')
  const draft = page.locator('#node-draft')
  const save = page.getByRole('button', { name: '保存节点提示词' })
  let release!: () => void
  const blocked = new Promise<void>((resolve) => {
    release = resolve
  })
  const requests: unknown[] = []
  await page.route('**/document', async (route) => {
    const request = route.request()
    requests.push(request.postDataJSON())
    if (requests.length === 1) {
      await blocked
      return route.fallback()
    }
    return route.fulfill({ status: 403, json: { code: 'ACCESS_DENIED', message: '已撤权' } })
  })
  await selected.selectOption('target')
  await draft.fill('第一份')
  await Promise.all([page.waitForRequest('**/document'), save.click()])
  await selected.selectOption('other')
  const received = page.waitForResponse((response) => response.url().endsWith('/document'))
  release()
  await received
  await expect(selected).toHaveValue('other')
  await expect(draft).toHaveValue('旧稿 @[node:pic]')
  await draft.fill('第二份')
  await save.click()
  await expect(page.getByRole('alert')).toContainText('已撤权')
  await expect(draft).toHaveValue('第二份')
  expect(requests).toHaveLength(2)
  expect(state.writes).toHaveLength(1)
  expect(state.current.version).toBe(4)
  expect(state.current.document.nodes[1]?.metadata).toEqual(other.metadata)
})

async function editAndGenerateVision(page: import('@playwright/test').Page) {
  const select = () => page.getByLabel('生成节点').selectOption('target')
  await select()
  const field = page.locator('#node-draft')
  await expect(field).toHaveValue('旧稿 @[node:pic]')
  const edited = '请描述 @[node:pic] 的颜色'
  await field.fill(edited)
  await page.getByRole('button', { name: '保存节点提示词' }).click()
  await expect(page.getByRole('button', { name: '保存节点提示词' })).toBeDisabled()
  await expect(page.getByLabel('生成节点')).toHaveValue('target')
  await page.reload()
  await select()
  await expect(field).toHaveValue(edited)
  await page.getByLabel('图片授权项目').selectOption('p+1')
  await page.getByLabel('模型档案').selectOption('studio')
  await page.getByRole('button', { name: '提交生成' }).click()
  await expect(page.getByText(/合成的蓝色山峰/u)).toBeVisible()
  return edited
}

function expectVisionWrites(writes: unknown[][], edited: string) {
  const prompt = '请描述 图片1 的颜色'
  const metadata = { ...config.metadata, prompt: edited, composerContent: edited }
  const first = { ...project.document, nodes: [node, { ...config, metadata }], edges: [edge] }
  expect(writes[1]?.[2]).toEqual({
    purpose: 'text.generate',
    profileKey: 'studio',
    parameters: {},
    input: {
      messages: [
        { role: 'system', content: '原单系统词' },
        { role: 'user', content: prompt },
      ],
    },
    references: [picture],
    idempotencyKey: expect.stringMatching(/^ic003-[a-f0-9]{64}$/u),
  })
  const body = writes[1]?.[2]
  expect(writes).toEqual([
    ['PUT', archive + '/document', { expectedVersion: 3, document: first }],
    ['POST', vision, body],
    ['POST', vision + '/recover', body],
    ['POST', vision + '/recover', body],
    ['POST', vision + '/recover', body],
    [
      'PUT',
      archive + '/document',
      {
        expectedVersion: 4,
        document: expect.objectContaining({
          nodes: [
            ...first.nodes,
            expect.objectContaining({
              metadata: {
                prompt,
                content: '合成的蓝色山峰',
                generationInvocationId: 'order-1',
                status: 'success',
              },
            }),
          ],
        }),
      },
    ],
  ])
}

test('IC-003 编辑冲突字段并重开，看图查单和写回固定同一份正文、系统词与素材', async ({ page }, info) => {
  let current: CanvasProject = {
    ...project,
    document: { ...project.document, nodes: [node, config], edges: [edge] },
  }
  const writes: unknown[][] = []
  const state: VisionBoardState = { current, system: '原单系统词', writes }
  await mountVisionBoard(page, site, state)
  const edited = await editAndGenerateVision(page)
  state.system = '后来系统词'
  await page.reload()
  await page.getByLabel('生成节点').selectOption('target')
  await page.getByLabel('图片授权项目').selectOption('p+1')
  await page.getByLabel('模型档案').selectOption('studio')
  await expect(page.getByTestId('canvas-node-generation')).toContainText('原单系统词')
  await page.getByRole('button', { name: '提交生成' }).click()
  await expect(page.getByText(/合成的蓝色山峰/u)).toBeVisible()
  await page.getByRole('button', { name: '查询原单' }).click()
  await expect(page.getByRole('button', { name: '保存为相连节点' })).toBeEnabled()
  await page.getByTestId('canvas-node-generation').screenshot({ path: info.outputPath('vision.png') })
  await page.getByRole('button', { name: '保存为相连节点' }).click()
  await expect(page.getByLabel('生成节点').locator('option')).toHaveCount(4)
  expectVisionWrites(writes, edited)
  await page.reload()
  await expect(page.getByLabel('生成节点').locator('option')).toHaveCount(4)
  expect(writes).toHaveLength(6)
})
for (const rejectGrant of [true, false]) {
  test(
    rejectGrant
      ? 'IC-013 拒绝错版预览和过期传输，不取件、不下载'
      : 'IC-013 重开旧稿恢复成片后分别申请预览和传输授权，浏览器只下载指定版本一次',
    async ({ page }) => {
      site.transfers.length = 0
      const session: StudioSession = await mountStudio(page, site, rejectGrant)
      if (rejectGrant) {
        await expect(page.getByLabel('视频预览')).toContainText('业务服务响应异常')
        await page.getByRole('button', { name: '下载成片' }).click()
        await expect(page.locator('output')).toContainText('业务服务响应异常')
        await expect(page.locator('video')).toHaveCount(0)
        expect(session.grants).toEqual(['preview', 'transfer'])
        expect([session.unexpected, session.previews, site.transfers, session.downloads]).toEqual([
          [],
          [],
          [],
          [],
        ])
        return
      }
      await expect.poll(() => session.previews).toEqual(['GET'])
      await expect(page.locator('video')).toHaveAttribute('src', site.origin + '/preview')
      const [file] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: '下载成片' }).click(),
      ])
      expect(file.suggestedFilename()).toBe('film.mp4')

      expect(await readFile(await file.path(), 'utf8')).toBe('synthetic-v2')
      expect(session.unexpected).toEqual([])
      expect(session.grants).toEqual(['preview', 'transfer'])
      expect(session.downloads).toEqual([site.origin + '/transfer'])
      expect(site.transfers).toEqual(['GET'])
      expect(session.catalogs.sort()).toEqual(
        ['generation=video', 'purpose=speech.transcribe', 'purpose=text.generate'].map(
          (query) => root + '/models/capabilities?' + query,
        ),
      )
    },
  )
}

test('IC-002 分组 ZIP 按当前画布版本取件，排除组外素材，写权限失效不再导出', async ({ page }) => {
  // 这里验证不安全或空标题的回退。中文命名与重名去重由 ic-003-png-join.spec.mts 解包验证。
  const group = { ...node, id: 'group', type: 'group', title: '../分组', metadata: {} }
  const children = ['a', 'b', 'c'].map((id, index) => ({
    ...node,
    id,
    title: index === 1 ? '' : '../原图.jpg',
    type: index === 1 ? 'audio' : 'image',
    metadata: { storageKey: id, groupId: index === 2 ? 'other' : 'group' },
  }))
  const media = children.map(({ id, type }) => ({
    storageKey: id,
    mimeType: type === 'audio' ? 'audio/x-wav' : 'image/jpeg',
    bytes: 3,
    sha256: 'a'.repeat(64),
  }))
  const canvas = { ...project, document: { ...project.document, nodes: [group, ...children], media } }
  const calls: string[] = []
  let checks = 0
  let downloads = 0
  page.on('download', () => downloads++)
  await mountEntryPage(page, site, '/group', async (route, path) => {
    expect(route.request().method()).toBe('GET')
    if (path === archive) return route.fulfill({ json: { status: 'ok', canvas } })
    if (path === '/api/auth/get-session') return route.fulfill({ json: { user: { id: 'user' } } })
    if (path === '/api/workbench/workbenches')
      return route.fulfill({
        json: {
          status: 'ok',
          workspaces: [{ id: 'w 1', workbenches: [{ workbench: 'ic', canWrite: ++checks < 4 }] }],
        },
      })
    calls.push(path)
    const audio = path.endsWith('=b')
    return route.fulfill({ contentType: audio ? 'audio/x-wav' : 'image/jpeg', body: audio ? 'wav' : 'jpg' })
  })
  const button = page.getByRole('button', { name: '分组下载' })
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()])
  expect(file.suggestedFilename()).toBe('画布分组.zip')
  const zip = await readFile(await file.path())
  expect(zip.readUInt16LE(zip.length - 12)).toBe(2)
  let offset = 0
  for (const name of ['1.jpg', '2.wav']) {
    expect(zip.readUInt32LE(offset)).toBe(0x04034b50)
    expect(zip.readUInt32LE(offset + 18)).toBe(3)
    expect(zip.toString('utf8', offset + 30, offset + 38)).toBe(name + name.slice(2))
    offset += 38
  }
  await expect(page.getByText('已打包 2 个素材', { exact: false })).toBeVisible()
  await button.click()
  await expect(page.getByText(/账号或写入权限已变化/u)).toBeVisible()
  expect(calls).toEqual(['a', 'b', 'a', 'b'].map((id) => archive + '/media/preview?version=3&nodeId=' + id))
  expect(checks).toBe(4)
  expect(downloads).toBe(1)
})
