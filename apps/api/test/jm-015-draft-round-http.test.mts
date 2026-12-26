import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import {
  copyAppearance,
  editPrompt,
  jm015Base,
  promptView,
  readTask,
  restartTask,
} from './support/jm-015-flow.mts'
import { createTourTask, saveTour, tourRows } from './support/jm-007-tour-http-flow.mts'
import { taskOf } from './support/jm-http-flow.mts'
import { roundResponseOf } from './support/jm-015-round-support.mts'
import { runDraftScenario } from './support/jm-015-draft-scenario.mts'
import { runTemplateScenario } from './support/jm-015-template-scenario.mts'
import { runCopyScenario } from './support/jm-015-copy-scenario.mts'
import { runExportScenario } from './support/jm-015-export-scenario.mts'
import { runRoundScenario } from './support/jm-015-round-scenario.mts'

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

test('JM-015 同任务保存历史后重制：任务 ID 不变、历史下载、计划段、手改提示词、引用、预算支出授权、幂等与错路径', async () => {
  await runRoundScenario(jmContext(), env)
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
  assert.match(secondPrompt(await readTask(base, source.id)), /本段服装：红色连衣裙/)
  const copiedPrompt = secondPrompt(copy)
  assert.match(copiedPrompt, /本段服装：白色毛衣/)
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
  assert.equal(secondPrompt(next), copiedPrompt)
  const reset = taskOf(
    await editPrompt(base, copy.id, {
      expectedVersion: next.version,
      edits: [{ index: 1, text: '' }],
    }),
    200,
  )
  assert.equal(reset.segments[0]?.prompt, copy.segments[0]?.prompt)
  assert.equal(secondPrompt(reset), copiedPrompt)
})
