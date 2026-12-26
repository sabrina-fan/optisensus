import { createHash } from 'node:crypto'
import { nodeRequest } from '../app/ic-001/canvas/canvas-node-request.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { planNode } from '../app/ic-001/canvas/canvas-node-plan.ts'
import type { CanvasNode } from '../lib/canvas-archive-types.ts'

// InfiniteCanvas 7db82413, canvas-node-generation.ts:36–133,212 and canvas-client-page.tsx:3371.
function node(id: string, type: string, metadata: CanvasNode['metadata']): CanvasNode {
  return { id, title: id, type, metadata, ports: [], position: { x: 0, y: 0 }, width: 100, height: 100 }
}
function graph(target: CanvasNode, inputs: CanvasNode[], order: number[] = []) {
  return {
    nodes: [target, ...inputs],
    edges: inputs.map(({ id }, i) => ({
      id,
      fromNodeId: id,
      toNodeId: target.id,
      fromPortId: 'out',
      toPortId: 'in',
      ...(order[i] === undefined ? {} : { referenceOrder: order[i] }),
    })),
  }
}
const a = node('a', 'text', { content: '  第一行\n第二行！ ' })
const b = node('b', 'text', { content: '尾字。' })
test('配置节点按连线编号，重复引用只附一次原文，断链禁止下发', () => {
  const target = node('c', 'config', {
    generationMode: 'text',
    composerContent: '  用@[node:a]与@[node:b]、@[node:a]  ',
  })
  const doc = graph(target, [a, b], [2, 1])
  exactPrompt(
    'composer',
    planNode(doc, 'c').prompt,
    '用【文本2】与【文本1】、【文本2】\n\n【文本1】\n尾字。\n\n【文本2】\n  第一行\n第二行！',
  )
  doc.edges.pop()
  assert.throws(() => planNode(doc, 'c'), /断开/u)
})
function media(id: string, type = 'image') {
  return node(id, type, { assetReference: { assetId: id, versionId: 'v-' + id } })
}
test('图片包含全部连接图片，视频首尾帧不重复，指定顺序优先', () => {
  const target = node('c', 'config', { composerContent: '@[node:x]、@[node:y]、@[node:x]' })
  const doc = graph(target, [media('x'), media('y')], [2, 1])
  const image = planNode(doc, 'c')
  assert.equal(image.prompt, '图片2、图片1、图片2')
  assert.deepEqual(
    image.references.map((r) => r.assetId),
    ['y', 'x'],
  )
  target.metadata = {
    ...target.metadata,
    generationMode: 'video',
    firstFrameNodeId: 'x',
    lastFrameNodeId: 'y',
  }
  const video = planNode(doc, 'c')
  assert.equal(video.prompt, '首帧、尾帧、首帧')
  assert.deepEqual(
    video.references.map((r) => r.role),
    ['first_frame', 'last_frame'],
  )
})

const profile = { profileKey: 'demo', modelId: 'demo', configVersion: 1 }
test('文本修改保留原版指令和换行，不增加系统角色', () => {
  const target = node('t', 'text', { content: ' 原句。 ', prompt: ' 换行\n再写' })
  const plan = planNode(graph(target, [b]), 't')
  assert.deepEqual(nodeRequest(plan, target.metadata, profile).input, {
    messages: [
      {
        role: 'user',
        content: '请根据要求修改以下文本。\n\n原文：\n原句。\n\n修改要求：\n 换行\n再写\n\n尾字。',
      },
    ],
  })
})
test('GLM 保留末字，超 1024 拒绝提交', () => {
  const target = node('s', 'audio', {
    glmTtsVoice: 'tongtong',
    glmTtsSpeed: '1.25',
    prompt: '声'.repeat(1023) + '。',
  })
  const plan = planNode(graph(target, []), 's')
  const glm = { ...profile, modelId: 'glm-tts' }
  assert.deepEqual(nodeRequest(plan, target.metadata, glm).synthesis, {
    text: target.metadata.prompt,
    voice: 'tongtong',
    rate: 1.25,
  })
  assert.throws(() => nodeRequest({ ...plan, prompt: plan.prompt + '！' }, target.metadata, glm), /1024/u)
})
test('视频参数及音视频参考顺序', () => {
  const target = node('v', 'config', {
    generationMode: 'video',
    prompt: '落日',
    seconds: '6',
    generateAudio: 'false',
    negativePrompt: '抖动',
    size: '16:9',
  })
  const plan = planNode(graph(target, [media('sound', 'audio'), media('clip', 'video')], [1, 0]), 'v')
  assert.deepEqual(nodeRequest(plan, target.metadata, profile), {
    purpose: 'media.generate',
    profileKey: 'demo',
    kind: 'video',
    count: 1,
    aspectRatio: '16:9',
    parameters: { prompt: '落日', duration: 6, generateAudio: false, negativePrompt: '抖动' },
    references: [
      { role: 'video_reference', assetId: 'clip', versionId: 'v-clip' },
      { role: 'audio_reference', assetId: 'sound', versionId: 'v-sound' },
    ],
  })
})

test('直连视频档案按声明的 durationSec 下发，不多发 duration', () => {
  const target = node('v', 'video', { prompt: '海浪', seconds: '6' })
  const declared = { ...profile, parameters: { durationSec: { type: 'integer' as const, required: true } } }
  const make = (seconds: unknown) =>
    nodeRequest(planNode(graph(target, []), 'v'), { ...target.metadata, seconds }, declared).parameters
  assert.deepEqual(make('6'), { prompt: '海浪', durationSec: 6 })
  assert.throws(() => make('invalid'), /时长/u)
})

test('视频原版像素尺寸映射比例与分辨率，模型不匹配不得静默切换', () => {
  const target = node('v', 'video', { model: 'demo', size: '1280x720', prompt: '云' })
  const plan = planNode(graph(target, []), 'v')
  const body = nodeRequest(plan, target.metadata, profile)
  assert.equal(body.aspectRatio, '16:9')
  assert.equal(body.resolution, '720p')
  assert.throws(() => nodeRequest(plan, target.metadata, { ...profile, modelId: 'other' }), /模型/u)
})

// 7db82413 canvas-camera.ts:265–300，预期来自原产品的文案与标点。
test('图片与视频追加相同的镜头原文，关闭时不追加', () => {
  const cameraControl = {
    enabled: true,
    camera: 'panavision_dxl2',
    lens: 'arri_signature_prime',
    focalLength: 50,
    aperture: 4,
  }
  const expected =
    '夜景, the following parameters describe the virtual camera, lens, and exposure used to render this image — they are camera direction, NOT objects to add inside the frame, do not add any physical camera, lens, tripod, viewfinder, or photography equipment into the image, shot on Panavision DXL2 with Panavision DXL color science, large-format Monstro 8K VV sensor, signature organic highlight rolloff, rich filmic texture, premium modern cinema look, ARRI Signature Prime lens, large-format coverage, creamy organic bokeh, gentle contrast, smooth highlight rolloff, soft flattering flares, 50mm standard/normal perspective, close to natural human eye perspective, neutral spatial compression, flattering portrait framing, shot at f/4, moderate depth of field, gentle falloff, clean background blur without over-smoothing, keep the subjects, scene, and action unchanged — apply these as optical and sensor characteristics only, [camera body: Panavision DXL2 · lens: ARRI Signature Prime · focal: 50mm · aperture: f/4]'
  for (const kind of ['image', 'video']) {
    const target = node('camera', kind, { cameraControl, prompt: ' 夜景 ' })
    const plan = planNode(graph(target, []), 'camera')
    const params = nodeRequest(plan, target.metadata, profile).parameters as Record<string, unknown>
    exactPrompt(kind, params.prompt, expected)
    assert.deepEqual(params, { prompt: expected })
    target.metadata.cameraControl = { ...cameraControl, enabled: false }
    assert.deepEqual(
      nodeRequest(planNode(graph(target, []), 'camera'), target.metadata, profile).parameters,
      { prompt: '夜景' },
    )
  }
})

test('按模型选择节点音色，普通语音保留指令，未授权中文音色不替换', () => {
  const target = node('s', 'audio', { prompt: '留住末字。', audioInstructions: '  慢一点。  ' })
  const plan = planNode(graph(target, []), 's')
  const make = (modelId: string) => nodeRequest(plan, target.metadata, { ...profile, modelId })
  for (const [modelId, voice] of [
    ['speech-2.8-hd', 'female-yujie'],
    ['gemini-2.5-flash-preview-tts', 'Kore'],
    ['grok-tts', 'eve'],
    ['glm-tts', 'tongtong'],
    ['gpt-4o-mini-tts', 'alloy'],
  ] as const) {
    assert.deepEqual(make(modelId).synthesis, { text: '留住末字。', voice, rate: 1 })
  }
  assert.deepEqual(make('gpt-4o-mini-tts').model, {
    purpose: 'speech.synthesize',
    profileKey: 'demo',
    parameters: { instructions: '慢一点。' },
  })
  assert.throws(() => make('mimo-v2.5-tts'), /网关授权别名/u)
})

test('节点服从已授权档案音色默认值，禁止替换明确指定、未获授权的音色', () => {
  const target = node('s', 'audio', { prompt: '你好。' })
  const plan = planNode(graph(target, []), 's')
  const voice = { type: 'enum' as const, required: true, enum: ['Cherry', 'Ethan'], default: 'Cherry' }
  const authorized = { ...profile, parameters: { voice } }
  const make = (meta: CanvasNode['metadata']) => nodeRequest(plan, meta, authorized).synthesis
  assert.deepEqual(make(target.metadata), { text: '你好。', voice: 'Cherry', rate: 1 })
  assert.deepEqual(make({ audioVoice: 'Ethan' }), { text: '你好。', voice: 'Ethan', rate: 1 })
  assert.throws(() => make({ audioVoice: 'alloy' }), /未授权/u)
  assert.throws(
    () => nodeRequest(plan, {}, { ...profile, parameters: { voice: { ...voice, default: undefined } } }),
    /未授权/u,
  )
})

test('镜头参数缺失时保留提示词，错误配置禁止提交', () => {
  const target = node('i', 'image', { prompt: '星空' })
  const plan = planNode(graph(target, []), 'i')
  assert.deepEqual(nodeRequest(plan, {}, profile).parameters, { prompt: '星空' })
  assert.throws(() => nodeRequest(plan, { cameraControl: { enabled: true } }, profile), /摄像机/u)
})

function exactPrompt(name: string, actual: unknown, expected: string) {
  assert.equal(typeof actual, 'string')
  if (typeof actual !== 'string') throw new Error('缺少文本')
  const bytes = Buffer.from(actual, 'utf8')
  const baseline = Buffer.from(expected, 'utf8')
  const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
  const offset = baseline.findIndex((v, i) => v !== bytes[i])
  const firstDifference = offset >= 0 ? offset : bytes.length === baseline.length ? null : baseline.length
  const evidence = { name, expected: sha(baseline), actual: sha(bytes), firstDifference }
  console.info(JSON.stringify(evidence))
  assert.equal(firstDifference, null)
  assert.equal(actual, expected)
}
