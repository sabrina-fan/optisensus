import { walks, walking } from './support/qa-jmscenes-walk.mts'
import assert from 'node:assert/strict'
import { before, after, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { tourBase } from './support/jm-010-generation-api-checks.mts'
import { currentTask, type GenerationBase } from './support/jm-010-generation-fixtures.mts'
import { taskSettings } from './support/jm-007-tour-http-assert.mts'
import { applyLibrary, taskOf } from './support/jm-http-flow.mts'
import { createTourTask, readCatalog, saveTour } from './support/jm-007-tour-http-flow.mts'
import { uploadJmReference } from './support/jm-010-generation-jm008-helpers.mts'
import { syntheticPng } from './support/jm-008-reference-http-flow.mts'
import { checkRequest } from './support/qa-jmscenes-request.mts'
import { areas } from './support/qa-jmscenes-areas.mts'
import { words } from './support/qa-jmscenes-tour-words.mts'
import { tourPrompt, details, products, type Area, type Product } from './support/qa-jmscenes-tour.mts'

let env: ApiHttpTestEnvironment
before(async () => {
  env = await startApiHttpTestEnvironment({ batch: 'jm', label: '区域带看', media: true, models: true })
})
after(async () => env?.stop())

test('JM-007 v20 默认值、商品和区域目录', async () => {
  const base = await tourBase(env, 'scene-catalog')
  const response = await readCatalog({ ...base, simulator: base.models })
  assert.equal(response.status, 200)
  const { catalog } = response.body as {
    catalog: { defaults: unknown; products: unknown; themes: Record<string, { areas: { id: string }[] }> }
  }
  assert.deepEqual(catalog.defaults, {
    theme: 'factory',
    style: 'natural',
    route: 'theme',
    outfit_policy: 'base',
    product: 'auto',
    product_details: '',
    camera: 'follow',
    rhythm: 'auto',
    shot_pacing: 'adaptive',
    extras: true,
    notes: '',
  })
  assert.deepEqual(catalog.products, {
    auto: '按文案判断',
    ...Object.fromEntries(products.map((k) => [k, words.products[k][0]])),
  })
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(catalog.themes).map(([theme, item]) => [theme, item.areas.map((a) => a.id)]),
    ),
    Object.fromEntries(
      Object.keys(words.places).map((theme) => [
        theme,
        areas.filter((a) => a.theme === theme).map((a) => a.area),
      ]),
    ),
  )
  // 原版 tour_route.py:65–98 的两处地名和“走向”足以规划，66 秒默认共三镜。
  const { ctx, group, project, task } = base
  const created = await createTourTask(
    { ...base, simulator: base.models },
    {
      name: '合成默认动线',
      tour_settings: {},
      modelProfileKey: base.profileKey,
      budget: task.budget,
      modelParameters: task.modelParameters,
    },
  )
  assert.deepEqual(taskSettings(created), catalog.defaults)
  base.task = taskOf(
    await applyLibrary(ctx, group, project.id, created.id, { libraryId: task.libraryId! }),
    200,
  )
  const factory = walks.find((w) => w.from.theme === 'factory')!
  await checkRequest(base, walking(factory, created.id, created.round_key), 24)
})
const endings = {
  villa: 'living',
  factory: 'production',
  coast: 'boardwalk',
  city: 'park',
  yacht: 'deck',
  cruise: 'lobby',
}
async function prepare(label: string, row: Area, product?: Product, destination?: string) {
  const base = await tourBase(env, label)
  const { theme, style, area, lens, extras } = row
  const camera = lens === 'selfie' || lens === 'edge' ? 'selfie' : 'follow'
  const common = { theme, movement: 'stay', ending_pose: 'auto', cut_policy: 'continuous' }
  const end = { ...common, area: endings[theme], outfit_mode: 'base' }
  const saved = await saveTour({ ...base, simulator: base.models }, base.task.id, {
    expectedVersion: base.task.version,
    tour_settings: {
      theme,
      style,
      extras,
      shot_pacing: 'continuous',
      ...(product ? { product, product_details: details } : {}),
    },
    plan: [
      {
        ...common,
        area,
        camera,
        ...(destination ? { movement: 'walk', end_area: destination } : {}),
        outfit_mode: area.startsWith('pool_') ? 'pool_water' : 'base',
      },
      end,
      end,
    ],
  })
  assert.equal(saved.status, 200, saved.status === 200 ? '' : saved.text.slice(0, 120))
  await currentTask(base)
  return base
}
for (const [index, row] of areas.entries()) {
  test('JM-007/010 ' + row.theme + ' ' + row.area + ' ' + row.style + ' ' + row.lens, async () => {
    const base = await prepare('area-' + index, row)
    await checkRequest(base, tourPrompt(row, base.task.id, base.task.round_key), 24)
  })
}
async function attach(base: GenerationBase, label: 'product' | 'location') {
  const { processed } = await uploadJmReference(base, label, {
    fileName: label + '.png',
    contentType: 'image/png',
    bytes: syntheticPng(800, 600, [label === 'product' ? 40 : 160, 120, 200]),
    crop: { x: 100, y: 50, width: 200, height: 240 },
  })
  return { label, digest: String(processed.sha256), version: String(processed.platform_version_id) }
}
for (const [i, product] of products.entries()) {
  test('JM-007/010 商品 ' + product, async () => {
    const row = areas.find((a) => a.area === 'production')!
    const base = await prepare('goods-' + i, row, product)
    const refs = []
    if (i === 0 || i === 2) refs.push(await attach(base, 'product'))
    if (i === 1 || i === 2) refs.push(await attach(base, 'location'))
    const location = i === 1 || i === 2 ? '场地参考只用于实际布局、材质和光线；镜头不脱离人物。' : ''
    const goods =
      i === 0 || i === 2
        ? '产品参考只用于确认背景中原有相关产品的形状、颜色和材质；不单独拍摄或让人物拿取。'
        : ''
    const expected = tourPrompt(row, base.task.id, base.task.round_key, product).replace(
      '不复述参考音频。',
      '不复述参考音频。' + location + goods,
    )
    await checkRequest(base, expected, 24, refs)
  })
}
for (const walk of walks) {
  const { from, to } = walk
  test('JM-007/010 ' + from.theme + ' ' + from.area + ' → ' + to.area, async () => {
    const base = await prepare('walk-' + from.theme, from, undefined, to.area)
    await checkRequest(base, walking(walk, base.task.id, base.task.round_key), 24)
  })
}
