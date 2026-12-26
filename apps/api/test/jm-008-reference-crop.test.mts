import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  checkPersonTrim,
  checkReferenceCrop,
  normalizeReferenceRole,
  PERSON_MIN_VIDEO_PIXELS,
  personOutputSize,
} from '../src/jm/reference-policy.ts'

test('参考角色归一化: 支持规范角色与原版名称，拒绝未知角色', () => {
  assert.equal(normalizeReferenceRole('person'), 'person')
  assert.equal(normalizeReferenceRole('person_reference'), 'person')
  assert.equal(normalizeReferenceRole('product'), 'product')
  assert.equal(normalizeReferenceRole('product_reference'), 'product')
  assert.equal(normalizeReferenceRole('wardrobe'), 'wardrobe')
  assert.equal(normalizeReferenceRole('wardrobe_image'), 'wardrobe')
  assert.equal(normalizeReferenceRole('voice'), null)
  assert.equal(normalizeReferenceRole(''), null)
})

test('人物参考裁切限制: 宽<=78%、高<=65%、最小64且必须落在源画面内', () => {
  const source = { sourceWidth: 1000, sourceHeight: 1000 }
  assert.equal(
    checkReferenceCrop({ role: 'person', region: { x: 100, y: 100, width: 780, height: 650 }, ...source }).ok,
    true,
  )
  const tooWide = checkReferenceCrop({
    role: 'person',
    region: { x: 0, y: 0, width: 781, height: 300 },
    ...source,
  })
  assert.equal(tooWide.ok, false)
  assert.match(tooWide.ok ? '' : tooWide.message, /78%/)
  const tooTall = checkReferenceCrop({
    role: 'person',
    region: { x: 0, y: 0, width: 400, height: 651 },
    ...source,
  })
  assert.equal(tooTall.ok, false)
  assert.match(tooTall.ok ? '' : tooTall.message, /65%/)
  const tooSmall = checkReferenceCrop({
    role: 'person',
    region: { x: 0, y: 0, width: 63, height: 100 },
    ...source,
  })
  assert.equal(tooSmall.ok, false)
  const outside = checkReferenceCrop({
    role: 'person',
    region: { x: 500, y: 0, width: 501, height: 200 },
    ...source,
  })
  assert.equal(outside.ok, false)
  assert.equal(
    checkReferenceCrop({ role: 'person', region: { x: 0, y: 0, width: 780, height: 650 }, ...source }).ok,
    true,
  )
})

test('产品与服装参考裁切: 落在源画面内且宽高>=64，服装裁切>=96', () => {
  const source = { sourceWidth: 800, sourceHeight: 800 }
  assert.equal(
    checkReferenceCrop({ role: 'product', region: { x: 10, y: 10, width: 64, height: 64 }, ...source }).ok,
    true,
  )
  assert.equal(
    checkReferenceCrop({ role: 'wardrobe', region: { x: 10, y: 10, width: 95, height: 100 }, ...source }).ok,
    false,
  )
  assert.equal(
    checkReferenceCrop({ role: 'wardrobe', region: { x: 10, y: 10, width: 96, height: 96 }, ...source }).ok,
    true,
  )
  assert.equal(
    checkReferenceCrop({ role: 'product', region: { x: 700, y: 700, width: 101, height: 64 }, ...source }).ok,
    false,
  )
})

test('人物参考输出尺寸: 最短边放大到720x640并按偶数向上取整，面积达标', () => {
  const size = personOutputSize(390, 325)
  assert.equal(size.width % 2, 0)
  assert.equal(size.height % 2, 0)
  assert.ok(size.width >= 720)
  assert.ok(size.height >= 640)
  assert.ok(size.width * size.height >= PERSON_MIN_VIDEO_PIXELS)
  const small = personOutputSize(100, 90)
  assert.ok(small.width >= 720 && small.height >= 640)
})

test('人物参考裁短: 默认最多10秒，最短2秒，起点与源时长合法', () => {
  assert.deepEqual(checkPersonTrim({ sourceSeconds: 30 }), { ok: true, start: 0, duration: 10 })
  assert.deepEqual(checkPersonTrim({ sourceSeconds: 6.5 }), { ok: true, start: 0, duration: 6.5 })
  assert.deepEqual(checkPersonTrim({ sourceSeconds: 30, start: 3, duration: 4 }), {
    ok: true,
    start: 3,
    duration: 4,
  })
  const tooShort = checkPersonTrim({ sourceSeconds: 30, duration: 1.5 })
  assert.equal(tooShort.ok, false)
  assert.match(tooShort.ok ? '' : tooShort.message, /2/)
  const tooLong = checkPersonTrim({ sourceSeconds: 5, duration: 6 })
  assert.equal(tooLong.ok, false)
  const negative = checkPersonTrim({ sourceSeconds: 5, start: -1 })
  assert.equal(negative.ok, false)
  const clamped = checkPersonTrim({ sourceSeconds: 20, duration: 18 })
  assert.deepEqual(clamped, { ok: true, start: 0, duration: 10 })
})
