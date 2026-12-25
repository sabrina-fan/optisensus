import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { PALETTES } from '../src/books/studio.ts'
import type { ServiceScope } from '../src/book-studio-runtime.ts'

type FilmOutput = {
  bytes: Buffer
  duration: number
  frames: number
  width: number
  height: number
  fps: number
}

type CachedFilmInput = {
  runtime: unknown
  scope?: unknown
  bookId: string
  draft: unknown
  palette: unknown
  audioBytes: Buffer
}

const filmCacheModule = (await import(
  new URL('../dist/book-studio-film-cache.js', import.meta.url).href
)) as { cachedFilm: (input: CachedFilmInput) => Promise<FilmOutput> }
const cachedFilm = filmCacheModule.cachedFilm

type FilmDraft = CachedFilmInput['draft']

const SCOPE: ServiceScope = {
  userId: 'usr_1',
  workspaceId: 'ws_1',
  workbench: 'cy',
  ownerNamespace: 'ns_1',
  role: 'owner',
  canWrite: true,
}

function draftFixture(): FilmDraft {
  return {
    id: 'draft_1',
    title: '合成图书',
    scenes: [
      {
        id: 'scene-1',
        from: 0,
        to: 60,
        title: '开场',
        text: '今天天气很好。',
        tokens: ['今天天气很好。'],
        motion: 'fade',
        reason: '合成测试',
        page: 1,
        media: null,
      },
    ],
    locked: {
      scriptHash: 's'.repeat(64),
      audioHash: 'a'.repeat(64),
      audio: 'av_audio_1',
      duration: 2,
      frames: 60,
      fps: 30,
      captions: [{ from: 0, to: 60, text: '今天天气很好。' }],
      match: 1,
      revision: 1,
      created: '2026-12-25T00:00:00.000Z',
    },
    audio: {
      id: 'audio_1',
      versionId: 'av_audio_1',
      sha256: 'a'.repeat(64),
      byteSize: 1024,
      contentType: 'audio/wav',
      fileName: 'audio.wav',
      duration: 2,
      created: '2026-12-25T00:00:00.000Z',
    },
  } as unknown as FilmDraft
}

function filmRuntime(counter: { renders: number }): CachedFilmInput['runtime'] {
  return {
    renderer: {
      async renderFilm(): Promise<never> {
        counter.renders += 1
        return {
          bytes: Buffer.from(`film-${counter.renders}`),
          duration: 2,
          frames: 60,
          width: 1080,
          height: 1920,
          fps: 30,
        } as never
      },
    },
  } as unknown as CachedFilmInput['runtime']
}

async function withTempCas(run: (root: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'qa-policy-film-'))
  const previous = process.env.OPTISENSUS_CREATION_CAS_ROOT
  process.env.OPTISENSUS_CREATION_CAS_ROOT = root
  try {
    await run(root)
  } finally {
    if (previous === undefined) delete process.env.OPTISENSUS_CREATION_CAS_ROOT
    else process.env.OPTISENSUS_CREATION_CAS_ROOT = previous
    await rm(root, { recursive: true, force: true })
  }
}

function filmInput(counter: { renders: number }, overrides: Record<string, unknown> = {}) {
  const draft = draftFixture()
  return {
    runtime: filmRuntime(counter),
    scope: SCOPE,
    bookId: 'book_1',
    draft,
    palette: PALETTES[0]!,
    audioBytes: Buffer.from('audio'),
    ...overrides,
  }
}

async function objectFiles(root: string): Promise<string[]> {
  const files: string[] = []
  const objects = join(root, 'objects')
  for (const prefix of await readdir(objects)) {
    for (const name of await readdir(join(objects, prefix))) {
      files.push(join(objects, prefix, name))
    }
  }
  return files
}

test('成片缓存在相同作用域、媒体摘要与配方下命中', async () => {
  await withTempCas(async () => {
    const counter = { renders: 0 }
    const input = filmInput(counter)
    const first = await cachedFilm(input as never)
    const second = await cachedFilm(input as never)
    assert.equal(counter.renders, 1)
    assert.deepEqual(second.bytes, first.bytes)
    assert.equal(second.frames, 60)
  })
})

test('成片缓存对作用域与授权边界变化失效', async () => {
  await withTempCas(async () => {
    const counter = { renders: 0 }
    const input = filmInput(counter)
    await cachedFilm(input as never)
    assert.equal(counter.renders, 1)
    const variants = [
      { ...SCOPE, userId: 'usr_2' },
      { ...SCOPE, workspaceId: 'ws_2' },
      { ...SCOPE, ownerNamespace: 'ns_2' },
      { ...SCOPE, role: 'member' },
      { ...SCOPE, canWrite: false },
    ]
    for (const [index, scope] of variants.entries()) {
      await cachedFilm({ ...input, scope } as never)
      assert.equal(counter.renders, index + 2, `作用域变化应失效 ${JSON.stringify(scope)}`)
    }
  })
})

test('成片缓存对音频版本、摘要与配色变化失效', async () => {
  await withTempCas(async () => {
    const counter = { renders: 0 }
    const input = filmInput(counter)
    await cachedFilm(input as never)
    const rawDraft = input.draft as Record<string, unknown>
    const baseDraft = rawDraft as unknown as {
      audio: Record<string, unknown>
    }
    const versionDraft = {
      ...rawDraft,
      audio: { ...baseDraft.audio, versionId: 'av_audio_2' },
    }
    await cachedFilm({ ...input, draft: versionDraft } as never)
    assert.equal(counter.renders, 2)
    const shaDraft = {
      ...rawDraft,
      audio: { ...baseDraft.audio, sha256: 'b'.repeat(64) },
    }
    await cachedFilm({ ...input, draft: shaDraft } as never)
    assert.equal(counter.renders, 3)
    await cachedFilm({ ...input, palette: PALETTES[1]! } as never)
    assert.equal(counter.renders, 4)
    await cachedFilm({ ...input, bookId: 'book_2' } as never)
    assert.equal(counter.renders, 5)
  })
})

test('成片缓存损坏时回源重建且不清理正式文件', async () => {
  await withTempCas(async (root) => {
    const counter = { renders: 0 }
    const input = filmInput(counter)
    await mkdir(join(root, 'formal'), { recursive: true })
    const formal = join(root, 'formal', 'original.bin')
    await writeFile(formal, 'formal-object')
    await cachedFilm(input as never)
    const files = await objectFiles(root)
    assert.equal(files.length, 1)
    await writeFile(files[0]!, '{broken')
    const rebuilt = await cachedFilm(input as never)
    assert.equal(counter.renders, 2)
    assert.deepEqual(rebuilt.bytes, Buffer.from('film-2'))
    assert.equal(await readFile(formal, 'utf8'), 'formal-object')
    const stored = await readFile(files[0]!, 'utf8')
    assert.notEqual(stored, '{broken')
    assert.match(stored, /^\{/u)
  })
})
