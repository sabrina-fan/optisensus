import { createHash } from 'node:crypto'
import { encodeWavPcm16 } from '../../src/sound/wav.ts'
import { openGameArtSearchUrl } from '../../src/cy-cc0/protocol.ts'
import { type CyCc0CatalogRepository } from '../../src/cy-cc0/synchronizer.ts'
import type { CyCc0Fetch, CyCc0FetchResult } from '../../src/cy-cc0/source.ts'
export const sha = (value: Buffer | string) => createHash('sha256').update(value).digest('hex')
export const audio = encodeWavPcm16(new Float32Array(480).fill(0.25), 48_000, 1)

export function searchHtml(word: string, slugs: string[]) {
  return [
    `<input name="keys" value="${word}">`,
    '<option value="13" selected="selected">Sound Effect</option>',
    '<option value="4" selected="selected">CC0</option>',
    ...slugs.map((slug) => `<span class="art-preview-title"><a href="/content/${slug}">${slug}</a></span>`),
  ].join('\n')
}

export function pageHtml(input: {
  title: string
  author: string
  license?: string
  type?: string
  slug: string
  bytes?: Buffer
  declaredSha?: string
}) {
  const bytes = input.bytes ?? audio
  return [
    `<h1 class="page-title">${input.title}</h1>`,
    `<div class="field field-name-field-art-author"><a href="/users/verified">${input.author}</a></div>`,
    `<div class="field field-name-field-art-type">${input.type ?? 'Sound Effect'}</div>`,
    `<div class="field field-name-field-art-license"><a href="${input.license ?? 'https://creativecommons.org/publicdomain/zero/1.0/'}">${input.license ? 'CC BY 4.0' : 'CC0'}</a></div>`,
    `<div class="field field-name-field-art-files"><a href="https://opengameart.org/sites/default/files/${input.slug}.wav" data-size="${bytes.length}" data-sha256="${input.declaredSha ?? sha(bytes)}">${input.slug}.wav</a></div>`,
  ].join('\n')
}

export function strictFetch(handlers: Record<string, () => CyCc0FetchResult>) {
  const requested: string[] = []
  const fetcher: CyCc0Fetch = {
    async get(url) {
      requested.push(url)
      const handler = handlers[url]
      if (!handler) return { status: 404, headers: {}, bytes: Buffer.alloc(0) }
      return handler()
    },
  }
  return { fetcher, requested }
}

export function memoryRepository(): CyCc0CatalogRepository & {
  version: number
  replacements: number
  entries: readonly import('../../src/cy-cc0/types.ts').CyCc0CatalogEntry[]
} {
  let current: {
    version: number
    fingerprint: string
    syncedAt: string
    entries: readonly import('../../src/cy-cc0/types.ts').CyCc0CatalogEntry[]
    mode: 'live' | 'fixture'
  } | null = null
  const repo: CyCc0CatalogRepository & {
    readonly version: number
    readonly entries: readonly import('../../src/cy-cc0/types.ts').CyCc0CatalogEntry[]
    replacements: number
  } = {
    get version() {
      return current?.version ?? 0
    },
    get entries() {
      return current?.entries ?? []
    },
    replacements: 0,
    async read() {
      return current
    },
    async replace(input: Parameters<CyCc0CatalogRepository['replace']>[0]) {
      repo.replacements += 1
      current = {
        version: (current?.version ?? 0) + 1,
        fingerprint: input.fingerprint,
        syncedAt: input.syncedAt,
        entries: input.entries,
        mode: input.mode,
      }
      return { version: current.version, fingerprint: current.fingerprint }
    },
    async withdraw() {
      current = null
    },
  }
  return repo
}

export function goodSource() {
  const mouseUrl = 'https://opengameart.org/content/mouse-click'
  const swishUrl = 'https://opengameart.org/content/swish-sound'
  const { fetcher, requested } = strictFetch({
    [openGameArtSearchUrl('mouse')]: () => ({
      status: 200,
      headers: { 'content-type': 'text/html' },
      bytes: Buffer.from(searchHtml('mouse', ['mouse-click'])),
    }),
    [openGameArtSearchUrl('swish')]: () => ({
      status: 200,
      headers: { 'content-type': 'text/html' },
      bytes: Buffer.from(searchHtml('swish', ['swish-sound'])),
    }),
    [openGameArtSearchUrl('interface')]: () => ({
      status: 200,
      headers: { 'content-type': 'text/html' },
      bytes: Buffer.from(searchHtml('interface', [])),
    }),
    [mouseUrl]: () => ({
      status: 200,
      headers: { 'content-type': 'text/html' },
      bytes: Buffer.from(pageHtml({ title: 'Mouse Click', author: 'Alice', slug: 'mouse' })),
    }),
    [swishUrl]: () => ({
      status: 200,
      headers: { 'content-type': 'text/html' },
      bytes: Buffer.from(pageHtml({ title: 'Swish Sound', author: 'Bob', slug: 'swish' })),
    }),
    'https://opengameart.org/sites/default/files/mouse.wav': () => ({
      status: 200,
      headers: { 'content-type': 'audio/wav' },
      bytes: audio,
    }),
    'https://opengameart.org/sites/default/files/swish.wav': () => ({
      status: 200,
      headers: { 'content-type': 'audio/wav' },
      bytes: audio,
    }),
  })
  return { fetcher, requested }
}

function invalidPages(invalid: string[]) {
  return Object.fromEntries(
    invalid.map((url, index) => [
      url,
      () => ({
        status: 200,
        headers: { 'content-type': 'text/html' },
        bytes: Buffer.from(
          pageHtml({
            title: 'Mouse ' + index,
            author: index === 1 ? '' : 'Author',
            slug: 'item-' + index,
            ...(index === 0 ? { license: 'https://creativecommons.org/licenses/by/4.0/' } : {}),
            ...(index === 2 ? { declaredSha: '0'.repeat(64) } : {}),
            bytes:
              index === 4
                ? Buffer.alloc(4 * 1024 * 1024 + 1, 1)
                : index === 3
                  ? Buffer.from('not audio')
                  : audio,
          }),
        ),
      }),
    ]),
  )
}

export function mixedSource(fail: () => boolean) {
  const validUrl = 'https://opengameart.org/content/mouse-good'
  const slugs = ['mouse-license', 'mouse-author', 'mouse-digest', 'mouse-broken', 'mouse-large']
  const invalid = slugs.map((slug) => 'https://opengameart.org/content/' + slug)
  const { fetcher } = strictFetch({
    [openGameArtSearchUrl('mouse')]: () => ({
      status: fail() ? 429 : 200,
      headers: { 'content-type': 'text/html' },
      bytes: fail() ? Buffer.alloc(0) : Buffer.from(searchHtml('mouse', ['mouse-good', ...slugs])),
    }),
    [openGameArtSearchUrl('swish')]: () => ({
      status: 200,
      headers: { 'content-type': 'text/html' },
      bytes: Buffer.from(searchHtml('swish', [])),
    }),
    [openGameArtSearchUrl('interface')]: () => ({
      status: 200,
      headers: { 'content-type': 'text/html' },
      bytes: Buffer.from(searchHtml('interface', [])),
    }),
    [validUrl]: () => ({
      status: 200,
      headers: { 'content-type': 'text/html' },
      bytes: Buffer.from(pageHtml({ title: 'Mouse Good', author: 'Good', slug: 'good' })),
    }),
    ...invalidPages(invalid),
    'https://opengameart.org/sites/default/files/good.wav': () => ({
      status: 200,
      headers: { 'content-type': 'audio/wav' },
      bytes: audio,
    }),
    ...Object.fromEntries(
      invalid.map((_, index) => [
        `https://opengameart.org/sites/default/files/item-${index}.wav`,
        () => ({
          status: 200,
          headers: { 'content-type': 'audio/wav' },
          bytes:
            index === 4
              ? Buffer.alloc(4 * 1024 * 1024 + 1, 1)
              : index === 3
                ? Buffer.from('not audio')
                : audio,
        }),
      ]),
    ),
  })
  return { fetcher, validUrl }
}

export function removalSource(page: () => string, file: () => string) {
  const mousePage = 'https://opengameart.org/content/mouse-click'
  const swishPage = 'https://opengameart.org/content/swish-sound'
  const mouseFile = 'https://opengameart.org/sites/default/files/mouse.wav'
  const swishFile = 'https://opengameart.org/sites/default/files/swish.wav'
  const htmlResponse = (body: string) => ({
    status: 200,
    headers: { 'content-type': 'text/html' },
    bytes: Buffer.from(body),
  })
  const failed = (status: number) => ({ status, headers: {}, bytes: Buffer.alloc(0) })
  const { fetcher } = strictFetch({
    [openGameArtSearchUrl('mouse')]: () => htmlResponse(searchHtml('mouse', ['mouse-click'])),
    [openGameArtSearchUrl('swish')]: () => htmlResponse(searchHtml('swish', ['swish-sound'])),
    [openGameArtSearchUrl('interface')]: () => htmlResponse(searchHtml('interface', [])),
    [mousePage]: () =>
      page() === 'ok'
        ? htmlResponse(pageHtml({ title: 'Mouse Click', author: 'Alice', slug: 'mouse' }))
        : failed(Number(page())),
    [swishPage]: () => htmlResponse(pageHtml({ title: 'Swish Sound', author: 'Bob', slug: 'swish' })),
    [mouseFile]: () => ({ status: 200, headers: { 'content-type': 'audio/wav' }, bytes: audio }),
    [swishFile]: () =>
      file() === 'ok'
        ? { status: 200, headers: { 'content-type': 'audio/wav' }, bytes: audio }
        : failed(Number(file())),
  })
  return { fetcher, swishPage }
}

export const pageUrl = 'https://opengameart.org/content/qa-tap'
export const audioUrl = 'https://opengameart.org/sites/default/files/qa-tap.wav'
export const licenseLink =
  "<a href='http://creativecommons.org/publicdomain/zero/1.0/'><img alt=''><div class='license-name'>CC0</div></a>"
export function soundMarkup(declaration: string) {
  return [
    '<div class="field-name-title"><h2>QA Tap</h2></div>',
    '<div class="field-name-author-submitter"><div class="field-label">Author:&nbsp;</div><span class="username"><a href="/users/qa">QA</a></span></div>',
    '<div class="field-name-field-art-type"><div class="field-label">Art Type:&nbsp;</div><div class="field-items"><a>Sound Effect</a></div></div>',
    '<div class="field-name-field-art-tags"><a>mouse</a></div>',
    '<div class="field-name-field-art-licenses"><div class="field-label">License(s):&nbsp;</div>' +
      licenseLink +
      '</div>',
    '<div class="field-name-field-art-files"><a href="' +
      audioUrl +
      '" ' +
      declaration +
      '>qa-tap.wav</a></div>',
  ].join('')
}
export const wavType = 'type="audio/x-wav; length=' + audio.length + '"'
