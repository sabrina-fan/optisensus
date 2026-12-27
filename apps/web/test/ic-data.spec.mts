import { expect, test, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { bundleFixture, bundleItem, pixel } from '../../api/test/support/bundle-fixtures.mts'
import { harnessAdminSession } from '../../api/test/support/platform-admin-http.mts'
import { parseImportArchive } from '../../api/src/imports/index.ts'
import { login, withAssistant } from './support/qa-ica-browser.mts'

function sample(files: ReturnType<typeof bundleFixture>) {
  const asset = files.asset(pixel, 'file-0')
  const shape = { position: { x: 0, y: 0 }, width: 320, height: 220 }
  const project = {
    id: 'lesson-a',
    title: '跟练分组',
    nodes: [
      { ...shape, type: 'group', id: 'g', title: '分组' },
      {
        ...shape,
        type: 'image',
        id: 'i',
        title: '参考图',
        metadata: { storageKey: 'image:cover', groupId: 'g' },
      },
      { ...shape, type: 'video', id: 'v', title: '待生成', metadata: { prompt: '日出' } },
    ],
    connections: [{ id: 'line', fromNodeId: 'i', toNodeId: 'v' }],
  }
  const file = {
    storageKey: 'image:cover',
    path: 'files/cover.png',
    mimeType: 'image/png',
    bytes: pixel.length,
    sha256: asset.sha256,
  }
  return files.release(
    [
      {
        ...bundleItem('lesson', [asset]),
        kind: 'ic-canvas',
        title: project.title,
        payload: { timeSource: 'copy', project, files: [file] },
      },
      { ...bundleItem('pair'), kind: 'ic-depth', title: '深度合成', payload: { canvasKey: 'lesson' } },
      { ...bundleItem('lost'), kind: 'ic-canvas', title: '缺件合成', payload: { project, files: [file] } },
    ],
    2,
    undefined,
    'tutorial',
  )
}
async function copy(page: Page, origin: string, name: string) {
  await page.goto(origin + '/ic-001/canvas')
  await expect(page.getByTestId('canvas-empty')).toBeVisible()
  await page.getByText('随包创作资料', { exact: true }).click({ timeout: 5000 })
  await page.getByRole('button', { name: '缺件合成' }).click()
  await page.getByRole('button', { name: '复制到我的画布' }).click()
  await expect(page.getByText(/画布或媒体缺失/)).toBeVisible()
  await expect(page.getByTestId('canvas-empty')).toBeVisible()
  await page.getByRole('button', { name: '深度合成' }).click()
  await page.getByRole('button', { name: '查看对应画布' }).click({ timeout: 5000 })
  await expect(page.getByRole('heading', { name: '跟练分组' })).toBeVisible()
  await expect(page.getByText('3 个节点 · 1 条连线 · 1 份媒体')).toBeVisible()
  await page.locator('#ic-data').screenshot({ path: test.info().outputPath(name + '-before.png') })
  await page.getByRole('button', { name: '复制到我的画布' }).click()
  await expect(page.getByTestId('canvas-group-members')).toHaveText('i')
  await expect(page.getByTestId('canvas-edge-count')).toHaveText('1')
  await page.getByTestId('canvas-name-input').fill(name)
  await page.getByTestId('canvas-rename-button').click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
  await page.reload()
  await page.getByTestId('canvas-item').filter({ hasText: name }).click()
  await expect(page.getByTestId('canvas-name-input')).toHaveValue(name)
  const event = page.waitForEvent('download')
  await page.getByTestId('archive-export-button').click()
  const path = await (await event).path()
  const out = parseImportArchive(await readFile(path), { workbench: 'ic', fileName: 'canvas.zip' })
  expect(out.report.ready).toBe(true)
  expect(out.projects[0]?.snapshot).toMatchObject({
    title: name,
    nodes: expect.arrayContaining([
      expect.objectContaining({ id: 'v', metadata: expect.objectContaining({ prompt: '日出' }) }),
    ]),
  })
  expect(out.projects[0]?.archiveFiles?.map((x) => x.sha256)).toEqual([
    createHash('sha256').update(pixel).digest('hex'),
  ])
}
test('IC-DATA 两人从同一只读教程复制、修改、重开及导出', async ({ page }, info) => {
  const files = bundleFixture()
  try {
    const release = sample(files)
    await withAssistant(
      page,
      async (h, origin) => {
        const admin = await harnessAdminSession({
          base: h.base,
          space: h.space,
          request: h.context().client.request,
        })
        await login(page, origin, admin.cookie)
        await page.goto(origin + '/admin/bundles')
        await page.getByLabel('批次摘要', { exact: true }).fill(release)
        for (const name of ['预检', '发布', '确认发布'])
          await page.getByRole('button', { name, exact: true }).click()
        await expect(page.getByRole('status')).toContainText('已发布')
        await page.getByLabel('批次摘要', { exact: true }).fill(release)
        for (const name of ['预检', '发布', '确认发布'])
          await page.getByRole('button', { name, exact: true }).click()
        await expect(page.getByRole('status')).toContainText('未重复写入')
        for (const label of ['first', 'second']) {
          const { group } = await h.scenario(label)
          await login(page, origin, group.account.cookie)
          await copy(page, origin, '独立-' + label)
          await page.screenshot({ path: info.outputPath(label + '.png'), fullPage: true })
        }
        await login(page, origin, admin.cookie)
        await page.goto(origin + '/admin/bundles')
        await page.getByRole('button', { name: '查看详情' }).first().click()
        for (const name of ['撤回', '确认撤回']) await page.getByRole('button', { name, exact: true }).click()
        await expect(page.getByRole('status')).toHaveText('已撤回')
        for (const label of ['first', 'second']) {
          const { group } = await h.scenario(label)
          await login(page, origin, group.account.cookie)
          await page.goto(origin + '/ic-001/canvas')
          await page.getByText('随包创作资料', { exact: true }).click()
          await expect(page.getByText('暂无已发布资料')).toBeVisible()
          await expect(page.getByTestId('canvas-item')).toHaveCount(1)
          await expect(page.getByTestId('canvas-name-input')).toHaveValue('独立-' + label)
          const download = page.waitForEvent('download')
          await page.getByTestId('archive-export-button').click()
          const parsed = parseImportArchive(await readFile(await (await download).path()), {
            workbench: 'ic',
            fileName: 'after.zip',
          })
          expect(parsed.report.ready).toBe(true)
          expect(parsed.projects[0]?.archiveFiles?.[0]?.sha256).toBe(
            createHash('sha256').update(pixel).digest('hex'),
          )
        }
      },
      { OPTISENSUS_BUNDLE_ROOT: files.root },
    )
  } finally {
    files.close()
  }
})

test('IC-DATA 文案与多页场景可进入原编辑器，不触发渲染', async ({ page }, info) => {
  const files = bundleFixture()
  try {
    const release = draftSamples(files)
    await withAssistant(
      page,
      async (h, origin) => {
        const admin = await harnessAdminSession({
          base: h.base,
          space: h.space,
          request: h.context().client.request,
        })
        const { group, project } = await h.scenario('draft')
        await login(page, origin, admin.cookie)
        await page.goto(origin + '/admin/bundles')
        await page.getByLabel('批次摘要', { exact: true }).fill(release)
        for (const name of ['预检', '发布', '确认发布'])
          await page.getByRole('button', { name, exact: true }).click()
        await expect(page.getByRole('status')).toContainText('已发布')
        await login(page, origin, group.account.cookie)
        const posts: string[] = []
        page.on('request', (req) => {
          if (req.method() === 'POST') posts.push(new URL(req.url()).pathname)
        })
        for (const title of ['两页晨报', '文案实练']) {
          await page.goto(origin + '/ic-001/canvas')
          await page.getByText('随包创作资料', { exact: true }).click()
          await page.getByRole('button', { name: title, exact: true }).click()
          await page.getByLabel('目标项目').selectOption({ value: project.id }, { timeout: 5000 })
          await page.getByRole('button', { name: '创建可编辑副本' }).click()
          await expect(page.getByText('已创建 · ' + title)).toBeVisible()
          await page.screenshot({ path: info.outputPath(title + '.png') })
          await page.getByRole('link', { name: '进入编辑器' }).click()
          await expect(page.getByText(title, { exact: false }).first()).toBeVisible()
          await page.getByRole('link', { name: '浏览随包创作资料' }).click({ timeout: 5000 })
          await expect(page.getByRole('button', { name: title, exact: true })).toBeVisible()
        }
        expect(posts.map((p) => p.split('/').at(-1))).toEqual(['projects', 'script-videos'])
      },
      { OPTISENSUS_BUNDLE_ROOT: files.root },
    )
  } finally {
    files.close()
  }
})

function draftSamples(files: ReturnType<typeof bundleFixture>) {
  return files.release([
    {
      ...bundleItem('post'),
      title: '两页晨报',
      kind: 'ic-pages',
      payload: {
        documents: {
          'canvas.json': {
            ratio: '4:5',
            script: '清晨',
            scenes: ['日出', '晚霞'].map((heading) => ({
              heading,
              body: '合成正文',
              seconds: 4,
              narration: '',
            })),
          },
        },
      },
    },
    {
      ...bundleItem('script'),
      title: '文案实练',
      kind: 'ic-script',
      payload: { scripts: [{ text: '小猫在清晨醒来', ratio: '9:16', seconds: 12 }] },
    },
  ])
}
