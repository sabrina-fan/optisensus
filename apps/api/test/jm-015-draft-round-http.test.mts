import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import {
  copyAppearance,
  createParkTask,
  editPrompt,
  exportEditScript,
  jm015Base,
  promptView,
  readTask,
  restartTask,
} from './support/jm-015-flow.mts'
import { createTourTask, saveTour, tourRows } from './support/jm-007-tour-http-flow.mts'
import { assertJmError, taskOf, updateTask } from './support/jm-http-flow.mts'
import { roundResponseOf } from './support/jm-015-round-support.mts'
import { runDraftScenario } from './support/jm-015-draft-scenario.mts'
import { runTemplateScenario } from './support/jm-015-template-scenario.mts'
import { runCopyScenario } from './support/jm-015-copy-scenario.mts'
import { runExportScenario } from './support/jm-015-export-scenario.mts'
import { runRoundScenario } from './support/jm-015-round-scenario.mts'
import { safeSegmentSnapshot } from '../src/jm/round-views.ts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '即梦草稿模板复用与复制换装 API',
    media: true,
    models: true,
  })
})

after(async () => {
  await env?.stop()
})

function jmContext(): PermissionContext {
  return {
    client: createApiClient(env.base),
    authUrl: env.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: env.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => env.running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

test('JM-015 编辑草稿按任务持久化、幂等、旧稿不覆盖新稿、跨任务拒绝且不改动正式任务', async () => {
  await runDraftScenario(await jm015Base(jmContext(), env, 'draft'))
})

test('JM-015 素材模板保存与套用核对：素材来自模板，文案、语速、预算、分段与提示词保持，删除恢复与锁定校验', async () => {
  await runTemplateScenario(await jm015Base(jmContext(), env, 'template'))
})

test('JM-015 复制换装不继承原消耗、手改提示词或越权引用，旧任务保持可打开', async () => {
  await runCopyScenario(await jm015Base(jmContext(), env, 'copy'))
})

test('JM-015 带版本剪辑稿导出与任务、计划分段、提示词、参考、预算及只读权限一致并过滤敏感字段', async () => {
  await runExportScenario(await jm015Base(jmContext(), env, 'export'))
})

test('JM-015 轮次快照仅保留分段公开字段，不持久化内部或供应商字段', () => {
  const snapshot = safeSegmentSnapshot([
    {
      index: 1,
      text: '合成台词',
      duration: 9,
      status: 'complete',
      cost: 12,
      file: 'segment-1.mp4',
      prompt: '合成提示词',
      prompt_override: '手改提示词',
      actorUserId: 'user_internal',
      ownerNamespace: 'ns_internal',
      objectKey: 'objects/private.mp4',
      platformVersionId: 'version_internal',
      credentialAlias: 'credential_internal',
      providerOptions: { token: 'provider_internal' },
    },
  ])
  assert.deepEqual(snapshot, [
    {
      index: 1,
      text: '合成台词',
      duration: 9,
      status: 'complete',
      cost: 12,
      file: 'segment-1.mp4',
      prompt: '合成提示词',
      prompt_override: '手改提示词',
    },
  ])
  assert.doesNotMatch(JSON.stringify(snapshot), /internal|private|version_internal/)
})

test('JM-015 同任务保存历史后重制：任务 ID 不变、历史下载、计划段、手改提示词、引用、预算支出授权、幂等与错路径', async () => {
  await runRoundScenario(jmContext(), env)
})

function daylightFor(id: string, key: string) {
  const seed = Number.parseInt(
    createHash('sha256')
      .update(id + key)
      .digest('hex')
      .slice(0, 8),
    16,
  )
  return seed % 2 === 1 ? '晴天下午的温和自然光线' : '晴天早晨的清透柔和光线'
}

test('JM-015 首轮、复制、重制与剪辑稿使用各自的任务日光和服装', async () => {
  const base = await jm015Base(jmContext(), env, 'tour-light')
  const source = await createTourTask(base, { wardrobe: '深绿色外套' })
  const first = String(source.segments[0]?.prompt)
  assert.ok(first.includes('本段唯一服装：深绿色外套。'))
  assert.ok(first.includes(daylightFor(source.id, source.round_key)))
  const copy = taskOf(
    await copyAppearance(base, source.id, {
      expectedVersion: source.version,
      wardrobe: '彩色布衣',
    }),
  )
  const copied = String(copy.segments[0]?.prompt)
  assert.ok(copied.includes('本段唯一服装：彩色布衣。'))
  assert.ok(copied.includes(daylightFor(copy.id, copy.round_key)))
  const exportView = await exportEditScript(base, copy.id)
  assert.equal(exportView.status, 200)
  const exported = exportView.body as {
    export: { planned_segments: { prompt: string; auto_prompt: string }[] }
  }
  assert.equal(exported.export.planned_segments[0]?.prompt, copied)
  assert.equal(exported.export.planned_segments[0]?.auto_prompt, copied)
  const previous = await readTask(base, source.id)
  assert.equal(previous.segments[0]?.prompt, first)
})

test('JM-015 带看换装、手改和重制都使用带看路线，复制不改原稿，重置恢复当前服装', async () => {
  const base = await jm015Base(jmContext(), env, 'copy-tour')
  const source = await createTourTask(base)
  const plan = tourRows()
  plan[1] = { ...plan[1], outfit_mode: 'custom', outfit_custom: '红色连衣裙', notes: '检查样品' }
  const planned = taskOf(await saveTour(base, source.id, { expectedVersion: source.version, plan }), 200)
  const copy = taskOf(
    await copyAppearance(base, source.id, {
      expectedVersion: planned.version,
      segmentOutfits: [{ index: 2, outfitMode: 'custom', outfitCustom: '白色毛衣' }],
    }),
  )
  function secondPrompt(task: typeof copy): string {
    const prompt = task.segments[1]?.prompt
    assert.ok(typeof prompt === 'string')
    assert.match(prompt, /整组场景风格/)
    assert.match(prompt, /检查样品/)
    return prompt
  }
  assert.match(secondPrompt(await readTask(base, source.id)), /本段唯一服装：红色连衣裙/)
  const copiedPrompt = secondPrompt(copy)
  assert.match(copiedPrompt, /本段唯一服装：白色毛衣/)
  assert.doesNotMatch(copiedPrompt, /红色连衣裙/)
  const response = await promptView(base, copy.id)
  assert.equal(response.status, 200)
  const view = response.body as { segments: { prompt: string; auto_prompt: string }[] }
  assert.equal(view.segments[1]?.prompt, copiedPrompt)
  assert.equal(view.segments[1]?.auto_prompt, copiedPrompt)
  const edited = taskOf(
    await editPrompt(base, copy.id, {
      expectedVersion: copy.version,
      edits: [{ index: 1, text: '保留手改镜头' }],
    }),
    200,
  )
  assert.equal(secondPrompt(edited), copiedPrompt)
  const { task: next } = roundResponseOf(
    await restartTask(base, copy.id, {
      id: copy.id,
      confirmed: true,
      mode: 'reuse',
      request_key: 'rk-tour',
      expectedVersion: edited.version,
    }),
  )
  assert.equal(next.segments[0]?.prompt, '保留手改镜头')
  const light = daylightFor(copy.id, copy.round_key)
  const newLight = daylightFor(next.id, next.round_key)
  assert.ok(copiedPrompt.includes(light))
  assert.equal(secondPrompt(next), copiedPrompt.replace(light, newLight))
  const reset = taskOf(
    await editPrompt(base, copy.id, {
      expectedVersion: next.version,
      edits: [{ index: 1, text: '' }],
    }),
    200,
  )
  assert.equal(reset.segments[0]?.prompt, String(copy.segments[0]?.prompt).replace(light, newLight))
  assert.equal(secondPrompt(reset), copiedPrompt.replace(light, newLight))
})

test('JM-007 带看换词须明确编辑，单改时长保留自定义词', async () => {
  const base = await jm015Base(jmContext(), env, 'carry-save')
  const source = await createTourTask(base)
  const custom = '原检验区镜头'
  const edited = taskOf(
    await editPrompt(base, source.id, {
      expectedVersion: source.version,
      edits: [{ index: 2, text: custom }],
    }),
    200,
  )
  const { id, name, scene, speed, budget, script } = edited
  const segments = edited.segments.map(({ text, duration }) => ({ text, duration }))
  segments[1]!.duration = 19
  const save = (expectedVersion: number, extra = {}) =>
    updateTask(base.ctx, base.group, base.project, id, {
      name,
      scene,
      speed,
      budget,
      script,
      segments,
      expectedVersion,
      ...extra,
    })
  const timed = taskOf(await save(edited.version), 200)
  assert.equal(timed.segments[1]?.prompt, custom)
  segments[1]!.text = '接下来到展台看看今天的新样品。'
  assertJmError(await save(timed.version), base.group, 422, 'JM_SEGMENTS_INVALID')
  assertJmError(
    await save(timed.version, { prompt_edits: [{ index: 1, text: '其他镜头' }] }),
    base.group,
    422,
    'JM_SEGMENTS_INVALID',
  )
  const current = await readTask(base, id)
  assert.equal(current.version, timed.version)
  assert.deepEqual(current.segments, timed.segments)
  const saved = taskOf(await save(timed.version, { prompt_edits: [{ index: 2, text: '展台镜头' }] }), 200)
  assert.equal(saved.segments[1]?.text, segments[1]?.text)
  assert.equal(saved.segments[1]?.prompt, '展台镜头')
  assert.equal(saved.segments[1]?.prompt_override, '展台镜头')
  segments[1]!.text = '现在到样品区。'
  const reset = taskOf(
    await save(saved.version, { script: saved.script, prompt_edits: [{ index: 2, text: '' }] }),
    200,
  )
  assert.equal(reset.segments[1]?.prompt_override, undefined)
  assert.match(String(reset.segments[1]?.prompt), /现在到样品区。/u)
})

for (const kind of ['narration', 'tour']) {
  test(`JM-015 ${kind} 重制换词拒绝串词，同键恢复先于新分段校验`, async () => {
    const base = await jm015Base(jmContext(), env, `carry-round-${kind}`)
    const source = kind === 'tour' ? await createTourTask(base) : await createParkTask(base)
    const edited = taskOf(
      await editPrompt(base, source.id, {
        expectedVersion: source.version,
        edits: [{ index: 2, text: '检验区镜头' }],
      }),
      200,
    )
    const segments = edited.segments.map(({ text, duration }) => ({ text, duration }))
    const body = {
      id: source.id,
      confirmed: true,
      mode: 'reuse',
      request_key: 'rk-first',
      expectedVersion: edited.version,
      segments,
    }
    const first = roundResponseOf(await restartTask(base, source.id, body))
    assert.equal(first.task.segments[1]?.prompt, '检验区镜头')
    segments[1]!.text = '来到展厅看样品。'
    const replay = roundResponseOf(await restartTask(base, source.id, body))
    assert.equal(replay.unchanged, true)
    assert.deepEqual(replay.rounds, first.rounds)
    const rejected = await restartTask(base, source.id, {
      ...body,
      request_key: 'rk-second',
      expectedVersion: first.task.version,
    })
    assertJmError(rejected, base.group, 422, 'JM_SEGMENTS_INVALID')
    assert.equal((await readTask(base, source.id)).version, first.task.version)
  })
}
