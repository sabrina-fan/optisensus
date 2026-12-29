import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { chromium, expect, type Page } from '@playwright/test'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { modelRequests, modelSubmitBody } from '../../api/test/support/script-video-http-model-helpers.mts'
import { setupImageCreationRuntime, IC007_REFS } from './support/ic-007-image-runtime.mts'
import {
  blockLocal,
  loginImageUser,
  openImageWorkbench,
  fillImageForm,
  submitImageForm,
  expectActionState,
  toggleReference,
} from './support/ic-007-image-flow.mts'
import { setupVideoRuntime } from './support/ic-008-video-runtime.mts'
import { loginOwner, selectModel, fillPrompt } from './support/ic-008-video-flow.mts'
import {
  applyCameraPrompt,
  defaultCameraControl,
  APERTURES,
  FOCAL_LENGTHS,
  CAMERA_PROFILES,
  LENS_PROFILES,
} from '../lib/camera/camera-control.ts'

// InfiniteCanvas portable canvas/[id]/page-6deea4affe1289d6.js:1、2810
// SHA256 8a203e42d06e5521346d028e218ffe0458a3883faea384c954011d0e740f4816
const defaultDirection =
  'the following parameters describe the virtual camera, lens, and exposure used to render this image — they are camera direction, NOT objects to add inside the frame, do not add any physical camera, lens, tripod, viewfinder, or photography equipment into the image, shot on Panavision DXL2 with Panavision DXL color science, large-format Monstro 8K VV sensor, signature organic highlight rolloff, rich filmic texture, premium modern cinema look, ARRI Signature Prime lens, large-format coverage, creamy organic bokeh, gentle contrast, smooth highlight rolloff, soft flattering flares, 50mm standard/normal perspective, close to natural human eye perspective, neutral spatial compression, flattering portrait framing, shot at f/4, moderate depth of field, gentle falloff, clean background blur without over-smoothing, keep the subjects, scene, and action unchanged — apply these as optical and sensor characteristics only, [camera body: Panavision DXL2 · lens: ARRI Signature Prime · focal: 50mm · aperture: f/4]'

test('IC-004 空主体只发送完整默认镜头描述', () => {
  assert.equal(applyCameraPrompt('', { ...defaultCameraControl(), enabled: true }), defaultDirection)
})

// 按便携版菜单顺序，静态逐项展开原版 8 × 8 × 11 × 10 组空主体产品文案，每条以 LF 结束。
test('IC-004 全部 7040 组镜头附词与便携版 UTF-8 指纹相同', () => {
  const digest = createHash('sha256')
  for (const camera of CAMERA_PROFILES) {
    for (const lens of LENS_PROFILES) {
      for (const focalLength of FOCAL_LENGTHS) {
        for (const aperture of APERTURES) {
          const control = { enabled: true, camera: camera.id, lens: lens.id, focalLength, aperture }
          digest.update(applyCameraPrompt('', control)).update('\n')
        }
      }
    }
  }
  assert.equal(digest.digest('hex'), 'fc171068df59ddb117f3047140787a45573e7616f0e28a1b997389a84b7a49d2')
})

type Runtime = Awaited<ReturnType<typeof setupImageCreationRuntime | typeof setupVideoRuntime>>
function setupProfile(runtime: Runtime, kind: 'image' | 'video') {
  const simulator = runtime.services.modelSimulator
  seedLProfile(simulator, runtime.namespace, {
    profileKey: 'ic-camera',
    modelId: kind === 'image' ? 'vendor-l-ic-image-v1' : 'vendor-l-video-ic-v1',
    purpose: 'media.generate',
    capabilities: ['generation.' + kind],
    parameters: { prompt: { type: 'string', required: true, minLength: 1, maxLength: 2048 } },
    generation: {
      kinds: [kind],
      resolutions: [],
      aspectRatios: ['16:9', '2:1'],
      maxCount: 1,
      referenceRoles: ['reference'],
      maxReferences: 2,
      workflows: [],
    },
  })
  return (count: number, expected: string) => {
    const calls = modelRequests(simulator, 'media.generate')
    assert.equal(calls.length, count)
    const body = modelSubmitBody(calls[count - 1]!)
    const hash = createHash('sha256').update(expected, 'utf8').digest('hex')
    const actual = (body.parameters as Record<string, string>).prompt
    assert.ok(typeof actual === 'string')
    if (actual !== expected) {
      let offset = 0
      while (actual[offset] === expected[offset]) offset++
      assert.fail(
        '预期 SHA256 ' +
          hash +
          ' 首个差异位置 ' +
          offset +
          ' 实际 SHA256 ' +
          createHash('sha256').update(actual).digest('hex'),
      )
    }
    assert.deepEqual(body.parameters, { prompt: expected })
    console.info(kind, count, hash)
    return body.input
  }
}

// portable 2715-dba4c6c757e2ec5c.js:1 模块 61009，图像 API 无系统词、关闭 codexCli。
// SHA256 dffd82141a022f407d6b668565de62470ae39825d10f860a54a89698ab1d0a1a
const textPanorama =
  '这是文字生成720度球形全景任务。结合用户文字和所有参考图，参考图只用于主体、材质、色彩、构图线索和风格，最终必须生成完整全景环境。先生成符合目标全景几何的底图，之后会进入全景查看器归一化处理。最终图片必须是等距柱状投影的完整球形全景图，比例2比1，宽度是高度的2倍，只输出一张连续画面，适合作为 3D 导演台环境球内壁贴图。水平视角覆盖完整360度，垂直视角覆盖从天空或天花板到地面或地板的完整180度，观看者位于场景中心，可以向上、向下、向左、向右完整环视整个环境，地平线必须位于画面垂直中心附近，左右边缘必须自然无缝衔接，不要普通横幅照片、不要21比9电影宽银幕截图、不要鱼眼圆形边框、不要多图拼接、不要文字、水印、边框或明显接缝, 最终图像必须适合导入 3D 导演台或全景查看器，作为包裹场景的环境球内壁或水平环绕背景使用, 画面中不要出现摄影师、相机、镜头、三脚架、头显或任何拍摄设备, 不要分屏拼贴，不要多宫格，不要画中画，不要插入小图，只保留一个连续环境, 不要水印，不要文字，不要界面元素，不要边框，不要明显拼接线或接缝, 除非用户另有说明，保持真实摄影质感、电影级光影和自然空间纵深, '
const imagePanorama =
  '这是图生720度球形全景任务。如果参考图已经是全景环境图，请保留它的场景主体并只修正为全景查看器可用的几何结构；如果参考图不是全景比例，请把它作为场景参考，生成四周缺失的环境内容，不要简单拉伸原图。最终图片必须是等距柱状投影的完整球形全景图，比例2比1，宽度是高度的2倍，只输出一张连续画面，适合作为 3D 导演台环境球内壁贴图。水平视角覆盖完整360度，垂直视角覆盖从天空或天花板到地面或地板的完整180度，观看者位于场景中心，可以向上、向下、向左、向右完整环视整个环境，地平线必须位于画面垂直中心附近，左右边缘必须自然无缝衔接，不要普通横幅照片、不要21比9电影宽银幕截图、不要鱼眼圆形边框、不要多图拼接、不要文字、水印、边框或明显接缝, 最终图像必须适合导入 3D 导演台或全景查看器，作为包裹场景的环境球内壁或水平环绕背景使用, 画面中不要出现摄影师、相机、镜头、三脚架、头显或任何拍摄设备, 不要分屏拼贴，不要多宫格，不要画中画，不要插入小图，只保留一个连续环境, 不要水印，不要文字，不要界面元素，不要边框，不要明显拼接线或接缝, 除非用户另有说明，保持真实摄影质感、电影级光影和自然空间纵深, '

const subject = '海岸  "蓝"\\光，\n{{userPrompt}}'
const raw = ' \t' + subject + '  \n'
const shots = new URL('../../../.cache/camera33/', import.meta.url)

async function verifyPanoramas(page: Page, verify: ReturnType<typeof setupProfile>) {
  await page.getByLabel('720度球形全景').check({ timeout: 5000 })
  await submitImageForm(page)
  await expectActionState(page, 'success')
  assert.deepEqual(verify(2, textPanorama + subject), {
    generation: { kind: 'image', aspectRatio: '2:1', count: 1, references: [] },
  })
  await page.screenshot({ path: fileURLToPath(new URL('panorama-text.png', shots)), fullPage: true })
  await toggleReference(page, IC007_REFS.a.assetId)
  await page.getByTestId('image-prompt-input').fill(' \n\t ')
  await submitImageForm(page)
  await expectActionState(page, 'success')
  const input = verify(3, imagePanorama)
  assert.deepEqual(input, {
    generation: {
      kind: 'image',
      aspectRatio: '2:1',
      count: 1,
      references: [
        {
          role: 'reference',
          sample: {
            assetVersionId: IC007_REFS.a.versionId,
            digest: IC007_REFS.a.digest,
            mediaType: 'image/png',
          },
        },
      ],
    },
  })
  await page.screenshot({ path: fileURLToPath(new URL('panorama.png', shots)), fullPage: true })
}

test('IC-004 图片表单提交的完整镜头词到达模型网关', { timeout: 120000 }, async (t) => {
  const runtime = await setupImageCreationRuntime()
  t.after(() => runtime.close())
  const verify = setupProfile(runtime, 'image')
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  await fillImageForm(page, { prompt: raw, profileKey: 'ic-camera' })
  await page.getByLabel('启用镜头附词').check({ timeout: 5000 })
  await page.getByTestId('image-prompt-input').fill('长'.repeat(2048 - defaultDirection.length - 1))
  await submitImageForm(page)
  await expectActionState(page, 'blocked', 'IMAGE_PROMPT_INVALID')
  assert.equal(modelRequests(runtime.services.modelSimulator, 'media.generate').length, 0)
  await page.getByTestId('image-prompt-input').fill(raw)
  await submitImageForm(page)
  await expectActionState(page, 'success')
  assert.deepEqual(verify(1, subject + ', ' + defaultDirection), {
    generation: { kind: 'image', aspectRatio: '16:9', count: 1, references: [] },
  })
  await page.screenshot({ path: fileURLToPath(new URL('image.png', shots)), fullPage: true })
  await page
    .getByTestId('image-prompt-input')
    .locator('..')
    .screenshot({ path: fileURLToPath(new URL('camera.png', shots)) })
  await verifyPanoramas(page, verify)
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByLabel('720度球形全景')).toBeChecked()
  await expect(page.getByTestId('image-task-prompt')).toHaveJSProperty('textContent', imagePanorama)
  await page.getByLabel('720度球形全景').uncheck()
  await expect(page.getByLabel('启用镜头附词')).toBeChecked()
  await expect(page.getByTestId('image-aspect-ratio-select')).toHaveValue('16:9')
  await page.getByLabel('启用镜头附词').uncheck()
  await page.getByTestId('image-prompt-input').fill(raw)
  await submitImageForm(page)
  await expectActionState(page, 'success')
  verify(4, subject)
  assert.deepEqual(blocked, [])
})

const videoDirection =
  'the following parameters describe the virtual camera, lens, and exposure used to render this image — they are camera direction, NOT objects to add inside the frame, do not add any physical camera, lens, tripod, viewfinder, or photography equipment into the image, shot on Sony FX6, Sony Venice-derived color science, full-frame cinema sensor, clean low-light performance, documentary-friendly modern look, Cooke S7/i lens, legendary "Cooke Look", warm color bias, gentle contrast, soft rounded bokeh, classic flattering skin rendering, 14mm ultra-wide-angle perspective, strong spatial depth, pronounced edge distortion, immersive wide coverage, shot wide open at f/1.2, extremely shallow depth of field, strong creamy bokeh, razor-thin focus plane, dreamy background separation, keep the subjects, scene, and action unchanged — apply these as optical and sensor characteristics only, [camera body: Sony FX6 · lens: Cooke S7/i · focal: 14mm · aperture: f/1.2]'

test('IC-004 视频选用非默认机身、镜头、焦距和光圈，网关收到完整附词', { timeout: 120000 }, async (t) => {
  const runtime = await setupVideoRuntime()
  t.after(() => runtime.close())
  const verify = setupProfile(runtime, 'video')
  const amount = { currency: 'CNY' as const, amount: '0.000080' }
  runtime.services.modelSimulator.setModelCost({
    profileKey: 'ic-camera',
    priceVersion: 'test-video-price-v1',
    estimatedCny: amount,
    calculatedCny: amount,
    chargedCny: amount,
  })
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
  await loginOwner(page, runtime)
  await selectModel(page, 'ic-camera')
  await expect(page.getByTestId('video-aspect-ratio-none')).toBeVisible()
  await expect(page.getByTestId('video-aspect-ratio')).toHaveCount(0)
  await fillPrompt(page, raw)
  await page.getByLabel('启用镜头附词').check({ timeout: 5000 })
  await page.getByRole('combobox', { name: '机身' }).selectOption('sony_fx6')
  await page.getByRole('combobox', { name: '镜头' }).selectOption('cooke_s7i')
  await page.getByRole('combobox', { name: '焦距' }).selectOption('14')
  await page.getByRole('combobox', { name: '光圈' }).selectOption('1.2')
  await fillPrompt(page, '长'.repeat(2048 - videoDirection.length - 1))
  await page.getByTestId('video-submit').click()
  await expect(page.getByTestId('video-form-error')).toBeVisible()
  assert.equal(modelRequests(runtime.services.modelSimulator, 'media.generate').length, 0)
  await fillPrompt(page, raw)
  await page.getByTestId('video-submit').click()
  await expect(page.getByTestId('video-cost-confirm')).toContainText('渠道报价 ¥0.00008')
  await page.getByRole('button', { name: '确认生成', exact: true }).click()
  await expect(page.getByTestId('video-task-status')).toHaveAttribute('data-status', 'succeeded', {
    timeout: 15000,
  })
  assert.deepEqual(verify(1, subject + ', ' + videoDirection), {
    generation: { kind: 'video', count: 1, references: [] },
  })
  await page.screenshot({ path: fileURLToPath(new URL('video.png', shots)), fullPage: true })
  await page.getByLabel('启用镜头附词').uncheck()
  await page.getByTestId('video-submit').click()
  await expect(page.getByTestId('video-cost-confirm')).toContainText('渠道报价 ¥0.00008')
  await page.getByRole('button', { name: '确认生成', exact: true }).click()
  await expect(page.getByTestId('video-task-status')).toHaveCount(2)
  await expect(page.locator('[data-testid="video-task-status"][data-status="succeeded"]')).toHaveCount(2)
  verify(2, subject)
  assert.deepEqual(runtime.services.blocked, [])
})
