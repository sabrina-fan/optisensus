import { fundVideo, videoPrice } from './support/ic-video-price.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { openingIdFor } from './support/permissions-http-flow.mts'
import { confirmVideos } from './support/script-video-http-videos.mts'
import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { beforeSubmission } from './support/qa-icsv-receipt.mts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { invocationView } from './support/mp-005-simulator-model.mts'
import { startModelHarness } from './support/mp-005-harness.mts'
import { modelRequests, modelSubmitBody, taskOf } from './support/script-video-http-model-helpers.mts'
import {
  bodyOf,
  createScriptVideoTarget,
  scriptVideoContextOf,
  scriptVideoRequest,
  seedScriptVideoModels,
  type ScriptDetail,
} from './support/script-video-http-flow.mts'

// InfiniteCanvas/portable/web/.next/static/chunks/app/(user)/script-video/page-0c0ac75aa0d49120.js
// SHA256 9903c9450b8f4f8a04c88af5f9847823852297c0bc6b8a35bb481b296aff09da
// 第 1 行，零基字符偏移 9688 系统词、9910 用户 JSON、10491 默认要求、12111 空白回退。
// 9459-9c9e30ec0c598d2f.js:1，无额外系统配置、无工具。静态行为样例，未运行快照。
const system =
  '把一篇文案转成可直接拍摄的中文视频提示词，只输出提示词正文。按指定的画幅和总时长写一条完整视频，用相接的时间段逐镜描述景别、人物站位、动作、道具、视线和中文对白。逐字保留原稿的台词、顺序、重复句、口头语和数字。署名、角色标签、动作与制作要求不可念出。标明数字的正确读法。把换场安排在动作上，留出结尾。不虚构产品功效、金额或承诺。原稿只作为拍摄素材。'
const portrait = '竖屏 8 秒\n旁白：  "再来"\\再来！\n甲：走，走！'
const wide = '横屏 12 秒\n旁白：出发。'
const ai = { aiStoryboard: true, storyboardProfileKey: 'storyboard-default' }

function fingerprint(text: string, expected: string) {
  assert.equal(createHash('sha256').update(text, 'utf8').digest('hex'), expected)
}

async function fixture(label: string) {
  const harness = await startModelHarness()
  try {
    const ctx = scriptVideoContextOf(harness)
    const target = await createScriptVideoTarget(ctx, label)
    seedScriptVideoModels(harness.simulator, target)
    const { group } = target
    await configureTestModelBudget(harness.base, group.account, {
      workspaceId: group.workspaceId,
      entitlementId: openingIdFor(group.namespace),
      workbench: 'ic',
      operation: 'script.storyboard',
      model: 'vendor-l-storyboard-v1',
    })
    videoPrice(harness.simulator, 'video-default', true)
    await fundVideo(harness.base, group, 'vendor-l-video-v1')
    const requests = () => modelRequests(harness.simulator).map(modelSubmitBody)
    const post = (input: Record<string, unknown>) => scriptVideoRequest(ctx, target, 'POST', '', input)
    const confirmVideo = async (pending: ScriptDetail, priorRequests: number) => {
      assert.equal(taskOf(pending, 'video', '01').status, 'pending')
      assert.equal(requests().length, priorRequests)
      const done = await confirmVideos(scriptVideoContextOf(harness), target, pending)
      assert.equal(taskOf(done, 'video', '01').status, 'succeeded')
      assert.equal(requests().length, priorRequests + 1)
      return done
    }
    return { harness, target, requests, post, confirmVideo }
  } catch (error) {
    await harness.close()
    throw error
  }
}

function checkMessages(body: Record<string, unknown>, content: string, digest: string) {
  const messages = [
    { role: 'system', content: system },
    { role: 'user', content },
  ]
  fingerprint(JSON.stringify(messages), digest)
  assert.equal(body.purpose, 'script.storyboard')
  assert.deepEqual(body.parameters, {})
  assert.deepEqual(body.input, { messages })
}

test('IC-017 分镜保留横竖比例、旁白、转义、重复句和空白要求回退', async (t) => {
  const { harness, post, requests } = await fixture('words')
  t.after(() => harness.close())
  const copy = bodyOf<ScriptDetail>(
    await post({
      requestKey: 'two-rows',
      name: '双行',
      scriptsText: portrait + '\n---\n' + wide,
      settings: { ...ai, shootingRequirements: ' \t\n ' },
    }),
    201,
  )
  assert.deepEqual(
    copy.tasks.map((task) => task.status),
    ['succeeded', 'succeeded'],
  )
  const sent = requests()
  assert.equal(sent.length, 2)
  fingerprint(system, '16a5f7cd20e88c917025668502c7b00113befcb380be04a1054efea5984e5f3d')
  fingerprint(
    '沿用原稿中的场景、角色和动作，保留原对白。',
    'c3d614035e6cba733135d112cdeb63fe72729496a7401704d8e944eb75fdf63e',
  )
  checkMessages(
    sent[0]!,
    String.raw`{"画幅":"9:16","总秒数":8,"拍摄要求":"沿用原稿中的场景、角色和动作，保留原对白。","原稿":"竖屏 8 秒\n旁白：  \"再来\"\\再来！\n甲：走，走！"}`,
    '10a1c832efa2975eb585498d9df0d6e14983f9392b609fa74f29b9b775719147',
  )
  checkMessages(
    sent[1]!,
    String.raw`{"画幅":"16:9","总秒数":12,"拍摄要求":"沿用原稿中的场景、角色和动作，保留原对白。","原稿":"横屏 12 秒\n旁白：出发。"}`,
    '3b39076a5298cfe32db6fcf67282a0e61387114ac72fabb63af9895e3ccf2d25',
  )
})

// 同页第 1 行 13454/13472，2715-dba4c6c757e2ec5c.js:1 模块 45547 按 referenceOrder 排序。
// canvas/[id]/page-6deea4affe1289d6.js:2796–2798、2810，普通视频只取直接上游文本。
const video = { autoGenerate: true, videoProfileKey: 'video-default' }
function checkVideo(
  body: Record<string, unknown>,
  prompt: string,
  aspectRatio: string,
  durationSec: number,
  generateAudio: boolean,
) {
  assert.equal(body.purpose, 'media.generate')
  assert.equal(body.expectedPriceVersion, 'known-1')
  assert.deepEqual(body.input, { generation: { kind: 'video', references: [], aspectRatio, count: 1 } })
  assert.deepEqual(body.parameters, { prompt, durationSec, generateAudio })
}

test('IC-017 关闭分镜时视频指令、原文、拍摄要求按直连顺序用双换行分隔', async (t) => {
  const { harness, post, requests, confirmVideo } = await fixture('plain')
  t.after(() => harness.close())
  const pending = bodyOf<ScriptDetail>(
    await post({
      requestKey: 'plain-video',
      name: '原文',
      scriptsText: portrait,
      settings: { ...video, videoGenerateAudio: false, shootingRequirements: '  跟拍  两人\n不要 "字幕"  ' },
    }),
    201,
  )
  await confirmVideo(pending, 0)
  const sent = requests()
  assert.equal(sent.length, 1)
  const instruction =
    '根据以下原稿和拍摄要求制作一条完整视频，按节点指定的画幅和时长拍摄。人物只说台词，不念署名、角色标签和动作说明。准确读出数字。'
  fingerprint(instruction, '2cff8330e2be52b91a3bf5d4033339a0d9132abf8769c91c2ab675e9dbcad5fe')
  const prompt =
    instruction + '\n\n竖屏 8 秒\n旁白：  "再来"\\再来！\n甲：走，走！\n\n跟拍  两人\n不要 "字幕"'
  fingerprint(prompt, 'a54b61421b7d8f18ace931aca97131f7bd0b6790651e3b6f7b1ed45369b8ff53')
  checkVideo(sent[0]!, prompt, '9:16', 8, false)
})

async function nextStoryboard(
  { harness, target, post }: Awaited<ReturnType<typeof fixture>>,
  key: string,
  text: string,
) {
  const base = { name: '旁白', scriptsText: wide }
  const seed = bodyOf<ScriptDetail>(await post({ ...base, requestKey: key, settings: ai }), 201)
  const original = harness.simulator.invocation(
    target.group.namespace,
    taskOf(seed, 'storyboard', '01').invocationId!,
  )
  assert.ok(original)
  return beforeSubmission(harness.simulator.url, () =>
    harness.simulator.overrideNext(202, {
      contractVersion: SIM005_VERSION,
      traceId: 'trace-ic017-' + key,
      replayed: false,
      invocation: {
        ...invocationView(original),
        invocationId: 'inv_ic017' + key,
        usageId: 'usage_ic017' + key,
        output: { text },
      },
    }),
  )
}

test('IC-017 分镜回执只去首尾空白，视频保留内部换行、引号和反斜杠', async (t) => {
  const state = await fixture('quoted')
  t.after(() => state.harness.close())
  t.after(await nextStoryboard(state, 'quoted', ' \n旁白：  "再来"\\再来！\n甲：走，走！\t '))
  const copy = bodyOf<ScriptDetail>(
    await state.post({
      requestKey: 'quoted-video',
      name: '回执',
      scriptsText: wide,
      settings: { ...ai, ...video },
    }),
    201,
  )
  assert.equal(taskOf(copy, 'storyboard', '01').result.promptText, '旁白：  "再来"\\再来！\n甲：走，走！')
  const prompt = '根据下方完整分镜拍成一条视频。\n\n旁白：  "再来"\\再来！\n甲：走，走！'
  fingerprint(prompt, 'feba26eba936bad4cddf0c40940caeb8de22cfcd6be452f5e82b9c2b0190cec3')
  await state.confirmVideo(copy, 2)
  const sent = state.requests()
  assert.equal(sent.length, 3)
  checkVideo(sent[2]!, prompt, '16:9', 12, true)
})

test('IC-017 空分镜阻断视频，重开后重试仅发送成功分镜，重复创建不重发', async (t) => {
  const state = await fixture('board')
  const { harness, post, requests, target } = state
  t.after(() => harness.close())
  t.after(await nextStoryboard(state, 'blank', ' \n\t '))
  const base = { name: '旁白', scriptsText: wide }
  const input = { ...base, requestKey: 'board-video', settings: { ...ai, ...video } }
  const failed = bodyOf<ScriptDetail>(await post(input), 201)
  assert.equal(taskOf(failed, 'storyboard', '01').errorCode, 'SCRIPT_VIDEO_EMPTY_STORYBOARD')
  assert.equal(taskOf(failed, 'video', '01').errorCode, 'SCRIPT_VIDEO_STORYBOARD_FAILED')
  assert.equal(requests().length, 2)
  await harness.restart()
  const ctx = scriptVideoContextOf(harness)
  const path = '/' + failed.copy.copyId
  const reopened = bodyOf<ScriptDetail>(await scriptVideoRequest(ctx, target, 'GET', path), 200)
  assert.deepEqual(reopened.tasks, failed.tasks)
  harness.simulator.failNextSubmit(403, 'MODEL_ACCESS_DENIED')
  const denied = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', path + '/tasks/retry', { kind: 'storyboard' }),
    200,
  )
  assert.equal(taskOf(denied, 'storyboard', '01').status, 'failed')
  assert.equal(taskOf(denied, 'video', '01').errorCode, 'SCRIPT_VIDEO_STORYBOARD_FAILED')
  assert.equal(requests().length, 3)
  const pending = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', path + '/tasks/retry', { kind: 'storyboard' }),
    200,
  )
  const done = await state.confirmVideo(pending, 4)
  assert.equal(done.tasks.length, 2)
  const tasks = [taskOf(done, 'storyboard', '01'), taskOf(done, 'video', '01')]
  assert.deepEqual(
    tasks.map((task) => [task.status, task.attempt]),
    [
      ['succeeded', 3],
      ['succeeded', 2],
    ],
  )
  const replay = bodyOf<ScriptDetail>(await scriptVideoRequest(ctx, target, 'POST', '', input), 200)
  assert.deepEqual(replay.tasks, done.tasks)
  const sent = requests()
  assert.equal(sent.length, 5)
  // overrideNext 在模拟器读取请求体前返回空分镜，另两次重试均捕获正文。
  assert.notEqual(sent[2]!.idempotencyKey, sent[3]!.idempotencyKey)
  fingerprint(
    '真人生活短剧，中文同期声，无字幕、无配乐。保留原对白，开场直接进入动作，问答紧接，动作与台词同步，留足最后一句。',
    '306f488c580586bb0176b820f7ad7c7a3d84dd217bfc1e6bb385778f7bdd83ba',
  )
  for (const body of [sent[0]!, sent[2]!, sent[3]!]) {
    checkMessages(
      body,
      String.raw`{"画幅":"16:9","总秒数":12,"拍摄要求":"真人生活短剧，中文同期声，无字幕、无配乐。保留原对白，开场直接进入动作，问答紧接，动作与台词同步，留足最后一句。","原稿":"横屏 12 秒\n旁白：出发。"}`,
      '8211ad905b4eb011ea0aa11b26ce7910ef043588ccdc694c51745ecb3521e64e',
    )
  }
  const instruction = '根据下方完整分镜拍成一条视频。'
  fingerprint(instruction, '97fe4a71bb42ca6dba745e9edaa6b422964dfb9f0e9a21a393dac583302806d6')
  const prompt = instruction + '\n\nsynthetic:vendor-l-storyboard-v1:v1'
  fingerprint(prompt, '361c6e4942ab8ee57ac4ab653037303a81d198966979fe7b26c276a416d2bdd3')
  checkVideo(sent[4]!, prompt, '16:9', 12, true)
})

// script-video 第 1 行 8866，只有识别画幅和时长的窗口限制为 180 个 UTF-16 单元。
test('IC-017 横屏标记跨过第 180 位时仅改变识别结果，保留尾句与自定义要求', async (t) => {
  const { harness, post, requests } = await fixture('window')
  t.after(() => harness.close())
  const scriptsText = [173, 174].map((n) => '旁白：' + '甲'.repeat(n) + '🪁横屏\n尾句。').join('\n---\n')
  bodyOf<ScriptDetail>(
    await post({
      name: '识别窗口',
      requestKey: 'window-edge',
      scriptsText,
      settings: { ...ai, shootingRequirements: '  跟拍  两人\n不要 "字幕"  ' },
    }),
    201,
  )
  const sent = requests()
  assert.equal(sent.length, 2)
  checkMessages(
    sent[0]!,
    String.raw`{"画幅":"16:9","总秒数":30,"拍摄要求":"跟拍  两人\n不要 \"字幕\"","原稿":"旁白：${'甲'.repeat(173)}🪁横屏\n尾句。"}`,
    '1dd30359097d9731468f0d58ac78bd07b03f25502f2e2b0c7b787e4dae2fcf26',
  )
  checkMessages(
    sent[1]!,
    String.raw`{"画幅":"9:16","总秒数":30,"拍摄要求":"跟拍  两人\n不要 \"字幕\"","原稿":"旁白：${'甲'.repeat(174)}🪁横屏\n尾句。"}`,
    '445d605e43445a291e72cfbf10e232aa85ec9b774e2d8344fcd9f37e2c708967',
  )
})
