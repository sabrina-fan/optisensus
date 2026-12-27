import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { createDraftWithAudio, createCreation } from './support/book-studio-creation-http-support.mts'
import { configureBookOk, openBookOk } from './support/book-http-client.mts'
import {
  importStudioBook,
  lockStudioDraft,
  oneClickStudioDraft,
  studioDetailOf,
} from './support/book-studio-http-client.mts'
import { assertError, draftOf } from './support/book-studio-http-assert.mts'
import { studioPdf } from './support/book-studio-fixture.mts'

const PROFILE_KEY = 'bailian-file-transcription'
const PURPOSE = 'speech.transcribe'
const BASE_VOCABULARY = '合成图书，翻书，第几页，图文，目录，实操步骤。'
const PET_VOCABULARY =
  '宠物养护，翻书，第几页，图文，目录，实操步骤。' +
  '宠物短视频带货，商品橱窗，小黄车，猫粮，狗粮，养宠物，使用场景，选品，手把手，AI，DeepSeek，豆包，即梦，剪映，佣金，猫抓板，胸背带，尺码表，除味喷雾，一件代发。'
const LONG_VOCABULARY =
  '🐾'.repeat(70) +
  '宠物，翻书，第几页，图文，目录，实操步骤。' +
  '宠物短视频带货，商品橱窗，小黄车，猫粮，狗粮，养宠物，使用场景，选品，手把手，AI，DeepSeek，豆包，即梦，剪映'

const FULL_PARAMETERS = {
  language: { type: 'string' as const, minLength: 2, maxLength: 16, default: 'zh' },
  punctuation: { type: 'boolean' as const },
  initial_prompt: { type: 'string' as const, maxLength: 1000 },
  condition_on_previous_text: { type: 'boolean' as const },
  beam_size: { type: 'integer' as const, min: 1, max: 10 },
  vad_filter: { type: 'boolean' as const },
  word_timestamps: { type: 'boolean' as const },
}

const MINIMAL_PARAMETERS = {
  language: { type: 'string' as const, minLength: 2, maxLength: 16, default: 'zh' },
  punctuation: { type: 'boolean' as const },
}

const PROMPT_PARAMETERS = {
  language: { type: 'string' as const, minLength: 2, maxLength: 16, default: 'zh' },
  prompt: { type: 'string' as const, maxLength: 1000 },
}

let harness: BookStudioApiHarness
let ctx: BookStudioApiHarness['ctx']
let casRoot: string

before(async () => {
  casRoot = await mkdtemp(join(tmpdir(), 'qa-ai-cy-vocab-'))
  harness = await startBookStudioApiHarness({ apiEnv: { OPTISENSUS_CREATION_CAS_ROOT: casRoot } })
  ctx = harness.ctx
})

after(async () => {
  await harness?.stop()
  if (casRoot) await rm(casRoot, { recursive: true, force: true })
})

type SpeechPost = {
  idempotencyKey: string
  model: {
    purpose: string
    profileKey: string
    parameters: Record<string, unknown>
  }
}

function seedSpeech(
  parameters: typeof FULL_PARAMETERS | typeof MINIMAL_PARAMETERS | typeof PROMPT_PARAMETERS,
): void {
  seedLProfile(harness.simulator, harness.ctx.identity.ownerNamespace, {
    profileKey: PROFILE_KEY,
    purpose: PURPOSE,
    provider: 'bailian',
    credentialAlias: 'voice-test',
    modelId: 'synthetic-file',
    capabilities: ['audio.transcribe'],
    parameters,
  })
}

function speechPosts(offset: number): SpeechPost[] {
  return harness.simulator.requests
    .slice(offset)
    .filter((entry) => entry.method === 'POST' && entry.path === '/v1/speech/transcriptions')
    .map((entry) => entry.body as SpeechPost)
}

async function prepareFlow(name: string, bookTitle?: string) {
  harness.simulator.setSpeechScenario(undefined)
  harness.simulator.setSpeechExtra(undefined)
  const group = await createSyntheticGroup(ctx, name, 'cy')
  let book = await importStudioBook(ctx, group, studioPdf())
  if (bookTitle !== undefined) {
    book = {
      ...book,
      ...(await configureBookOk(ctx, group, book.id, { expectedVersion: book.version, title: bookTitle })),
    }
  }
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const offset = harness.simulator.requests.length
  return {
    group,
    bookId: book.id,
    draft,
    async retitleBook(next: string): Promise<void> {
      const current = await openBookOk(ctx, group, book.id)
      book = {
        ...book,
        ...(await configureBookOk(ctx, group, book.id, { expectedVersion: current.version, title: next })),
      }
    },
    oneClick: () => oneClickStudioDraft(ctx, group, book.id, draft.id),
    lock: () => lockStudioDraft(ctx, group, book.id, draft.id),
    create: (mode: string) => createCreation(ctx, group, book.id, draft.id, { mode }),
    posts: () => speechPosts(offset),
  }
}

test('自动模式按书名映射词表与解码参数，引导模式独立缓存并在重启后恢复', async () => {
  seedSpeech(FULL_PARAMETERS)
  const flow = await prepareFlow('qa-ai-cy-vocab-auto')

  const autoBook = studioDetailOf(await flow.oneClick())
  assert.equal(draftOf(autoBook, flow.draft.id).locked?.frames, 252)
  let posts = flow.posts()
  assert.equal(posts.length, 1)
  assert.deepEqual(posts[0]!.model, {
    purpose: PURPOSE,
    profileKey: PROFILE_KEY,
    parameters: {
      language: 'zh',
      punctuation: true,
      initial_prompt: BASE_VOCABULARY,
      condition_on_previous_text: false,
      beam_size: 4,
      vad_filter: true,
      word_timestamps: true,
    },
  })
  const autoKey = posts[0]!.idempotencyKey

  studioDetailOf(await flow.lock())
  posts = flow.posts()
  assert.equal(posts.length, 2)
  assert.notEqual(posts[1]!.idempotencyKey, autoKey)
  assert.deepEqual(posts[1]!.model.parameters, {
    language: 'zh',
    punctuation: true,
    beam_size: 5,
    vad_filter: true,
    word_timestamps: true,
  })

  ctx = await harness.restart()
  studioDetailOf(await flow.oneClick())
  const recovered = draftOf(studioDetailOf(await flow.lock()), flow.draft.id)
  assert.ok(recovered.locked)
  assert.equal(flow.posts().length, 2, '重启后自动与引导模式都应命中各自已落盘的转写缓存')
})

test('宠物书名追加原版带货词，超长书名按 150 个 Unicode 码点截断', async () => {
  seedSpeech(FULL_PARAMETERS)
  const flow = await prepareFlow('qa-ai-cy-vocab-title', '宠物养护')

  studioDetailOf(await flow.oneClick())
  let posts = flow.posts()
  assert.equal(posts.length, 1)
  assert.equal(posts[0]!.model.parameters.initial_prompt, PET_VOCABULARY)

  await flow.retitleBook('🐾'.repeat(70) + '宠物')
  studioDetailOf(await flow.oneClick())
  posts = flow.posts()
  assert.equal(posts.length, 2)
  const prompt = posts[1]!.model.parameters.initial_prompt
  assert.equal(prompt, LONG_VOCABULARY)
  assert.equal(Array.from(String(prompt)).length, 150)
  assert.notEqual(posts[0]!.idempotencyKey, posts[1]!.idempotencyKey)
})

test('档案未声明词表或解码字段时不伪造参数，但模式切换仍隔离缓存', async () => {
  seedSpeech(MINIMAL_PARAMETERS)
  const flow = await prepareFlow('qa-ai-cy-vocab-minimal')

  studioDetailOf(await flow.oneClick())
  studioDetailOf(await flow.lock())
  let posts = flow.posts()
  assert.equal(posts.length, 2)
  for (const post of posts) {
    assert.deepEqual(post.model.parameters, { language: 'zh', punctuation: true })
  }
  assert.notEqual(posts[0]!.idempotencyKey, posts[1]!.idempotencyKey)

  ctx = await harness.restart()
  studioDetailOf(await flow.lock())
  studioDetailOf(await flow.oneClick())
  posts = flow.posts()
  assert.equal(posts.length, 2, '参数相同也必须因模式不同保留独立缓存，重启后不得回源重提')
})

test('档案只声明 prompt 时映射动态词表，不注入未声明的字段', async () => {
  seedSpeech(PROMPT_PARAMETERS)
  const flow = await prepareFlow('qa-ai-cy-vocab-prompt')

  studioDetailOf(await flow.oneClick())
  const posts = flow.posts()
  assert.equal(posts.length, 1)
  assert.deepEqual(posts[0]!.model.parameters, {
    language: 'zh',
    prompt: BASE_VOCABULARY,
  })
})

test('未知内部模式不得回退为自动模式', async () => {
  const { bookTranscriptionVocabulary } = (await import(
    new URL('../dist/book-transcription-policy.js', import.meta.url).href
  )) as { bookTranscriptionVocabulary: (mode: string, title: string) => string | null }
  assert.throws(
    () => bookTranscriptionVocabulary('unknown' as never, '合成图书'),
    /Unsupported book transcription mode/u,
  )
})

test('调用方要求档案未声明的参数时显式拒绝且不送转写', async () => {
  seedSpeech(MINIMAL_PARAMETERS)
  const flow = await prepareFlow('qa-ai-cy-vocab-unsupported')
  const path =
    '/v1/workbench/workspaces/' + flow.group.workspaceId + '/workbenches/cy/models/selections/' + PURPOSE

  const rejected = await ctx.client.request(path, {
    cookie: flow.group.account.cookie,
    method: 'PUT',
    body: { profileKey: PROFILE_KEY, defaultParameters: { beam_size: 4 } },
  })
  assert.equal(rejected.status, 400, rejected.text)
  assert.equal((rejected.body as { code?: string }).code, 'MODEL_INVALID_PARAMETERS')
  assert.equal(flow.posts().length, 0)

  seedSpeech(FULL_PARAMETERS)
  const saved = await ctx.client.request(path, {
    cookie: flow.group.account.cookie,
    method: 'PUT',
    body: { profileKey: PROFILE_KEY, defaultParameters: { initial_prompt: '调用方指定词表' } },
  })
  assert.equal(saved.status, 200, saved.text)
  harness.simulator.publish(flow.group.namespace, PROFILE_KEY, { parameters: MINIMAL_PARAMETERS })

  assertError(await flow.lock(), 502, 'BOOK_SPEECH_FAILED')
  assert.equal(flow.posts().length, 0, '配置失去调用方要求的字段后不得丢弃参数继续调用供应商')
})

test('创作模式复用自动图书词表与解码参数', async () => {
  seedSpeech(FULL_PARAMETERS)
  const flow = await prepareFlow('qa-ai-cy-vocab-creation', '宠物养护')

  const response = await flow.create('smart')
  assert.equal(response.status, 200, response.text)
  const posts = flow.posts()
  assert.equal(posts.length, 1)
  assert.deepEqual(posts[0]!.model.parameters, {
    language: 'zh',
    punctuation: true,
    initial_prompt: PET_VOCABULARY,
    condition_on_previous_text: false,
    beam_size: 4,
    vad_filter: true,
    word_timestamps: true,
  })
})
