import { execFileSync } from 'node:child_process'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { expect, test, type Page, type Request } from '@playwright/test'
import { build } from 'vite'
import { blockExternal } from './support/identity-web-support.mts'
import { loginAndOpenLibrary, uploadStarts } from './support/cy-002-library-web-flow.mts'
import { createCy002Fixtures } from './support/cy-002-library-scenarios.mts'
import { startCy002WebServices, type Cy002WebServices } from './support/cy-002-library-web-services.mts'
import { root, webDir } from './support/identity-fixtures.mts'

const evidence = resolve(root, '.cache/folder')
async function html(page: Page, services: Cy002WebServices) {
  const outDir = join(evidence, 'html')
  await build({
    configFile: false,
    root: join(webDir, 'test/support'),
    logLevel: 'error',
    build: { outDir, rolldownOptions: { input: join(webDir, 'test/support/cy-folder-pick.html') } },
  })
  await page.route(services.webBase + '/assets/*', (route) =>
    route.fulfill({ path: join(outDir, new URL(route.request().url()).pathname) }),
  )
  await page.route('**/cy-folder-pick.html?*', (route) =>
    route.fulfill({ path: join(outDir, 'cy-folder-pick.html') }),
  )
  await page.goto(
    services.webBase +
      '/cy-folder-pick.html?workspaceId=' +
      services.workspaceId +
      '&projectId=' +
      services.projectId,
  )
}

for (const entry of ['HTML', 'React']) {
  test(entry + ' 本地搜索、预览零请求，仅拖入两项并重开', async ({ page }) => {
    const services = await startCy002WebServices()
    const fixture = await createCy002Fixtures()
    try {
      const blocked: string[] = []
      await blockExternal(page, services.webBase, blocked)
      await loginAndOpenLibrary(page, services)
      if (entry === 'HTML') await html(page, services)
      await page.waitForLoadState('networkidle')
      await reconnect(page)
      await media(fixture.folder)
      const starts = uploadStarts(services.platform)
      const requests: Request[] = []
      page.on('request', (r) => {
        if (r.url().startsWith('http')) requests.push(r)
      })
      await page.getByTestId('library-folder-input').setInputFiles(fixture.folder)
      const search = page.getByLabel('搜索本地素材')
      await search.fill('封面')
      await expect(page.locator('.cy-local img')).toHaveJSProperty('naturalWidth', 1)
      await search.clear()
      await page.getByLabel('本地素材类型').selectOption({ label: '视频' })
      await expect(page.locator('.cy-local img')).toHaveCount(0)
      const first = page.getByLabel('素材/翻书/翻页-A.mp4')
      await first.check()
      await page.getByLabel('素材/内页/B.mp4').check()
      await expect(first.locator('../..').locator('video')).toHaveJSProperty('videoWidth', 240)
      await page.screenshot({ path: join(evidence, entry + '.png'), fullPage: true })
      expect(requests.map((r) => r.url())).toEqual([])
      const drop = page.getByText('拖到这里导入项目')
      await first.locator('../..').dragTo(drop)
      await expect(page.getByText('已导入 2 项')).toBeVisible()
      expect(uploadStarts(services.platform)).toBe(starts + 2)
      verifyPosts(requests)
      await page.getByRole('button', { name: '解除连接' }).click()
      await expect(search).toHaveCount(0)
      await page.reload()
      await expect(page.getByTestId('library-item')).toHaveCount(2)
      expect(await readFile(join(fixture.folder, '说明.txt'), 'utf8')).toBe('synthetic notes')
      await recover(page, fixture.singleFile, services)
      expect(blocked).toEqual([])
    } finally {
      await services.close()
      await rm(fixture.root, { recursive: true, force: true })
    }
  })
}

async function recover(page: Page, path: string, services: Cy002WebServices) {
  const starts = uploadStarts(services.platform)
  await page.getByTestId('library-file-input').setInputFiles(path)
  await page.getByLabel('单页.mp4').check()
  await page.route('**/selection/compare', (route) => route.fulfill({ status: 403, json: {} }), { times: 1 })
  const submit = page.getByRole('button', { name: '导入所选（1）' })
  await submit.click()
  await expect(page.locator('.cy-local output')).toContainText('请重试')
  expect(uploadStarts(services.platform)).toBe(starts)
  await submit.click()
  await expect(page.locator('.cy-local output')).toContainText('已导入 1 项')
  expect(uploadStarts(services.platform)).toBe(starts + 1)
}

async function reconnect(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: async () => {
        const folder = await (
          await navigator.storage.getDirectory()
        ).getDirectoryHandle('合成', { create: true })
        await folder.getFileHandle('重扫.mp4', { create: true })
        return folder
      },
    })
    Object.defineProperty(FileSystemDirectoryHandle.prototype, 'requestPermission', {
      value: () => Promise.resolve(sessionStorage.getItem('access') ?? 'denied'),
    })
  })
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '连接文件夹' }).click()
  await expect(page.getByText('合成/重扫.mp4')).toBeVisible()
  await expect(page.getByRole('button', { name: '重新扫描' })).toBeEnabled()
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByText('合成/重扫.mp4')).toHaveCount(0)
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))
  await page.getByRole('button', { name: '重新扫描' }).click()
  await expect(page.locator('.cy-local output')).toContainText('重新授权')
  await page.evaluate(() => sessionStorage.setItem('access', 'granted'))
  await page.getByRole('button', { name: '重新授权' }).click()
  await expect(page.getByText('合成/重扫.mp4')).toBeVisible()
  await page.getByRole('button', { name: '解除连接' }).click()
  await expect(page.getByRole('button', { name: '连接文件夹' })).toBeEnabled()
  expect(requests).toEqual([])
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByRole('button', { name: '重新扫描' })).toHaveCount(0)
}

async function media(folder: string) {
  for (const path of ['翻书/翻页-A.mp4', '内页/B.mp4'])
    execFileSync(
      'ffmpeg',
      [
        '-loglevel',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        path.startsWith('翻') ? 'testsrc2=size=240x144:rate=4' : 'smptebars=size=240x144:rate=4',
        '-t',
        '1',
        '-c:v',
        'libvpx-vp9',
        join(folder, path),
      ],
      { timeout: 10000 },
    )
  const image = join(folder, '封面.png')
  await writeFile(
    image,
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
  )
}
function verifyPosts(requests: Request[]) {
  const posts = requests.filter((r) => r.method() === 'POST')
  const expected = ['素材/内页/B.mp4', '素材/翻书/翻页-A.mp4']
  expect(
    posts
      .filter((r) => r.url().endsWith('/items'))
      .map((r) => decodeURIComponent(r.headers()['x-library-path']!))
      .sort(),
  ).toEqual(expected)
  for (const r of posts.filter((r) => r.url().endsWith('/compare'))) {
    const data: unknown = r.postDataJSON()
    expect(data).toEqual({
      files: expect.arrayContaining(
        expected.map((relativePath) => expect.objectContaining({ relativePath })),
      ),
    })
    expect(data).toMatchObject({ files: [expect.anything(), expect.anything()] })
  }
}
