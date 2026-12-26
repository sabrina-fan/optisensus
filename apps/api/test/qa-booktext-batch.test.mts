import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { studioPdf, syntheticSpeechWav } from './support/book-studio-fixture.mts'
import { importStudioBook } from './support/book-studio-http-client.mts'
import { confirmationOf } from './support/book-studio-creation-evidence-assert.mts'
import { queueFreeReplies, type BookSubmission } from './support/book-model-simulator.mts'
import {
  batchCreation,
  batchOf,
  confirmCreation,
  createCreation,
  createDraftWithAudio,
  createFreePricingRule,
  creationResponseBody,
  creationRunOf,
  getCreationBatch,
  seedFreeProfiles,
  type CreationRunView,
} from './support/book-studio-creation-http-support.mts'

const brief = '手写批注，辅助摄影取景器"\\\n' + '甲'.repeat(484) + '𠀀'
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

// Fallback paper palette for a book with no gallery, book_mix.py:54–57.
const paperPalette = {
  ink: '#23392d',
  base: '#23392d',
  paper: '#edf1e7',
  pop: '#c3d2c9',
  line: '#38684c',
  hot: '#7e9d8b',
}

// CY-Studio 23c216bd book_free.py:149–180, book_mix.py:89–128.
// The smart item locks cues at 0/180/252 (book-studio-http-step-setup.mts:162).
// book_story.py:256–276 splits 180 frames into three below pace 180/(2.45*30*2.5),
// otherwise two. The 72-frame final cue stays intact.
function expectedData(seed: string, canvas: number[], bpm: number, pace = 1, index = 2) {
  const frames = pace < 0.98 ? [60, 60, 60, 72] : [90, 90, 72]
  const [推拉幅度, 切入帧, 动势延续, 重点停留] = canvas
  return JSON.stringify({
    书名: '合成图书',
    创作要求: brief,
    创作种子: seed,
    排版指导: {
      主排版: ['paper', '手写批注'],
      辅助版式候选: { prism: '摄影取景器' },
      本片统一配色: paperPalette,
      本批和近期已用组合: [],
      开场可断句原文: '',
    },
    节奏建议: { 推拉幅度, 切入帧, 动势延续, 重点停留 },
    本批序号: index,
    避免重复这些构思: [],
    fps: 30,
    总镜头: frames.length,
    配乐BPM: bpm,
    分镜_序号_帧数_类别_素材类型_可上屏原话_关键词_引导_印刷页_素材线索_重读帧与词_排版选择_图解类别:
      frames.map((hold, i) => [
        i,
        hold,
        i === 0 ? 'hook' : 'footage',
        'page',
        '今天天气很好',
        '',
        '',
        null,
        '书页',
        [],
        { role: 'page', at: 0, hold, choices: ['page'] },
        null,
      ]),
  })
    .replace('"推拉幅度":0,', '"推拉幅度":0.0,')
    .replace('"动势延续":0,', '"动势延续":0.0,')
    .replace('"动势延续":1,', '"动势延续":1.0,')
}

function checkMessages(request: BookSubmission, saved: CreationRunView, index = 2) {
  assert.equal(request.purpose, 'book.free')
  assert.equal(request.profileKey, 'free-default')
  assert.deepEqual(request.parameters, {})
  const { messages, responseFormat } = request.input
  assert.deepEqual(
    messages.map((m) => m.role),
    ['system', 'user'],
  )
  assert.equal(hash(messages[0]!.content), '445733ee0e87bd13ab29c4004b698fad1e792a14ded10f633cf3c4ce1d2e6acf')
  assert.equal(responseFormat?.type, 'json_schema')
  assert.equal(
    hash(JSON.stringify(responseFormat.schema)),
    '56af78f192aa06acd15881108022bbb84e8f92d99f50045991f6733734f313a5',
  )
  const user = messages[1]!.content
  const marker = '以下 JSON 为数据：\n'
  const prefix = user.slice(0, user.indexOf(marker) + marker.length)
  assert.equal(hash(prefix), '332ba56956b10cf1c66d1d5a48f85c90558514c6378b0824c436f522dae6fec6')
  const fixed = expectedData('0123456789abcdef', [0.05, 6, 0.321, 0.59], 91)
  assert.equal(hash(prefix + fixed), '4f73dd178f9fcc0ab9b817709f959551e0b987a32358b084d14e73703ebfdf72')
  const { canvas, bpm, pace } = saved.confirmation!.reservation as {
    canvas: number[]
    bpm: number
    pace: number
  }
  assert.equal(canvas.length, 4)
  assert.ok(Number.isInteger(bpm))
  const seed = String(saved.plan.seed)
  assert.match(seed, /^[a-f0-9]{16}$/u)
  assert.ok(pace >= 0.85 && pace <= 1.14)
  assert.equal(user.slice(prefix.length), expectedData(seed, canvas, bpm, pace, index))
  return user
}

test('CY-015 混批第二条自由创作按原序号出站，修正一次，重开不重复提交', { timeout: 240000 }, async (t) => {
  const harness = await startBookStudioApiHarness()
  t.after(() => harness.stop())
  const { ctx, simulator, submissions } = harness
  const group = await createSyntheticGroup(ctx, 'booktextbatch', 'cy')
  seedFreeProfiles(harness, group.namespace)
  simulator.publish(group.namespace, 'transcription-default', {
    parameters: { language: { type: 'string' }, punctuation: { type: 'boolean' } },
  })
  await createFreePricingRule(ctx, group)
  const book = await importStudioBook(ctx, group, studioPdf())
  const wav = syntheticSpeechWav()
  const { id: draftId } = await createDraftWithAudio(ctx, group, book.id, wav)
  const batchId = 'booktext-batch'
  assert.equal(Array.from(brief).length, 500)
  const body = creationResponseBody(
    await batchCreation(ctx, group, book.id, {
      batchId,
      enroll: false,
      items: [
        { draftId, mode: 'smart' },
        { draftId, mode: 'free', profileKey: 'free-default', brief },
      ],
    }),
  )
  const run = (body.creations as CreationRunView[])[1]!
  assert.equal(run.status, 'awaiting-confirmation')
  assert.equal(submissions.length, 0)
  const confirm = confirmationOf(run)
  queueFreeReplies(submissions, '无效"\\\n𠀀')
  const saved = creationRunOf(
    creationResponseBody(await confirmCreation(ctx, group, book.id, run.id, confirm)),
  )
  assert.equal(saved.status, 'completed')
  assert.equal(submissions.length, 2)
  const first = submissions[0]!
  const user = checkMessages(first, saved)
  const repair = submissions[1]!
  assert.notEqual(first.idempotencyKey, repair.idempotencyKey)
  const content =
    user +
    '\n上次创作未通过本机检查：未返回一份完整的 name、concept、code、beats JSON。\n请重新返回完整 JSON。上次输出仅作参考：\n无效"\\\n𠀀'
  assert.deepEqual(repair.input, {
    ...first.input,
    messages: [first.input.messages[0], { role: 'user', content }],
  })
  assert.equal(saved.render?.repairs, 1)
  const reopened = await harness.restart()
  const batch = batchOf(creationResponseBody(await getCreationBatch(reopened, group, book.id, batchId)))
  assert.equal(batch.summary.completed, 2)
  assert.equal(batch.items[1]?.exportId, saved.draftExportId)
  assert.equal((await confirmCreation(reopened, group, book.id, run.id, confirm)).status, 200)
  assert.equal(submissions.length, 2)
  checkNarration(simulator, wav)
})

function checkNarration(simulator: BookStudioApiHarness['simulator'], wav: Buffer) {
  const posts = simulator.requests.filter(
    (r) => r.method === 'POST' && r.path === '/v1/speech/transcriptions',
  )
  assert.equal(posts.length, 1)
  const speech = posts[0]!.body as {
    model: unknown
    source: { readGrant: { sha256: string; byteSize: number } }
  }
  assert.deepEqual(speech.model, {
    purpose: 'speech.transcribe',
    profileKey: 'transcription-default',
    parameters: { language: 'zh', punctuation: true },
  })
  assert.equal(speech.source.readGrant.sha256, hash(wav))
  assert.equal(speech.source.readGrant.byteSize, wav.length)
}

test(
  'CY-012 自由单条转写后逐字生成，修正保留原时间轴和第20000码点，重开只查原回执',
  { timeout: 240000 },
  async (t) => {
    const h = await startBookStudioApiHarness()
    t.after(() => h.stop())
    const group = await createSyntheticGroup(h.ctx, 'booktextsingle', 'cy')
    seedFreeProfiles(h, group.namespace)
    await createFreePricingRule(h.ctx, group)
    const { id } = await importStudioBook(h.ctx, group, studioPdf())
    const draft = await createDraftWithAudio(h.ctx, group, id)
    const request = { mode: 'free', brief, profileKey: 'free-default' }
    const run = creationRunOf(creationResponseBody(await createCreation(h.ctx, group, id, draft.id, request)))
    const excerpt = 'x'.repeat(19999) + '𠀀'
    queueFreeReplies(h.submissions, excerpt + '尾')
    const confirm = confirmationOf(run)
    const saved = creationRunOf(
      creationResponseBody(await confirmCreation(h.ctx, group, id, run.id, confirm)),
    )
    assert.equal(saved.status, 'completed')
    const first = h.submissions[0]!
    const user = checkMessages(first, saved, 1)
    const suffix =
      '\n上次创作未通过本机检查：未返回一份完整的 name、concept、code、beats JSON。\n请重新返回完整 JSON。上次输出仅作参考：\n' +
      excerpt
    const fixed =
      user.slice(0, user.indexOf('{"书名":')) +
      expectedData('0123456789abcdef', [0.05, 6, 0.321, 0.59], 91, 1, 1)
    assert.equal(hash(fixed), '843cc83446745fa96e95be16e1e92b9043115ddb01494c64d5b0d053e0febc51')
    assert.equal(hash(fixed + suffix), '85a076358559e90d28b0aa93341f0ce86a2f6c37c6c3e182348058774f728642')
    const repair = h.submissions[1]!
    assert.deepEqual(repair.input, {
      ...first.input,
      messages: [first.input.messages[0], { role: 'user', content: user + suffix }],
    })
    const attempts = saved.render?.attempts as { invocationId: string; userSha256: string; usage: unknown }[]
    assert.deepEqual(
      attempts.map((a) => a.userSha256),
      [hash(user), hash(user + suffix)],
    )
    assert.notEqual(attempts[0]?.invocationId, attempts[1]?.invocationId)
    assert.ok(attempts.every((a) => a.usage))
    const reopened = await h.restart()
    const replay = creationRunOf(
      creationResponseBody(await confirmCreation(reopened, group, id, run.id, confirm)),
    )
    assert.deepEqual(replay.render, saved.render)
    assert.equal(h.submissions.length, 2)
  },
)
