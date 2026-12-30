import { expect, test, type Page } from '@playwright/test'
import { build } from 'vite'
import { resolve } from 'node:path'
import type { CanvasMediaSummary } from '../../lib/canvas-archive-types.ts'

async function serveModules(page: Page, origin: string) {
  const output = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: {
          viewer: resolve('app/ic-001/canvas/panorama-immersive.ts'),
          ic: resolve('lib/business-api/ic.ts'),
        },
        formats: ['es'],
        fileName: (_, name) => name + '.js',
        cssFileName: 'viewer',
      },
    },
  })
  for (const bundle of Array.isArray(output) ? output : [output]) {
    if (!('output' in bundle)) continue
    for (const item of bundle.output) {
      await page.route(origin + '/' + item.fileName, (route) =>
        route.fulfill(
          item.type === 'chunk'
            ? { contentType: 'text/javascript', body: item.code }
            : { contentType: 'text/css', body: Buffer.from(item.source) },
        ),
      )
    }
  }
}

export async function verifyPanoramaHtml(board: Page, src: string, file: CanvasMediaSummary) {
  const page = await board.context().newPage()
  const origin = new URL(board.url()).origin
  await serveModules(page, origin)
  const url = origin + '/panorama.html'
  await page.route(url, (route) =>
    route.fulfill({
      headers: { 'Permissions-Policy': 'fullscreen=()' },
      contentType: 'text/html',
      body: '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/viewer.css"><button>沉浸式查看</button>',
    }),
  )
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/api/')) requests.push(request.method() + ' ' + request.url())
  })
  await page.goto(url)
  await page.evaluate(
    async ({ src, file, client, viewer }) => {
      const { canvasMedia } = (await import(client)) as typeof import('../../lib/business-api/ic.ts')
      const { openPanorama } = (await import(
        viewer
      )) as typeof import('../../app/ic-001/canvas/panorama-immersive.ts')
      const blob = await canvasMedia.archivedImage(src, file, new AbortController().signal)
      const image = await createImageBitmap(blob)
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      image.close()
      const data = context.getImageData(0, 0, canvas.width, canvas.height)
      const button = document.querySelector('button')!
      button.onclick = () => {
        openPanorama(data, { yaw: 0, pitch: 0, fov: 60 }, (view) => {
          button.textContent = String(view.yaw)
        })
      }
    },
    { src, file, client: '/ic.js', viewer: '/viewer.js' },
  )
  await page.getByText('沉浸式查看').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.mouse.move(720, 500)
  await page.mouse.down()
  await page.mouse.move(1120, 630)
  await page.mouse.up()
  await page.screenshot({ path: test.info().outputPath('html.png') })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button')).toHaveText(/^-[0-9]/u)
  expect(requests).toEqual(['GET ' + origin + src])
  await page.close()
}
