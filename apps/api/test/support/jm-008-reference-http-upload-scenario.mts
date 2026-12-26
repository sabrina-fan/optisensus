import assert from 'node:assert/strict'
import type { JmReadGrantView } from '../../src/jm/views.ts'
import type { JmTaskView } from './jm-http-types.mts'
import { assertJmError, fetchGrant } from './jm-http-flow.mts'
import { errorMessage, getTourTask } from './jm-007-tour-http-flow.mts'
import { sha256Hex } from './assets-http-flow.mts'
import { PERSON_CROP, WARDROBE_CROP, processedOf, sourceOf } from './jm-008-reference-http-assert.mts'
import {
  createReferenceUpload,
  createTourWithOutfits,
  pngSize,
  probeVideo,
  readReferences,
  referenceBodyOf,
  referenceReadGrant,
  referencesOf,
  segmentDeps,
  sendReferenceUpload,
  syntheticPng,
  syntheticVideo,
  type ReferenceBase,
} from './jm-008-reference-http-flow.mts'

async function setupUploadTask(base: ReferenceBase): Promise<JmTaskView> {
  const task = await createTourWithOutfits(base)
  assert.equal(task.version, 2)

  const initialResponse = await readReferences(base, task.id)
  const initial = referencesOf(initialResponse)
  assert.equal(initial.task_id, task.id)
  assert.equal(initial.task_version, 2)
  assert.equal(initial.references.person, null)
  assert.equal(initial.references.product, null)
  assert.equal(initial.references.wardrobe, null)
  assert.deepEqual(initial.appearance_copies, [])
  const first = initial.first_segment_wardrobe
  assert.equal(first.enabled, true)
  assert.equal(first.ready, false)
  assert.equal(first.stale, false)
  assert.equal(first.stale_reason, null)
  assert.equal(first.source, null)
  assert.equal(first.extraction, null)
  assert.deepEqual(first.usages, [
    {
      index: 1,
      outfit_mode: 'base',
      outfit_custom: '',
      outfit_key: 'base:',
      same_outfit: true,
      uses_first_segment_wardrobe: false,
      stale: false,
      stale_reason: null,
      extraction_id: null,
    },
    {
      index: 2,
      outfit_mode: 'custom',
      outfit_custom: '红色连衣裙',
      outfit_key: 'custom:红色连衣裙',
      same_outfit: false,
      uses_first_segment_wardrobe: false,
      stale: false,
      stale_reason: null,
      extraction_id: null,
    },
  ])
  return task
}

async function assertInitialUploadValidation(base: ReferenceBase, task: JmTaskView): Promise<void> {
  assertJmError(
    await createReferenceUpload(base, task.id, 'unknown', {
      fileName: 'x.png',
      contentType: 'image/png',
      byteSize: 16,
    }),
    base.group,
    400,
    'JM_REFERENCE_ROLE_INVALID',
  )
  assertJmError(
    await createReferenceUpload(base, task.id, 'person', {
      fileName: 'person.png',
      contentType: 'image/png',
      byteSize: 16,
    }),
    base.group,
    400,
    'JM_UPLOAD_FORMAT_UNSUPPORTED',
  )
}

type PersonState = {
  source: Buffer
  processed: Record<string, unknown>
}

async function uploadPersonReference(base: ReferenceBase, task: JmTaskView): Promise<PersonState> {
  const personSource = syntheticVideo({ width: 720, height: 1280, seconds: 12, color: 'teal', audioHz: 440 })
  const personUpload = await sendReferenceUpload(base, task.id, 'person', {
    expectedVersion: 2,
    fileName: '人物参考.mp4',
    contentType: 'video/mp4',
    bytes: personSource,
    crop: PERSON_CROP,
    trim: { start: 1, duration: 4 },
  })
  const personBody = referenceBodyOf(personUpload.response, 200)
  assert.equal(personBody.changed, true)
  assert.equal(personBody.replaced, false)
  assert.equal(personBody.task_version, 3)
  assert.deepEqual(personBody.stale_segment_indexes, [])
  assert.deepEqual(personBody.blocked_segment_indexes, [])
  assert.deepEqual(personBody.unchanged_segment_indexes, [0, 1, 2])
  const person = personBody.reference as Record<string, unknown>
  assert.equal(person.role, 'person')
  assert.equal(person.revision, 1)
  assert.equal(person.status, 'active')
  const personSourceView = sourceOf(person)
  assert.equal(personSourceView.kind, 'upload')
  assert.equal(personSourceView.content_type, 'video/mp4')
  assert.equal(personSourceView.file_name, '人物参考.mp4')
  assert.equal(personSourceView.sha256, personUpload.sha256)
  assert.equal(personSourceView.byte_size, personSource.length)
  assert.equal(typeof personSourceView.platform_version_id, 'string')
  const personProcessed = processedOf(person)
  assert.equal(personProcessed.kind, 'video')
  assert.equal(personProcessed.content_type, 'video/mp4')
  assert.equal(personProcessed.version, 'head-motion-v2-min-pixels')
  assert.equal(personProcessed.width, 720)
  assert.equal(personProcessed.height, 1152)
  assert.equal(personProcessed.audio, false)
  assert.deepEqual(personProcessed.crop, PERSON_CROP)
  assert.deepEqual(personProcessed.trim, { start: 1, duration: 4 })
  assert.notEqual(personProcessed.sha256, personUpload.sha256)
  assert.ok(Number(personProcessed.byte_size) > 0)
  assert.notEqual(personProcessed.platform_version_id, personSourceView.platform_version_id)
  const personHistory = person.history as Record<string, unknown>[]
  assert.equal(personHistory.length, 1)
  assert.equal(personHistory[0]!.event, 'bound')
  assert.equal(personHistory[0]!.revision, 1)
  assert.equal(personHistory[0]!.platform_version_id, personProcessed.platform_version_id)
  return { source: personSource, processed: personProcessed }
}

async function assertPersonGrantAndSegments(
  base: ReferenceBase,
  task: JmTaskView,
  person: PersonState,
): Promise<void> {
  const afterPerson = await getTourTask(base, task.id)
  assert.equal(afterPerson.version, 3)
  assert.deepEqual(segmentDeps(afterPerson, 0), {})
  const seg1Person = segmentDeps(afterPerson, 1).person as Record<string, unknown>
  assert.equal(seg1Person.revision, 1)
  assert.equal(seg1Person.platform_version_id, person.processed.platform_version_id)
  assert.equal(seg1Person.stale, false)
  const seg2Person = segmentDeps(afterPerson, 2).person as Record<string, unknown>
  assert.equal(seg2Person.platform_version_id, person.processed.platform_version_id)

  const personGrant = referenceBodyOf(await referenceReadGrant(base, task.id, 'person'))
    .grant as JmReadGrantView
  assert.equal(personGrant.versionId, person.processed.platform_version_id)
  assert.equal(personGrant.purpose, 'preview')
  assert.equal(personGrant.method, 'GET')
  const personRead = await fetchGrant(personGrant)
  assert.equal(personRead.status, 200)
  assert.equal(sha256Hex(personRead.bytes), person.processed.sha256)
  const personProbe = probeVideo(personRead.bytes)
  assert.equal(personProbe.width, 720)
  assert.equal(personProbe.height, 1152)
  assert.equal(personProbe.audio, null)
  assert.ok(Math.abs(personProbe.duration - 4) < 0.35, `人物参考时长偏差过大: ${personProbe.duration}`)
}

async function assertPersonRejections(
  base: ReferenceBase,
  task: JmTaskView,
  personSource: Buffer,
): Promise<void> {
  const tooWide = await sendReferenceUpload(base, task.id, 'person', {
    expectedVersion: 3,
    fileName: '过宽.mp4',
    contentType: 'video/mp4',
    bytes: personSource,
    crop: { x: 0, y: 0, width: 600, height: 400 },
    trim: { start: 0, duration: 2 },
  })
  assertJmError(tooWide.response, base.group, 422, 'JM_REFERENCE_INVALID')
  assert.match(errorMessage(tooWide.response), /78%/u)
  assert.match(errorMessage(tooWide.response), /头部移动/u)

  const tooShort = await sendReferenceUpload(base, task.id, 'person', {
    expectedVersion: 3,
    fileName: '过短.mp4',
    contentType: 'video/mp4',
    bytes: personSource,
    crop: PERSON_CROP,
    trim: { start: 1, duration: 1 },
  })
  assertJmError(tooShort.response, base.group, 422, 'JM_REFERENCE_INVALID')
  assert.match(errorMessage(tooShort.response), /至少保留 2 秒/u)

  const smallVideo = syntheticVideo({ width: 360, height: 640, seconds: 3, color: 'gray' })
  const tooSmall = await sendReferenceUpload(base, task.id, 'person', {
    expectedVersion: 3,
    fileName: '过低.mp4',
    contentType: 'video/mp4',
    bytes: smallVideo,
  })
  assertJmError(tooSmall.response, base.group, 422, 'JM_REFERENCE_INVALID')
  assert.match(errorMessage(tooSmall.response), /头部移动/u)
}

async function uploadProductImage(base: ReferenceBase, task: JmTaskView): Promise<void> {
  const productPng = syntheticPng(800, 600, [40, 120, 200])
  const productUpload = await sendReferenceUpload(base, task.id, 'product', {
    expectedVersion: 3,
    fileName: '产品主图.png',
    contentType: 'image/png',
    bytes: productPng,
    crop: { x: 100, y: 50, width: 200, height: 240 },
  })
  const productBody = referenceBodyOf(productUpload.response, 200)
  assert.equal(productBody.changed, true)
  assert.equal(productBody.replaced, false)
  assert.equal(productBody.task_version, 4)
  assert.deepEqual(productBody.stale_segment_indexes, [])
  assert.deepEqual(productBody.unchanged_segment_indexes, [0, 1, 2])
  const product = productBody.reference as Record<string, unknown>
  assert.equal(product.revision, 1)
  const productProcessed = processedOf(product)
  assert.equal(productProcessed.kind, 'image')
  assert.equal(productProcessed.version, 'image-crop-v1')
  assert.equal(productProcessed.content_type, 'image/png')
  assert.equal(productProcessed.width, 200)
  assert.equal(productProcessed.height, 240)
  assert.equal(productProcessed.audio, null)
  assert.equal(productProcessed.trim, null)
  assert.deepEqual(productProcessed.crop, { x: 100, y: 50, width: 200, height: 240 })
  const productGrant = referenceBodyOf(await referenceReadGrant(base, task.id, 'product')).grant as {
    versionId: string
  }
  assert.equal(productGrant.versionId, productProcessed.platform_version_id)
  const productRead = await fetchGrant(productGrant as never)
  assert.equal(sha256Hex(productRead.bytes), productProcessed.sha256)
  assert.deepEqual(pngSize(productRead.bytes), { width: 200, height: 240 })
}

type ProductVideoState = {
  processed: Record<string, unknown>
}

async function replaceProductVideo(base: ReferenceBase, task: JmTaskView): Promise<ProductVideoState> {
  const productVideo = syntheticVideo({ width: 640, height: 480, seconds: 6, color: 'maroon', audioHz: 330 })
  const replaceUpload = await sendReferenceUpload(base, task.id, 'product', {
    expectedVersion: 4,
    fileName: '产品视频.mp4',
    contentType: 'video/mp4',
    bytes: productVideo,
    crop: { x: 0, y: 0, width: 320, height: 320 },
    trim: { start: 0.5, duration: 2.5 },
  })
  const replaceBody = referenceBodyOf(replaceUpload.response, 200)
  assert.equal(replaceBody.changed, true)
  assert.equal(replaceBody.replaced, true)
  assert.equal(replaceBody.task_version, 5)
  assert.deepEqual(replaceBody.stale_segment_indexes, [0, 1, 2])
  assert.deepEqual(replaceBody.unchanged_segment_indexes, [])
  const product2 = replaceBody.reference as Record<string, unknown>
  assert.equal(product2.revision, 2)
  const product2Processed = processedOf(product2)
  assert.equal(product2Processed.kind, 'video')
  assert.equal(product2Processed.version, 'video-crop-v1')
  assert.equal(product2Processed.width, 320)
  assert.equal(product2Processed.height, 320)
  assert.equal(product2Processed.audio, true)
  assert.deepEqual(product2Processed.trim, { start: 0.5, duration: 2.5 })
  const productHistory = product2.history as Record<string, unknown>[]
  assert.deepEqual(
    productHistory.map((entry) => entry.event),
    ['bound', 'replaced'],
  )
  assert.equal(productHistory[0]!.revision, 1)
  assert.equal(productHistory[1]!.revision, 2)
  assert.equal(productHistory[1]!.previous_revision, 1)
  assert.deepEqual(productHistory[1]!.stale_segment_indexes, [0, 1, 2])
  assert.equal(productHistory[1]!.platform_version_id, product2Processed.platform_version_id)
  return { processed: product2Processed }
}

async function assertProductReplacement(
  base: ReferenceBase,
  task: JmTaskView,
  replaced: ProductVideoState,
): Promise<void> {
  const afterProduct = await getTourTask(base, task.id)
  assert.equal(afterProduct.version, 5)
  const openingProduct = segmentDeps(afterProduct, 0).product as Record<string, unknown>
  assert.equal(openingProduct.revision, 2)
  assert.equal(openingProduct.platform_version_id, replaced.processed.platform_version_id)
  assert.equal(openingProduct.stale, true)
  assert.equal(openingProduct.stale_reason, 'reference_replaced')
  const seg1Product = segmentDeps(afterProduct, 1).product as Record<string, unknown>
  assert.equal(seg1Product.revision, 2)
  assert.equal(seg1Product.platform_version_id, replaced.processed.platform_version_id)
  assert.equal(seg1Product.stale, true)
  assert.equal(seg1Product.stale_reason, 'reference_replaced')
  const seg2Product = segmentDeps(afterProduct, 2).product as Record<string, unknown>
  assert.equal(seg2Product.stale, true)

  const productVideoGrant = referenceBodyOf(await referenceReadGrant(base, task.id, 'product')).grant as {
    versionId: string
  }
  assert.equal(productVideoGrant.versionId, replaced.processed.platform_version_id)
  const productVideoRead = await fetchGrant(productVideoGrant as never)
  assert.equal(sha256Hex(productVideoRead.bytes), replaced.processed.sha256)
  const productVideoProbe = probeVideo(productVideoRead.bytes)
  assert.equal(productVideoProbe.width, 320)
  assert.equal(productVideoProbe.height, 320)
  assert.equal(productVideoProbe.audio, 'aac')
  assert.ok(
    Math.abs(productVideoProbe.duration - 2.5) < 0.35,
    `产品视频时长偏差过大: ${productVideoProbe.duration}`,
  )
}

async function uploadWardrobeReference(base: ReferenceBase, task: JmTaskView): Promise<void> {
  const wardrobePng = syntheticPng(400, 400, [200, 90, 60])
  const badWardrobeCrop = await sendReferenceUpload(base, task.id, 'wardrobe', {
    expectedVersion: 5,
    fileName: '服装.png',
    contentType: 'image/png',
    bytes: wardrobePng,
    crop: { x: 0, y: 0, width: 90, height: 100 },
  })
  assertJmError(badWardrobeCrop.response, base.group, 422, 'JM_REFERENCE_INVALID')
  assert.match(errorMessage(badWardrobeCrop.response), /服装参考裁切区域至少 96×96 像素/u)

  const wardrobeUpload = await sendReferenceUpload(base, task.id, 'wardrobe', {
    expectedVersion: 5,
    fileName: '服装.png',
    contentType: 'image/png',
    bytes: wardrobePng,
    crop: WARDROBE_CROP,
  })
  const wardrobeBody = referenceBodyOf(wardrobeUpload.response, 200)
  assert.equal(wardrobeBody.changed, true)
  assert.equal(wardrobeBody.replaced, false)
  assert.equal(wardrobeBody.task_version, 6)
  assert.deepEqual(wardrobeBody.stale_segment_indexes, [])
  assert.deepEqual(wardrobeBody.unchanged_segment_indexes, [0, 1, 2])
  const wardrobe = wardrobeBody.reference as Record<string, unknown>
  assert.equal(wardrobe.revision, 1)
  const wardrobeProcessed = processedOf(wardrobe)
  assert.equal(wardrobeProcessed.kind, 'image')
  assert.equal(wardrobeProcessed.version, 'wardrobe-crop-v1')
  assert.equal(wardrobeProcessed.width, 320)
  assert.equal(wardrobeProcessed.height, 320)
  assert.deepEqual(wardrobeProcessed.crop, WARDROBE_CROP)
  const wardrobeGrant = referenceBodyOf(await referenceReadGrant(base, task.id, 'wardrobe')).grant as {
    versionId: string
  }
  assert.equal(wardrobeGrant.versionId, wardrobeProcessed.platform_version_id)
  const wardrobeRead = await fetchGrant(wardrobeGrant as never)
  assert.equal(sha256Hex(wardrobeRead.bytes), wardrobeProcessed.sha256)
  assert.deepEqual(pngSize(wardrobeRead.bytes), { width: 320, height: 320 })
}

async function assertWardrobeEffects(base: ReferenceBase, task: JmTaskView): Promise<void> {
  const afterWardrobe = await getTourTask(base, task.id)
  assert.equal(afterWardrobe.version, 6)
  assert.equal((segmentDeps(afterWardrobe, 1).wardrobe as Record<string, unknown>).revision, 1)
  assert.equal(segmentDeps(afterWardrobe, 2).wardrobe, undefined)

  const finalReferences = referencesOf(await readReferences(base, task.id))
  assert.equal(finalReferences.task_version, 6)
  assert.equal((finalReferences.references.person as Record<string, unknown>).revision, 1)
  assert.equal((finalReferences.references.product as Record<string, unknown>).revision, 2)
  assert.equal((finalReferences.references.wardrobe as Record<string, unknown>).revision, 1)
}

export async function uploadReferenceScenario(base: ReferenceBase): Promise<void> {
  const task = await setupUploadTask(base)
  await assertInitialUploadValidation(base, task)
  const person = await uploadPersonReference(base, task)
  await assertPersonGrantAndSegments(base, task, person)
  await assertPersonRejections(base, task, person.source)
  await uploadProductImage(base, task)
  const replaced = await replaceProductVideo(base, task)
  await assertProductReplacement(base, task, replaced)
  await uploadWardrobeReference(base, task)
  await assertWardrobeEffects(base, task)
}
