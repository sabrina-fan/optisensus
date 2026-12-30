import { test, type Page } from '@playwright/test'
import { freePort, startOnPort } from '../../../../tools/dev/services-harness.mts'
import {
  createTestFlowContext,
  startApiHttpTestEnvironment,
  type ApiHttpTestEnvironment,
} from '../../../api/test/support/api-http-test-env.mts'
import { createSyntheticGroup } from '../../../api/test/support/projects-http-flow.mts'
import { createCanvas } from '../../../api/test/support/canvas-http-client.mts'
import { login } from './qa-ica-browser.mts'
import { blockExternal } from './identity-web-support.mts'
import { webEntry, webDir } from './identity-fixtures.mts'
import { sanitizedEnv } from '../../../../infrastructure/database/src/index.mts'

let api: ApiHttpTestEnvironment
let origin: string
const extraEnv: Record<string, string> = {}
let web: Awaited<ReturnType<typeof startOnPort>>
export function fixtures() {
  test.beforeAll(async () => {
    const port = await freePort()
    origin = 'http://127.0.0.1:' + port
    extraEnv.OPTISENSUS_PUBLIC_WEB_URL = origin
    api = await startApiHttpTestEnvironment({
      batch: 'pngjoin',
      label: 'pngjoin',
      models: true,
      partSizeBytes: 4 * 1024 * 1024,
      extraEnv,
    })
    await startBoard(false)
  })
  test.afterAll(async () => {
    try {
      await web?.stop()
    } finally {
      await api?.stop()
    }
  })
}
export async function open(page: Page, label: string) {
  const blocked: string[] = []
  await blockExternal(page, origin, blocked)
  const ctx = createTestFlowContext(api)
  const group = await createSyntheticGroup(ctx, label, 'ic')
  const doc = await createCanvas(ctx, group, { name: '光影习作' })
  const { workspaceId: workspace, account } = group
  const user = {
    workspace,
    email: account.email,
    base: api.base + '/v1/workbench/workspaces/' + workspace + '/workbenches/ic/canvases',
    headers: { Cookie: account.cookie, 'Content-Type': 'application/json' },
  }
  await login(page, origin, account.cookie)
  await page.goto(origin + '/ic-001/canvas?workspaceId=' + workspace + '&canvasId=' + doc.id)
  return { blocked, doc, user, group, ctx, origin, sim: api.modelsSimulator! }
}

// The upload stub signs its own loopback host. Keep the strict same-origin uploader,
// then restart on the model gateway with the same isolated databases for vision.
export async function startBoard(models: boolean) {
  if (web) await web.stop()
  if (models) delete extraEnv.TC_PLATFORM_BASE_URL
  else extraEnv.TC_PLATFORM_BASE_URL = api.platform.url
  await api.restart()
  const port = Number(new URL(origin).port)
  web = await startOnPort(port, {
    args: [webEntry],
    cwd: webDir,
    label: 'IC-003 PNG',
    health: () => origin + '/api/health',
    env: (p) =>
      sanitizedEnv({
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        OPTISENSUS_WEB_PORT: String(p),
        OPTISENSUS_WEB_HOST: '127.0.0.1',
        OPTISENSUS_PUBLIC_WEB_URL: origin,
        OPTISENSUS_API_BASE_URL: api.base,
      }),
  })
}

export async function inspectTiles(page: Page) {
  const nodes = page.getByTestId('board-node')
  const images = nodes.locator('img')
  await images.nth(5).waitFor({ timeout: 25000 })
  return images.evaluateAll(async (elements) => {
    const imgs = elements as HTMLImageElement[]
    for (const img of imgs) await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 2048
    canvas.height = 128
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    let differences = 0
    const boxes = imgs.slice(2).map((img) => img.closest('article')!.getBoundingClientRect())
    for (const [i, img] of imgs.slice(2).entries()) {
      for (let y = 0; y < 2048; y += 128) {
        ctx.drawImage(imgs[1]!, i % 2 ? 2048 : 0, (i >= 2 ? 2048 : 0) + y, 2048, 128, 0, 0, 2048, 128)
        const expected = ctx.getImageData(0, 0, 2048, 128).data
        ctx.clearRect(0, 0, 2048, 128)
        ctx.drawImage(img, 0, y, 2048, 128, 0, 0, 2048, 128)
        const actual = ctx.getImageData(0, 0, 2048, 128).data
        for (let k = 0; k < actual.length; k++) if (actual[k] !== expected[k]) differences++
      }
    }
    return {
      sizes: imgs.slice(2).map((img) => [img.naturalWidth, img.naturalHeight]),
      differences,
      overlap: boxes[0]!.right > boxes[1]!.left || boxes[0]!.bottom > boxes[2]!.top,
    }
  })
}
