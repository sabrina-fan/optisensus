import assert from 'node:assert/strict'
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import {
  oneClickStudioDraft,
  updateStudioDraft,
  uploadStudioAudio,
  importStudioBook,
  lockStudioDraft,
  studioDetailOf,
} from './support/book-studio-http-client.mts'
import {
  batchCreation,
  batchOf,
  creationResponseBody,
  retryCreationBatch,
  createDraftWithAudio,
} from './support/book-studio-creation-http-support.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import { studioPdf, syntheticSpeechWav, STUDIO_REVISED_SCRIPT } from './support/book-studio-fixture.mts'

let harness: BookStudioApiHarness
let ctx: BookStudioApiHarness['ctx']
let casRoot: string
before(async () => {
  casRoot = await mkdtemp(join(tmpdir(), 'cy-voice-'))
  harness = await startBookStudioApiHarness({ apiEnv: { OPTISENSUS_CREATION_CAS_ROOT: casRoot } })
  ctx = harness.ctx
})
after(async () => {
  await harness?.stop()
  if (casRoot) await rm(casRoot, { recursive: true, force: true })
})

async function prepare(name: string) {
  harness.simulator.setSpeechScenario(undefined)
  const group = await createSyntheticGroup(ctx, name, 'cy')
  harness.simulator.publish(group.namespace, 'transcription-default', {
    parameters: { language: { type: 'string' }, punctuation: { type: 'boolean' } },
  })
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const offset = harness.simulator.requests.length
  return {
    group,
    bookId: book.id,
    draft,
    oneClick: () => oneClickStudioDraft(ctx, group, book.id, draft.id),
    lock: () => lockStudioDraft(ctx, group, book.id, draft.id),
    async restart() {
      ctx = await harness.restart()
    },
    posts: () =>
      harness.simulator.requests
        .slice(offset)
        .filter((entry) => entry.method === 'POST' && entry.path === '/v1/speech/transcriptions')
        .map((entry) => entry.body as { idempotencyKey: string; model: unknown }),
  }
}

test('同稿同版受理成功后丢失有效回执，重启只取回原转写', async () => {
  const flow = await prepare('voice-lost')
  const sim = harness.simulator
  sim.setSpeechScenario({ submitStatus: 'succeeded' })
  // 模拟器已按键落单，返回的 202 缺失可用任务号。
  sim.setSpeechExtra({ transcriptionId: null })
  assertError(await flow.lock(), 502, 'BOOK_SPEECH_FAILED')
  sim.setSpeechExtra(undefined)
  await flow.restart()
  sim.setSpeechScenario({ submitStatus: 'failed' })
  const recovered = await flow.lock()
  const posts = flow.posts()
  assert.equal(posts.length, 2)
  assert.equal(posts[1]!.idempotencyKey, posts[0]!.idempotencyKey)
  assert.deepEqual(posts[0]!.model, {
    purpose: 'speech.transcribe',
    profileKey: 'transcription-default',
    parameters: { language: 'zh', punctuation: true },
  })
  assert.equal(studioDetailOf(recovered).drafts[0]?.locked?.frames, 252)
  studioDetailOf(await flow.lock())
  assert.equal(flow.posts().length, 2)
})

test('已确认失败和取消后各开启新一轮，重启可恢复新一轮的未知结果', async () => {
  const flow = await prepare('voice-terminal')
  const sim = harness.simulator
  sim.setSpeechScenario({ steps: ['failed'] })
  assertError(await flow.lock(), 502, 'BOOK_SPEECH_FAILED')
  sim.setSpeechScenario({ submitStatus: 'cancelled' })
  assertError(await flow.lock(), 502, 'BOOK_SPEECH_FAILED')
  sim.setSpeechScenario({ submitStatus: 'succeeded' })
  sim.setSpeechExtra({ transcriptionId: null })
  assertError(await flow.lock(), 502, 'BOOK_SPEECH_FAILED')
  sim.setSpeechExtra(undefined)
  await flow.restart()
  const result = await flow.lock()
  const keys = flow.posts().map((post) => post.idempotencyKey)
  assert.equal(new Set(keys.slice(0, 3)).size, 3)
  assert.equal(keys[2], keys[3])
  studioDetailOf(result)
})

function sentenceOnly(beginMs: number | null, endMs: number | null) {
  const text = '今天天氣很好。'
  const simplifiedText = '今天天气很好。'
  const normalizedText = '今天天气很好'
  const sentence = {
    text,
    simplifiedText,
    normalizedText,
    beginMs,
    endMs,
    timingGap: beginMs === null,
    timingReason: beginMs === null ? 'missing_sentence_timing' : null,
    words: [],
  }
  return {
    schemaVersion: '1.0',
    text: [text, text].join('\n'),
    simplifiedText: [simplifiedText, simplifiedText].join('\n'),
    normalizedText: normalizedText.repeat(2),
    sentences: [
      { ...sentence, index: 0 },
      { ...sentence, index: 1, beginMs: beginMs === null ? null : 6000, endMs: endMs === null ? null : 8400 },
    ],
    timingGaps: [0, 1].map((sentenceIndex) => ({
      sentenceIndex,
      wordIndex: null,
      reason: 'word_timestamps_missing',
      text,
    })),
    sentenceCount: 2,
    wordCount: 0,
    gapCount: 2,
    repeatedLinesPreserved: true,
  }
}

test('仅整段文字不能绑定，句级回执按句首保留前导静音、重复句与末字', async () => {
  const flow = await prepare('voice-sentence')
  const sim = harness.simulator
  sim.setSpeechScenario({ timeline: sentenceOnly(null, null) })
  assertError(await flow.lock(), 502, 'BOOK_SPEECH_FAILED')
  sim.setSpeechScenario({ timeline: sentenceOnly(500, 2400) })
  const locked = studioDetailOf(await flow.lock()).drafts[0]?.locked
  assert.deepEqual(locked?.captions, [
    { from: 15, to: 180, text: '今天天气很好。' },
    { from: 180, to: 252, text: '今天天气很好。' },
  ])
  assert.equal(locked?.match, 1)
  assert.equal(flow.posts().length, 2)
})

test('错版回执不绑定也不缓存，恢复后仍查原单', async () => {
  const flow = await prepare('voice-mixed')
  const sim = harness.simulator
  sim.setSpeechExtra({ source: { objectVersion: 'another-version', sha256: 'f'.repeat(64), byteSize: 18 } })
  const wrong = await flow.lock()
  sim.setSpeechExtra(undefined)
  assertError(wrong, 502, 'BOOK_SPEECH_FAILED')
  studioDetailOf(await flow.lock())
  const posts = flow.posts()
  assert.equal(posts.length, 2)
  assert.equal(posts[0]?.idempotencyKey, posts[1]?.idempotencyKey)
})

test('CY-015 批量受理后缺失回执，单条补交取回同一转写并完成出片', async () => {
  const flow = await prepare('voice-batch')
  const { group, bookId, draft } = flow
  const batchId = 'cy015-voice-recover'
  const sim = harness.simulator
  sim.setSpeechScenario({ submitStatus: 'succeeded' })
  sim.setSpeechExtra({ transcriptionId: null })
  const first = await batchCreation(ctx, group, bookId, {
    batchId,
    items: [{ draftId: draft.id, mode: 'smart' }],
  })
  sim.setSpeechExtra(undefined)
  const failed = batchOf(creationResponseBody(first, 200))
  assert.equal(failed.items[0]?.errorCode, 'BOOK_SPEECH_FAILED')
  sim.setSpeechScenario({ submitStatus: 'failed' })
  const retried = await retryCreationBatch(ctx, group, bookId, batchId, { body: { items: [1] } })
  const completed = batchOf(creationResponseBody(retried, 200))
  assert.equal(completed.items[0]?.status, 'completed')
  assert.equal(completed.items[0]?.attempts, 2)
  const posts = flow.posts()
  assert.equal(posts.length, 2)
  assert.equal(posts[0]?.idempotencyKey, posts[1]?.idempotencyKey)
})

test('改稿保留原音频、重传配音、发布模型、改变授权边界分别开启新一轮', async () => {
  const flow = await prepare('voice-revision')
  const { group, bookId, draft } = flow
  const first = studioDetailOf(await flow.lock()).drafts[0]!
  const updated = studioDetailOf(
    await updateStudioDraft(ctx, group, bookId, draft.id, {
      revision: first.revision,
      script: STUDIO_REVISED_SCRIPT,
    }),
  ).drafts[0]!
  assert.equal(updated.audio?.versionId, first.audio?.versionId)
  const revised = studioDetailOf(await flow.lock()).drafts[0]!
  assert.equal(revised.locked?.captions.at(-1)?.text, '今天天气很好！')
  studioDetailOf(
    await uploadStudioAudio(ctx, group, bookId, draft.id, {
      revision: revised.revision,
      bytes: syntheticSpeechWav(8.5),
    }),
  )
  assert.equal(studioDetailOf(await flow.lock()).drafts[0]?.locked?.frames, 255)
  const sim = harness.simulator
  sim.publish(group.namespace, 'transcription-default', { modelId: 'replacement' })
  studioDetailOf(await flow.lock())
  sim.setAuthorization(
    group.namespace,
    'transcription-default',
    'active',
    new Date(Date.now() + 600000).toISOString(),
  )
  studioDetailOf(await flow.lock())
  studioDetailOf(await flow.lock())
  const posts = flow.posts()
  assert.equal(posts.length, 5)
  assert.equal(new Set(posts.map((post) => post.idempotencyKey)).size, 5)
})

async function cacheFiles() {
  const root = join(casRoot, 'objects')
  const files = await readdir(root, { recursive: true, withFileTypes: true }).catch(() => [])
  return files.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name))
}

test('相同音频跨业主隔离，错置的有效缓存必须按本业主原键回源', async () => {
  const first = await prepare('voice-a')
  const second = await prepare('voice-b')
  assert.notEqual(first.group.namespace, second.group.namespace)
  assert.equal(first.draft.audio?.sha256, second.draft.audio?.sha256)
  const before = await cacheFiles()
  studioDetailOf(await first.lock())
  const afterFirst = await cacheFiles()
  const source = afterFirst.find((file) => !before.includes(file))
  harness.simulator.setSpeechScenario({ timeline: sentenceOnly(500, 2400) })
  const locked = studioDetailOf(await second.lock()).drafts[0]?.locked
  assert.equal(locked?.captions[0]?.from, 15)
  const target = (await cacheFiles()).find((file) => !afterFirst.includes(file))
  assert.ok(source && target)
  await copyFile(source, target)
  const recovered = studioDetailOf(await second.lock()).drafts[0]?.locked
  assert.deepEqual(recovered?.captions, locked.captions)
  const keys = first.posts().map((post) => post.idempotencyKey)
  assert.equal(keys.length, 3)
  assert.notEqual(keys[0], keys[1])
  assert.equal(keys[1], keys[2])
})

test('句级保留末字、词表缺末字时按词首定位，末字仍计入对齐', async () => {
  const flow = await prepare('voice-tail')
  const timeline = sentenceOnly(0, 2400)
  const sentences = timeline.sentences.map((sentence) => ({
    ...sentence,
    words: [
      {
        index: 0,
        text: '今天天氣很',
        simplifiedText: '今天天气很',
        normalizedText: '今天天气很',
        punctuation: '',
        simplifiedPunctuation: '',
        confidence: null,
        timingGap: false,
        timingReason: null,
        beginMs: sentence.index === 0 ? 200 : 6200,
        endMs: sentence.index === 0 ? 2000 : 8100,
      },
    ],
  }))
  harness.simulator.setSpeechScenario({
    timeline: { ...timeline, sentences, wordCount: 2, timingGaps: [], gapCount: 0 },
  })
  const locked = studioDetailOf(await flow.lock()).drafts[0]?.locked
  assert.equal(locked?.match, 1)
  assert.deepEqual(locked?.captions, [
    { from: 6, to: 186, text: '今天天气很好。' },
    { from: 186, to: 252, text: '今天天气很好。' },
  ])
})

function seedDefaultSpeech(namespace: string) {
  seedLProfile(harness.simulator, namespace, {
    profileKey: 'bailian-file-transcription',
    purpose: 'speech.transcribe',
    provider: 'bailian',
    credentialAlias: 'voice-test',
    modelId: 'synthetic-file',
    capabilities: ['audio.transcribe'],
    parameters: { language: { type: 'string', minLength: 2, maxLength: 16, default: 'zh' } },
  })
}

test('一键出片按百炼文件档案提交中文，撤权后禁止切换档案或复用', async () => {
  const flow = await prepare('voice-bailian')
  const sim = harness.simulator
  const profileKey = 'bailian-file-transcription'
  const purpose = 'speech.transcribe'
  seedDefaultSpeech(flow.group.namespace)
  sim.setSpeechExtra({ transcriptionId: null })
  assertError(await flow.oneClick(), 502, 'BOOK_SPEECH_FAILED')
  sim.setSpeechExtra(undefined)
  assert.deepEqual(flow.posts()[0]?.model, { profileKey, purpose, parameters: { language: 'zh' } })
  const locked = studioDetailOf(await flow.lock()).drafts[0]?.locked
  assert.deepEqual(locked?.captions, [
    { from: 0, to: 180, text: '今天天气很好。' },
    { from: 180, to: 252, text: '今天天气很好。' },
  ])
  sim.setAuthorization(flow.group.namespace, profileKey, 'revoked', null)
  assertError(await flow.lock(), 502, 'BOOK_SPEECH_FAILED')
  assert.equal(flow.posts().length, 2)
  sim.setAuthorization(flow.group.namespace, profileKey, 'active', null)
})

test('工作台已保存的转写档案及参数优先，撤权不回退，重置后恢复默认', async () => {
  const flow = await prepare('voice-configured')
  const { group } = flow
  const purpose = 'speech.transcribe'
  seedDefaultSpeech(group.namespace)
  const profileKey = 'own-speech-v2'
  const defaultParameters = { language: 'yue', punctuation: false }
  seedLProfile(harness.simulator, group.namespace, {
    profileKey,
    purpose,
    provider: 'bailian',
    credentialAlias: 'voice-test',
    modelId: 'synthetic-file',
    capabilities: ['audio.transcribe'],
    parameters: {
      language: { type: 'string', minLength: 2, maxLength: 16, default: 'zh' },
      punctuation: { type: 'boolean' },
    },
  })
  const path =
    '/v1/workbench/workspaces/' + group.workspaceId + '/workbenches/cy/models/selections/' + purpose
  const cookie = group.account.cookie
  const saved = await ctx.client.request(path, {
    cookie,
    method: 'PUT',
    body: { profileKey, defaultParameters },
  })
  assert.equal(saved.status, 200)
  await flow.restart()
  studioDetailOf(await flow.lock())
  assert.deepEqual(flow.posts()[0]?.model, { profileKey, purpose, parameters: defaultParameters })
  harness.simulator.setAuthorization(group.namespace, profileKey, 'revoked', null)
  assertError(await flow.lock(), 502, 'BOOK_SPEECH_FAILED')
  assert.equal(flow.posts().length, 1)
  const reset = await ctx.client.request(path + '/reset', { cookie, method: 'POST', body: {} })
  assert.equal(reset.status, 200)
  studioDetailOf(await flow.lock())
  assert.deepEqual(flow.posts().at(-1)?.model, {
    profileKey: 'bailian-file-transcription',
    purpose,
    parameters: { language: 'zh' },
  })
})
