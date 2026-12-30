import { expect } from '@playwright/test'
import { canvasNodes } from '../lib/business-api/ic.ts'
import {
  archive,
  denied,
  installGlobal,
  invocation,
  models,
  node,
  ok,
  profile,
  project,
  root,
  target,
  test,
} from './business-ic-canvas-offline.mts'

function session() {
  const data = new Map<string, string>()
  return installGlobal('sessionStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
  })
}

test('IC-003 画布第二张原单只查，沿用当前输入、固定模型版本和单张上限', async ({ http }) => {
  const restore = session()
  const image = { ...profile, capabilities: ['generation.image', 'generation.max_count.1'], imageLimit: 1 }
  const config = {
    ...node,
    type: 'config',
    metadata: { generationMode: 'image', count: 3, size: '16:9', aspectRatio: '1:1', quality: 'high' },
  }
  const canvas = { ...project, document: { ...project.document, nodes: [config] } }
  const path = models + '/generate/recover'
  http.reply = (pathName) => {
    if (pathName === archive) return ok({ canvas })
    if (pathName === root + '/models/capabilities?purpose=media.generate') return ok({ profiles: [image] })
    if (pathName === '/api/auth/get-session') return ok({ user: { id: 'alice' } })
    if (pathName === path) return ok({ replayed: true, invocation, generation: null, registered: [] })
    return denied()
  }
  try {
    const run = {
      ...target,
      canvas,
      nodeId: node.id,
      profile: image,
      draft: '海风',
      imageCount: 1,
      splitTotal: 3,
      part: {
        recover: true,
        index: 1,
        source: 'batch',
        actor: 'alice',
        beforeSend: () => {
          throw Error('查单不能生成')
        },
      },
    }
    expect(await canvasNodes.runNode(run)).toMatchObject({ id: 'order-1', status: 'running' })
    expect(http.calls.filter(([method]) => method !== 'GET')).toEqual([
      [
        'POST',
        path,
        {
          purpose: 'media.generate',
          profileKey: 'studio',
          parameters: { prompt: '海风', quality: 'high' },
          kind: 'image',
          count: 1,
          aspectRatio: '1:1',
          references: [],
          expectedModel: { modelId: 'local', configVersion: 2 },
          idempotencyKey: expect.stringMatching(/^ic003-[a-f0-9]{64}$/u),
        },
      ],
    ])
  } finally {
    restore()
  }
})

for (const [selected, expected] of [
  ['voice-b', 'voice-b'],
  ['', 'tongtong'],
] as const) {
  test('IC-003 语音模型专属音色优先，空值使用预设并按原单回查 ' + expected, async ({ http }) => {
    const restore = session()
    const speech = {
      ...profile,
      purpose: 'speech.synthesize',
      modelId: 'glm-tts',
      capabilities: ['speech.synthesize'],
    }
    const config = {
      ...node,
      type: 'config',
      metadata: { generationMode: 'audio', audioVoice: 'old', glmTtsVoice: selected, glmTtsSpeed: '1.25' },
    }
    const canvas = { ...project, document: { ...project.document, nodes: [config] } }
    const path = root + '/speech/syntheses'
    const synthesis = { text: '合成旁白', voice: expected, rate: 1.25 }
    http.reply = (url) => {
      if (url === archive) return ok({ canvas })
      if (url === root + '/models/capabilities?purpose=speech.synthesize') return ok({ profiles: [speech] })
      if (url === path || url === path + '/speech-2')
        return ok({
          synthesis: {
            ...synthesis,
            profileKey: 'studio',
            synthesisId: 'speech-2',
            status: 'succeeded',
            audio: { byteSize: 12, contentType: 'audio/wav', versionId: 'sound-v2' },
          },
        })
      return denied()
    }
    try {
      const run = { ...target, canvas, nodeId: node.id, profile: speech, draft: '合成旁白' }
      const result = await canvasNodes.runNode(run)
      expect(result).toEqual({ id: 'speech-2', status: 'succeeded', output: 'sound-v2' })
      expect(await canvasNodes.runNode(run, result.id)).toEqual(result)
      expect(http.calls.filter(([method, url]) => method !== 'GET' || url.startsWith(path))).toEqual([
        [
          'POST',
          path,
          {
            model: { profileKey: 'studio', purpose: 'speech.synthesize', parameters: {} },
            synthesis,
            idempotencyKey: expect.stringMatching(/^ic003-[a-f0-9]{64}$/u),
          },
        ],
        ['GET', path + '/speech-2'],
      ])
    } finally {
      restore()
    }
  })
}
