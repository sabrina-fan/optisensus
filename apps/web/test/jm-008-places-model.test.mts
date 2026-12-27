import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseReferenceStateEnvelope } from '../lib/jm-reference-parse.ts'
import { referenceMutationNotice, referenceAcceptAttribute } from '../lib/jm-reference-form.ts'
import { referenceFixture, stateFixture } from './support/jm-008-reference-model-fixtures.mts'

test('旧任务与带看场地独立回读，拒绝角色错位', () => {
  const read = (location: unknown) =>
    parseReferenceStateEnvelope(
      stateFixture({ references: { person: null, product: null, wardrobe: null, location } }),
    )
  assert.equal(read(referenceFixture({ role: 'location' }))?.references.location?.role, 'location')
  assert.equal(parseReferenceStateEnvelope(stateFixture())?.references.location, null)
  assert.equal(read(referenceFixture({ role: 'product' })), undefined)
  assert.equal(
    referenceMutationNotice('location', { changed: true, replaced: false, taskVersion: 3 }),
    '已绑定场地参考（v3）',
  )
  assert.equal(referenceAcceptAttribute('location'), 'image/png,image/jpeg,video/mp4')
})

test('场景选款图兼容旧任务，与场地参考不可互换，只接收图片', () => {
  const read = (scene_image: unknown, location: unknown) =>
    parseReferenceStateEnvelope(
      stateFixture({ references: { person: null, product: null, wardrobe: null, location, scene_image } }),
    )
  const image = referenceFixture({ role: 'scene_image' })
  const place = referenceFixture({ role: 'location' })
  assert.equal(parseReferenceStateEnvelope(stateFixture())?.references.scene_image, null)
  assert.equal(read(image, place)?.references.scene_image?.role, 'scene_image')
  assert.equal(read(place, null), undefined)
  assert.equal(read(null, image), undefined)
  assert.equal(referenceAcceptAttribute('scene_image'), 'image/png,image/jpeg,image/webp')
})
