import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultSpec, draftOfDetail, patchInputOf } from '../lib/popost-model.ts'
import { parseSpec } from '../lib/popost-parsers.ts'

test('IC-014 重开再保存保留参考片、混音策略、授权配置，非法模式不默默回退', () => {
  const dub = {
    mode: 'compatible',
    align: true,
    scene: 'Audio',
    volume: 65,
    sourceVersionId: 'ref',
    vadProfile: 'vad',
    separationProfile: null,
  }
  const spec = parseSpec({ ...defaultSpec(), dub })
  assert.ok(spec)
  const draft = draftOfDetail({ project: { name: '合成' }, version: { spec } })
  assert.deepEqual(patchInputOf({ project: { latestVersion: 3 } }, draft).spec?.dub, dub)
  assert.equal(parseSpec({ ...spec, dub: { ...dub, mode: 'unknown' } }), undefined)
  assert.deepEqual(parseSpec(defaultSpec()), defaultSpec())
})

import { dubCost, defaultDub, availableProfiles } from '../lib/ic-dub.ts'
import type { ModelCapability } from '../lib/model-settings-types.ts'
test('只为实际旁白镜头、分离、检测提示计费，原片无音轨跳过两项', () => {
  const d = defaultDub()
  assert.equal(d.mode, 'compatible')
  assert.deepEqual(dubCost(d, 70, 0, true), ['人声检测 1 次'])
  const separate = { ...d, mode: 'separate' as const, align: true }
  assert.deepEqual(dubCost(separate, 80, 0, true), ['人声分离 1 次'])
  assert.deepEqual(dubCost(separate, 80, 2, true), ['人声分离 1 次', '人声检测 1 次', '旁白合成 2 镜'])
  assert.deepEqual(dubCost(separate, 0, 1, true), ['人声检测 1 次', '旁白合成 1 镜'])
  assert.deepEqual(dubCost(separate, 80, 1, false), ['旁白合成 1 镜'])
  assert.deepEqual(dubCost(d, 0, 0, true), [])
})
test('只列出匹配能力、供应商和有效授权', () => {
  const p = {
    purpose: 'speech.vad',
    provider: 'volcengine-mediakit',
    available: true,
    authorization: { authorized: true, state: 'active', expiresAt: null },
  } as ModelCapability
  assert.deepEqual(
    availableProfiles(
      [
        p,
        { ...p, purpose: 'speech.analyze' },
        { ...p, provider: 'other' },
        { ...p, authorization: { ...p.authorization, expiresAt: '2020-01-01T00:00:00Z' } },
        { ...p, available: false },
      ],
      'speech.vad',
    ),
    [p],
  )
})

import { manifest } from './support/popost-model-fixtures.mts'
import { manifestFacts, createInputOf } from '../lib/popost-model.ts'
test('所有镜头已实录时，关闭无效的空旁白授权，保留原速与成片回执', () => {
  const spec = defaultSpec()
  spec.dub = { ...defaultDub(), sourceVersionId: 'ref', volume: 0 }
  spec.voice = { enabled: true, profileKey: null, voice: null, parameters: {} }
  spec.scenes.forEach((s) => (s.audioVersionId = 'take'))
  const body = createInputOf({ name: '实录', spec }, 'request')
  assert.equal(body.spec.voice.enabled, false)
  assert.equal(spec.voice.enabled, true)
  const facts = manifestFacts({
    scenes: [
      {
        ...manifest.scenes[0]!,
        voiceSource: 'uploaded',
        audio: { rate: 1, spokenSeconds: 2 },
        dub: { vad: { segments: [{}, {}], coverage: [{}] } },
      },
    ],
  })
  assert.match(facts.scenes[0]!.timing, /实录原速/)
  assert.match(facts.scenes[0]!.timing, /2 段.*1 段/)
})
