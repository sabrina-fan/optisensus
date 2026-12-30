import { expect, test } from '@playwright/test'
import { nodeHost } from './ic-node-html.mts'

test('IC-NODE-WRITEBACK HTML 重开仅恢复，按回执顺序显示成功版本并提示冲突', async ({ page }) => {
  const calls: unknown[] = []
  const extra = await nodeHost(
    page,
    '../lib/ic/canvas/node-writeback.ts',
    `
    <h1>连线生成</h1><output></output>
    <script type="module">
      import {nodeOrder} from '/entry.js'
      const {results,errors}=await nodeOrder('w','c',{action:'resume'})
      document.querySelector('output').textContent=[...results.map(row=>row.output),...errors].join(' · ')
    </script>`,
    async (route) => {
      const req = route.request()
      calls.push([req.method(), new URL(req.url()).pathname, req.postDataJSON()])
      await route.fulfill({
        json: {
          status: 'ok',
          results: [
            {
              id: 'job',
              status: 'succeeded',
              version: 4,
              outputs: [
                { assetId: 'a', versionId: 'v2' },
                { assetId: 'b', versionId: 'v1' },
              ],
            },
          ],
          errors: ['来源节点冲突'],
        },
      })
    },
  )
  await expect(page.locator('output')).toHaveText('v2、v1 · 来源节点冲突')
  expect(calls).toEqual([['POST', '/api/ic/canvas/w/canvases/c/node-orders', { action: 'resume' }]])
  expect(extra).toEqual([])
})

test('IC-NODE-WRITEBACK React 重新打开画布自动查单，无生成副作用', async ({ page }) => {
  const { nodePage } = await import('./ic-node-react.mts')
  const calls: unknown[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/node-orders') || req.url().endsWith('/generate')) calls.push(req.postDataJSON())
  })
  await nodePage(page, async (scene) => {
    await expect.poll(() => calls.length).toBeGreaterThan(0)
    const before = calls.length
    await page.reload()
    await expect.poll(() => calls.length).toBeGreaterThan(before)
    for (const request of calls) expect(request).toEqual({ action: 'resume' })
    expect((await scene.read()).nodes).toHaveLength(2)
    await page
      .getByTestId('canvas-node-generation')
      .screenshot({ path: '../../.cache/ic-node/writeback.png' })
  })
})

test('IC-NODE-WRITEBACK HTML 登记后关闭，正式画布重开核对同一次语音及可播放版本', async ({
  page,
  context,
}) => {
  const { voiceScene } = await import('../../api/test/support/ic-node-speech.mts')
  const { freePort, startOnPort } = await import('../../../tools/dev/services-harness.mts')
  const { webDir, webEntry } = await import('./support/identity-fixtures.mts')
  const { blockExternal } = await import('./support/identity-web-support.mts')
  const { login } = await import('./support/qa-ica-browser.mts')
  const port = await freePort()
  const origin = 'http://127.0.0.1:' + port
  const scene = await voiceScene(origin)
  let web: Awaited<ReturnType<typeof startOnPort>> | undefined
  try {
    const { h, sc, versionId, calls } = scene
    const { workspaceId, account } = sc.group
    const html = await context.newPage()
    const job = await reserveVoice(html, scene)
    await html.close()
    const blocked: string[] = []
    await blockExternal(page, origin, blocked)
    web = await startOnPort(port, {
      args: [webEntry],
      cwd: webDir,
      label: 'IC-NODE 语音重开',
      health: () => origin + '/api/health',
      env: () => ({
        ...process.env,
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        OPTISENSUS_WEB_PORT: String(port),
        OPTISENSUS_WEB_HOST: '127.0.0.1',
        OPTISENSUS_API_BASE_URL: h.base,
        OPTISENSUS_PUBLIC_WEB_URL: origin,
      }),
    })
    await login(page, origin, account.cookie)
    await page.goto(origin + '/ic-001/canvas?workspaceId=' + workspaceId + '&canvasId=' + job.id)
    const board = page.getByTestId('board')
    const player = board.getByRole('article', { name: '音频结果 1' }).locator('audio')
    await expect(player).toBeVisible({ timeout: 18000 })
    await expect.poll(() => player.evaluate((el: HTMLAudioElement) => el.duration)).toBeCloseTo(2.5, 1)
    const read = () => h.request(job.path, { method: 'GET', cookie: account.cookie })
    const result = await read()
    expect(result.text).toContain(job.task)
    expect(result.text).toContain(versionId)
    await board.screenshot({ path: '../../.cache/ic-node/writeback-result.png' })
    await page.reload()
    await expect(player).toBeVisible()
    expect((await read()).body).toEqual(result.body)
    expect(calls).toEqual(['POST /v1/speech/syntheses', 'POST /v1/speech/syntheses/lookup'])
    expect(blocked).toEqual([])
  } finally {
    await web?.stop()
    await scene.close()
  }
})

async function reserveVoice(
  page: import('@playwright/test').Page,
  scene: Awaited<ReturnType<typeof import('../../api/test/support/ic-node-speech.mts').voiceScene>>,
) {
  const { createNode } = await import('../app/ic-001/canvas/board-model.ts')
  const { synthesisApi, synthesisBody, synthesisOf } =
    await import('../../api/test/support/mp-006-test-support.mts')
  const { h, sc, project } = scene
  const {
    workspaceId,
    account: { cookie },
  } = sc.group
  const base = '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic/canvases'
  const prompt = '清晨的海岸，第一束阳光落在帆船上。'
  const source = createNode('config', { x: 24, y: 170 })
  const document = {
    ...scene.document,
    nodes: [{ ...source, title: '海边的清晨', metadata: { generationMode: 'audio', prompt } }],
  }
  const created = await h.request(base, { method: 'POST', cookie, body: { name: '晨光旁白', document } })
  expect(created.status, created.text).toBe(201)
  const {
    canvas: { id, version },
  } = created.body as { canvas: { id: string; version: number } }
  const path = base + '/' + id
  const parameters = synthesisBody('node-voice-html', { text: prompt, rate: 1.25 })
  const input = { ...voiceInput(source.id, version, project.id), prompt, parameters }
  const unexpected = await nodeHost(
    page,
    '../lib/ic/canvas/node-writeback.ts',
    `
    <h1>晨光旁白</h1><p>${prompt}</p><output></output><script type="module">
    import {nodeOrder} from '/entry.js'
    await nodeOrder('${workspaceId}','${id}',${JSON.stringify(input)})
    document.querySelector('output').textContent='已登记语音任务'
    </script>`,
    async (route) => {
      const req = route.request()
      expect(new URL(req.url()).pathname).toBe(
        '/api/ic/canvas/' + workspaceId + '/canvases/' + id + '/node-orders',
      )
      const response = await h.request(path + '/node-orders', {
        method: 'POST',
        cookie,
        body: req.postDataJSON(),
      })
      await route.fulfill({ status: response.status, json: response.body })
    },
  )
  await expect(page.locator('output')).toHaveText('已登记语音任务')
  expect(unexpected).toEqual([])
  const task = synthesisOf(
    await synthesisApi(h, sc, '', { method: 'POST', body: parameters }),
    202,
  ).synthesisId
  await page.screenshot({ path: '../../.cache/ic-node/writeback-html.png' })
  return { id, path, task }
}

function voiceInput(nodeId: string, sourceVersion: number, projectId: string) {
  return { action: 'reserve', nodeId, sourceVersion, kind: 'audio', projectId }
}
