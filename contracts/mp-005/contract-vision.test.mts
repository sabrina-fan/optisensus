import { expect, test } from 'vitest'
import { compileNamed, doc } from './contract-fixture.mts'

const submit = doc.paths['/v1/models/invocations']!.post!

test('VisionUserContent 只允许有版本和摘要的图片，最多八张', () => {
  const content = compileNamed('VisionUserContent')
  const examples = submit.requestBody!.content['application/json'].examples
  const sample = examples.submitVision!.value as {
    input: { messages: [{ content: [object, { sample: object }] }] }
  }
  const [text, image] = sample.input.messages[0].content
  expect(content([text, image])).toBe(true)
  expect(content([text, ...Array.from({ length: 8 }, () => image)])).toBe(true)
  for (const parts of [
    [text],
    Array.from({ length: 9 }, () => image),
    [{ type: 'image_url', image_url: { url: 'https://example.invalid/asset' } }],
    [{ ...image, url: 'https://example.invalid/asset' }],
    [{ ...image, sample: { ...image.sample, mediaType: 'video/mp4' } }],
    [{ ...image, sample: { ...image.sample, assetVersionId: 'not_an_asset' } }],
    [{ ...image, sample: { ...image.sample, digest: 'A'.repeat(64) } }],
  ]) {
    expect(content(parts)).toBe(false)
  }
})
