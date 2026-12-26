import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planNode } from '../app/ic-001/canvas/canvas-node-plan.ts'
import { nodeRequest } from '../app/ic-001/canvas/canvas-node-request.ts'
import type { CanvasNode } from '../lib/canvas-archive-types.ts'

const timeout = { timeout: 5000 }
const profile = {
  purpose: 'text.generate',
  modelId: 'demo',
  profileKey: 'read',
  configVersion: 3,
  capabilities: ['text.generate', 'vision.analyze'],
}
function node(id: string, type = 'image', metadata: CanvasNode['metadata'] = {}): CanvasNode {
  return { id, type, metadata, title: id, position: { x: 0, y: 0 }, width: 120, height: 120, ports: [] }
}
const ref = (id: string) => ({ assetId: 'a_' + id, versionId: 'v_' + id })
const image = (id: string) =>
  node(id, 'image', { assetReference: { ...ref(id), digest: 'untrusted' }, content: '合成图片占位' })
const quote = node('t', 'text', { content: '  段落\n甲。 ' })
function build(target: CanvasNode, inputs: CanvasNode[], ordered = false) {
  const edges = inputs.map(({ id }, i) => ({
    id,
    fromNodeId: id,
    toNodeId: target.id,
    fromPortId: 'out',
    toPortId: 'in',
    ...(ordered ? { referenceOrder: i } : {}),
  }))
  return planNode({ nodes: [target, ...inputs], edges }, target.id)
}
const plain = node('n', 'text', { prompt: '  逐张说明  ' })
const base = { purpose: profile.purpose, profileKey: profile.profileKey, parameters: {} }
test('普通文本看图只带版本，未接图片时保留原单结构', timeout, () => {
  const input = { messages: [{ role: 'user', content: '逐张说明  \n\n  段落\n甲。' }] }
  const request = (nodes: CanvasNode[]) =>
    nodeRequest(build(plain, [quote, ...nodes]), plain.metadata, profile)
  assert.deepEqual(request([]), { ...base, input })
  assert.deepEqual(request([image('a'), image('b')]), { ...base, input, references: [ref('a'), ref('b')] })
})
// 只读文字依据 7db82413 canvas-node-generation.ts:80–118,212；image.ts:666。
test('配置文本按编号或首次提及取图，排除未提及图、保留标签和正文', timeout, () => {
  const target = node('c', 'config', {
    generationMode: 'text',
    composerContent: '  @[node:b]与@[node:a]、@[node:b]\n@[node:t]  ',
  })
  for (const ordered of [false, true]) {
    const plan = build(target, [image('a'), image('b'), quote, image('z')], ordered)
    assert.deepEqual(nodeRequest(plan, target.metadata, profile, '  核对\n细节  '), {
      ...base,
      references: ordered ? [ref('a'), ref('b')] : [ref('b'), ref('a')],
      input: {
        messages: [
          { role: 'system', content: '核对\n细节' },
          {
            role: 'user',
            content:
              (ordered ? '图片2与图片1、图片2' : '图片1与图片2、图片1') +
              '\n【文本1】\n\n【文本1】\n  段落\n甲。',
          },
        ],
      },
    })
  }
})
test('仅双能力接受一至八张图，悬空版本、非图片和越界请求拒绝', timeout, () => {
  const images = Array.from({ length: 8 }, (_, i) => image(String(i)))
  const plan = build(plain, images)
  assert.deepEqual(
    nodeRequest(plan, {}, profile).references,
    images.map((n) => ref(n.id)),
  )
  for (const capabilities of [['text.generate'], ['vision.analyze'], []])
    assert.throws(() => nodeRequest(plan, {}, { ...profile, capabilities }), /媒体引用/u)
  assert.throws(() => nodeRequest(build(plain, [...images, image('more')]), {}, profile), /8/u)
  for (const type of ['video', 'audio'])
    assert.throws(() => nodeRequest(build(plain, [{ ...image('clip'), type }]), {}, profile), /图片/u)
  assert.throws(() => build(plain, [node('x')]), /版本/u)
  assert.throws(() => nodeRequest({ ...plan, prompt: '风'.repeat(44000) }, {}, profile), /128/u)
  assert.throws(
    () =>
      nodeRequest(
        build(plain, [node('bad', 'image', { assetReference: { assetId: 'a', versionId: 'file:/bad' } })]),
        {},
        profile,
      ),
    /版本/u,
  )
})
