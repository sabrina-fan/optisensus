import { expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ffmpegPathForTests } from '../../../api/test/support/hypit-fixtures.mts'
import {
  fileBytes,
  makeWav,
  readZipEntries,
  seedPlatformVersion,
} from '../../../api/test/support/popost-fixtures.mts'
import { IC014_EVIDENCE_DIR, type PopostRuntime } from './ic-014-popost-runtime.mts'
import {
  fetchPopostGrant,
  waitPopostActionDone,
  renderPopostThroughUi,
  requestPopostGrant,
} from './ic-014-popost-ui.mts'

const colors = ['red', 'lime', 'blue']
export const script = '晨雾｜灯塔亮起\n正午｜白帆靠岸\n暮色｜渔火归来'
export const headings = ['晨雾', '正午', '暮色']
export const order = [1, 0, 2]

function ffmpeg(args: string[]) {
  return execFileSync(ffmpegPathForTests(), ['-loglevel', 'error', ...args, 'pipe:1'], { timeout: 15000 })
}

export function seedScenes(runtime: PopostRuntime) {
  return colors.map((color, i) => {
    const visualVersionId = 'av_scene_' + color
    const audioVersionId = 'av_sound_' + color
    seedPlatformVersion(runtime.services.assets, runtime.namespace, {
      versionId: visualVersionId,
      contentType: 'image/png',
      fileName: color + '.png',
      bytes: ffmpeg([
        '-f',
        'lavfi',
        '-i',
        'color=c=' + color + ':s=180x320',
        '-frames:v',
        '1',
        '-f',
        'image2pipe',
        '-c:v',
        'png',
      ]),
    })
    seedPlatformVersion(runtime.services.assets, runtime.namespace, {
      versionId: audioVersionId,
      contentType: 'audio/wav',
      fileName: color + '.wav',
      bytes: makeWav({ seconds: 0.65, frequency: 330 * (i + 1) }),
    })
    return { visualVersionId, audioVersionId, seconds: i + 1, narration: '旁白' + (i + 1) }
  })
}

function dominant(rgb: number[]) {
  expect(Math.max(...rgb)).toBeGreaterThan(160)
  return rgb.indexOf(Math.max(...rgb))
}

async function checkPreview(page: Page) {
  const preview = page.getByTestId('popost-preview-button')
  const request = page.waitForRequest((r) => r.url().endsWith('/previews'))
  await preview.dblclick()
  await request
  await expect(page.getByRole('button', { name: '重新拆分' })).toBeDisabled()
  await expect(page.getByRole('button', { name: '后移', exact: true })).toBeDisabled()
  await waitPopostActionDone(page, '生成预览')
  const image = page.getByTestId('popost-preview-image')
  await expect(image).toBeVisible()
  const samples = await image.evaluate((el: HTMLImageElement) => {
    const canvas = document.createElement('canvas')
    canvas.width = el.naturalWidth
    canvas.height = el.naturalHeight
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(el, 0, 0)
    return [144, 400, 656].map((x) => Array.from(ctx.getImageData(x, 135, 1, 1).data.slice(0, 3)))
  })
  expect(samples.map(dominant)).toEqual(order)
  await image.screenshot({ path: join(IC014_EVIDENCE_DIR, 'preview.png') })
}

export async function verifyOutput(page: Page, media: ReturnType<typeof seedScenes>) {
  await checkPreview(page)
  const id = await renderPopostThroughUi(page)
  const zip = readZipEntries(await fetchPopostGrant(await requestPopostGrant(page, id)))
  const manifest: unknown = JSON.parse(fileBytes(zip, 'manifest.json').toString())
  expect(manifest).toMatchObject({
    scenes: order.map((i) => {
      const source = media[i]!
      return {
        heading: headings[i],
        frames: source.seconds * 30,
        narration: source.narration,
        visual: { versionId: source.visualVersionId },
        audio: { sourceVersionId: source.audioVersionId },
      }
    }),
  })
  const movie = join(IC014_EVIDENCE_DIR, 'movie.mp4')
  writeFileSync(movie, fileBytes(zip, 'movie.mp4'))
  const samples = [1, 2.5, 4.5].map((t) =>
    Array.from(
      ffmpeg([
        '-ss',
        String(t),
        '-i',
        movie,
        '-frames:v',
        '1',
        '-vf',
        'crop=4:4:20:20,scale=1:1',
        '-pix_fmt',
        'rgb24',
        '-f',
        'rawvideo',
      ]),
    ),
  )
  console.log('成片采样', samples)
  expect(samples.map(dominant)).toEqual(order)
}
