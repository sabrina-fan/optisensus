import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bundleFixture } from '../../../api/test/support/bundle-fixtures.mts'
import { syntheticExternalAudio } from '../../../api/test/support/sound-http-fixtures.mts'

export type CyCc0FixtureMode = 'cc0' | 'by' | 'rate-limited'

function sha256(value: Buffer) {
  return createHash('sha256').update(value).digest('hex')
}

function searchUrl(word: 'mouse' | 'swish' | 'interface') {
  return `https://opengameart.org/art-search-advanced?keys=${word}&field_art_type_tid%5B%5D=13&field_art_licenses_tid%5B%5D=4`
}

function searchHtml(word: string, slugs: string[]) {
  return [
    `<input name="keys" value="${word}">`,
    '<option value="13" selected="selected">Sound Effect</option>',
    '<option value="4" selected="selected">CC0</option>',
    ...slugs.map((slug) => `<span class="art-preview-title"><a href="/content/${slug}">${slug}</a></span>`),
  ].join('')
}

function soundPage(mode: CyCc0FixtureMode, bytes: Buffer) {
  const license =
    mode === 'by'
      ? '<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>'
      : '<a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0</a>'
  return [
    '<h1 class="page-title">Synthetic Mouse Click</h1>',
    '<div class="field field-name-field-art-author"><div><a href="/users/qa">QA Author</a></div></div>',
    '<div class="field field-name-field-art-type"><div>Sound Effect</div></div>',
    `<div class="field field-name-field-art-license"><div>${license}</div></div>`,
    `<div class="field field-name-field-art-files"><div><a href="https://opengameart.org/sites/default/files/cy-accepted-mouse.wav" data-size="${bytes.length}" data-sha256="${sha256(bytes)}">mouse-click.wav</a></div></div>`,
    '<div class="field field-name-field-art-tags"><div>mouse click</div></div>',
  ].join('')
}

function responses(mode: CyCc0FixtureMode, audio: Buffer) {
  const html = (value: string) => ({
    status: 200,
    headers: { 'content-type': 'text/html' },
    bodyBase64: Buffer.from(value).toString('base64'),
  })
  return {
    [searchUrl('mouse')]:
      mode === 'rate-limited'
        ? { status: 429, headers: {}, bodyBase64: '' }
        : html(searchHtml('mouse', ['cy-accepted-mouse'])),
    [searchUrl('swish')]: html(searchHtml('swish', [])),
    [searchUrl('interface')]: html(searchHtml('interface', [])),
    'https://opengameart.org/content/cy-accepted-mouse': html(soundPage(mode, audio)),
    'https://opengameart.org/sites/default/files/cy-accepted-mouse.wav': {
      status: 200,
      headers: { 'content-type': 'audio/wav', 'content-length': String(audio.length) },
      bodyBase64: audio.toString('base64'),
    },
  }
}

export function cyCc0WebFixture() {
  const files = bundleFixture()
  const scratch = mkdtempSync(join(tmpdir(), 'cy-cc0-web-'))
  const cacheRoot = join(scratch, 'cache')
  const fixtureFile = join(scratch, 'protocol-fixture.json')
  const audio = syntheticExternalAudio()
  const write = (mode: CyCc0FixtureMode) =>
    writeFileSync(fixtureFile, JSON.stringify({ formatVersion: 1, responses: responses(mode, audio) }))
  write('by')
  return {
    apiEnv: {
      OPTISENSUS_BUNDLE_ROOT: files.root,
      OPTISENSUS_CY_CC0_CATALOG_ENABLED: 'true',
      OPTISENSUS_CY_CC0_MODE: 'fixture',
      OPTISENSUS_CY_CC0_AUTO_SYNC: 'false',
      OPTISENSUS_CY_CC0_CACHE_ROOT: cacheRoot,
      OPTISENSUS_CY_CC0_FIXTURE_FILE: fixtureFile,
    },
    write,
    close() {
      files.close()
      rmSync(scratch, { recursive: true, force: true })
    },
  }
}
