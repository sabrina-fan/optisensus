import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseCreateTemplateBody } from '../src/gallery/policy-template.ts'
import { mixSound } from '../src/sound/mix.ts'
import { validateSoundSnapshot } from '../src/sound/plan.ts'
import { externalOf, planOf } from './support/sound-domain-fixtures.mts'

test('CY-DATA · 图鉴保留补充库的类型与完整说明', () => {
  for (const [library, kind] of [
    ['hyperframes', 'effect'],
    ['prompts', 'reference'],
    ['code', 'engine'],
    ['juzu', 'engine'],
  ]) {
    const note = '例'.repeat(524)
    const input = {
      name: '模板',
      style: { library, kind, note, family: '方向', name: '模板' },
      cover: { source: 'catalog', label: '目录' },
      authorization: { status: 'authorized', scope: '合成', licenseId: 'qa' },
    }
    const r = parseCreateTemplateBody(input)
    assert.ok(r.ok && r.value.source.kind === 'snapshot')
    assert.equal(r.value.source.snapshot.style.note, note)
    assert.equal(
      parseCreateTemplateBody({ ...input, style: { ...input.style, note: note + '例' } }).ok,
      false,
    )
  }
})

test('CY-DATA · 配乐替换保留动作与口播，缺音轨、重复或未授权时拒绝', () => {
  const music = externalOf({ actionId: 'music' })
  const plan = planOf({ profile: 'off', externalSounds: [music] })
  assert.deepEqual(validateSoundSnapshot(plan).plan, plan)
  assert.equal(plan.cues.length, 0)
  const voice = new Float32Array(192000).fill(0.1)
  const render = (pcm?: Float32Array) =>
    mixSound({ plan, voice, externalTracks: pcm ? new Map([['music', pcm]]) : new Map() })
  assert.throws(() => render())
  assert.throws(() => render(new Float32Array(1)))
  const a = render(new Float32Array(96000).fill(0.2))
  const b = render(new Float32Array(96000).fill(-0.2))
  assert.equal(a.mixed.length, 192000)
  assert.equal(a.analysis.voicePreserved, true)
  for (const i of [48000, 144000]) assert.ok(a.mixed[i]! > b.mixed[i]!)
  for (const externalSounds of [
    [music, music],
    [{ ...music, license: 'Mixkit' }],
    [{ ...music, actionId: 'other' }],
  ]) {
    assert.throws(() => planOf({ profile: 'off', externalSounds }))
  }
})
