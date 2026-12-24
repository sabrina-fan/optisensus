import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  parseAstRequestBody,
  parseRecipe,
  parseRenderRequestBody,
  recipeDigest,
  RENDER_LIMITS,
  RENDER_MAX_FRAGMENT_BYTES,
} from '../src/render/recipe.ts'
import {
  cardRecipe,
  expectRenderError,
  fixturesDir,
  remotionRecipe,
  transcodeRecipe,
  VALID_FRAGMENT,
} from './support/render-fixtures.mts'

function imageRecipe(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return cardRecipe(fixturesDir, overrides)
}

function withOutput(overrides: Record<string, unknown>): Record<string, unknown> {
  return cardRecipe(fixturesDir, {
    output: { width: 320, height: 180, fps: 10, frames: 3, ...overrides },
  })
}

test('解析固定配方模板并套用默认超时', () => {
  const card = parseRecipe(imageRecipe({ fragment: undefined, timeoutMs: undefined }))
  assert.equal(card.engine, 'chromium-static')
  assert.deepEqual(card.template, { id: 'card', version: 1 })
  assert.equal(card.timeoutMs, RENDER_LIMITS.defaultTimeoutMs)
  assert.equal(card.fragment, undefined)
  const withFragment = parseRecipe(imageRecipe())
  assert.equal(withFragment.fragment, VALID_FRAGMENT)
  const transcode = parseRecipe(transcodeRecipe(fixturesDir, { audio: { mode: 'silent' } }))
  assert.equal(transcode.engine, 'ffmpeg')
  assert.equal(transcode.audio.mode, 'silent')
  const remotion = parseRecipe(remotionRecipe(fixturesDir))
  assert.equal(remotion.engine, 'remotion')
  const digest = recipeDigest(withFragment)
  assert.match(digest, /^[0-9a-f]{64}$/u)
  assert.equal(digest, recipeDigest(parseRecipe(imageRecipe())))
  assert.notEqual(digest, recipeDigest(parseRecipe(withOutput({ fps: 12 }))))
})

test('拒绝格式、配方版本与模板版本不匹配', () => {
  expectRenderError(
    () => parseRecipe(imageRecipe({ format: 'other@1' })),
    'RENDER_VERSION_MISMATCH',
    /FORMAT:other@1/u,
  )
  expectRenderError(() => parseRecipe(imageRecipe({ version: 2 })), 'RENDER_VERSION_MISMATCH', 'VERSION:2')
  expectRenderError(
    () => parseRecipe(imageRecipe({ template: { id: 'card', version: 2 } })),
    'RENDER_VERSION_MISMATCH',
    'TEMPLATE_VERSION:card',
  )
  expectRenderError(
    () => parseRecipe(imageRecipe({ template: { id: 'missing', version: 1 } })),
    'RENDER_TEMPLATE_INVALID',
    'TEMPLATE:missing',
  )
  expectRenderError(
    () => parseRecipe(imageRecipe({ engine: 'ffmpeg' })),
    'RENDER_TEMPLATE_INVALID',
    'TEMPLATE_ENGINE:card',
  )
  expectRenderError(
    () => parseRecipe(imageRecipe({ engine: 'other' })),
    'RENDER_RECIPE_INVALID',
    'FIELD:engine',
  )
})

test('拒绝未知字段、缺失字段与非对象配方', () => {
  expectRenderError(() => parseRecipe(null), 'RENDER_RECIPE_INVALID', 'FIELD:recipe')
  expectRenderError(() => parseRecipe([]), 'RENDER_RECIPE_INVALID', 'FIELD:recipe')
  expectRenderError(
    () => parseRecipe({ ...imageRecipe(), extra: 1 }),
    'RENDER_RECIPE_INVALID',
    'UNKNOWN:recipe.extra',
  )
  expectRenderError(
    () => parseRecipe(imageRecipe({ input: { ...(imageRecipe().input as object), extra: 1 } })),
    'RENDER_RECIPE_INVALID',
    'UNKNOWN:input.extra',
  )
  expectRenderError(
    () => parseRecipe(imageRecipe({ output: { width: 320, height: 180, fps: 10, frames: 3, extra: 1 } })),
    'RENDER_RECIPE_INVALID',
    'UNKNOWN:output.extra',
  )
  expectRenderError(
    () => parseRecipe(imageRecipe({ audio: { mode: 'silent', extra: 1 } })),
    'RENDER_RECIPE_INVALID',
    'UNKNOWN:audio.extra',
  )
  expectRenderError(
    () => parseRecipe(imageRecipe({ template: { id: 'card', version: 1, extra: 1 } })),
    'RENDER_RECIPE_INVALID',
    'UNKNOWN:template.extra',
  )
  const missing = imageRecipe()
  delete missing.title
  expectRenderError(() => parseRecipe(missing), 'RENDER_RECIPE_INVALID', 'MISSING:title')
  expectRenderError(
    () => parseRecipe(imageRecipe({ output: undefined })),
    'RENDER_RECIPE_INVALID',
    'FIELD:output',
  )
})

test('拒绝输入路径越界、非法摘要、大小与类型错误', () => {
  const base = imageRecipe().input as Record<string, unknown>
  const badPaths = [
    '../secret.png',
    'a/../b.png',
    '/etc/passwd',
    'C:\\secret.png',
    'sub\\secret.png',
    'a//b.png',
    '.hidden',
    'a/.hidden',
    'a/',
    '',
    'a\u0000b',
  ]
  for (const path of badPaths) {
    expectRenderError(
      () => parseRecipe(imageRecipe({ input: { ...base, path } })),
      'RENDER_PATH_FORBIDDEN',
      'PATH:input.path',
    )
  }
  for (const sha256 of ['abc', 'A'.repeat(64), 'g'.repeat(64), 123]) {
    expectRenderError(
      () => parseRecipe(imageRecipe({ input: { ...base, sha256 } })),
      'RENDER_RECIPE_INVALID',
      'FIELD:input.sha256',
    )
  }
  expectRenderError(
    () => parseRecipe(imageRecipe({ input: { ...base, bytes: 0 } })),
    'RENDER_RECIPE_INVALID',
    'FIELD:input.bytes',
  )
  expectRenderError(
    () => parseRecipe(imageRecipe({ input: { ...base, bytes: RENDER_LIMITS.maxImageBytes + 1 } })),
    'RENDER_INPUT_TOO_LARGE',
    `MAX_BYTES:${RENDER_LIMITS.maxImageBytes}`,
  )
  expectRenderError(
    () =>
      parseRecipe(
        transcodeRecipe(fixturesDir, {
          input: {
            ...(transcodeRecipe(fixturesDir).input as object),
            bytes: RENDER_LIMITS.maxVideoBytes + 1,
          },
        }),
      ),
    'RENDER_INPUT_TOO_LARGE',
    `MAX_BYTES:${RENDER_LIMITS.maxVideoBytes}`,
  )
  expectRenderError(
    () => parseRecipe(imageRecipe({ input: { ...base, kind: 'audio' } })),
    'RENDER_RECIPE_INVALID',
    'FIELD:input.kind',
  )
})

test('拒绝越界输出规格、帧率、帧数与时长', () => {
  const cases: [Record<string, unknown>, string][] = [
    [{ width: 63 }, 'RANGE:output.width'],
    [{ width: 1922 }, 'RANGE:output.width'],
    [{ width: 321 }, 'FIELD:output.dimensions'],
    [{ height: 1082 }, 'RANGE:output.height'],
    [{ height: 179 }, 'FIELD:output.dimensions'],
    [{ fps: 0 }, 'RANGE:output.fps'],
    [{ fps: 61 }, 'RANGE:output.fps'],
    [{ fps: 10.5 }, 'FIELD:output.fps'],
    [{ frames: 0 }, 'RANGE:output.frames'],
    [{ frames: 301 }, 'RANGE:output.frames'],
    [{ frames: 3.5 }, 'FIELD:output.frames'],
    [{ fps: 1, frames: 11 }, 'RANGE:output.duration'],
  ]
  for (const [override, detail] of cases) {
    expectRenderError(() => parseRecipe(withOutput(override)), 'RENDER_RECIPE_INVALID', detail)
  }
  const maxEdge = parseRecipe(
    cardRecipe(fixturesDir, { output: { width: 1920, height: 1080, fps: 30, frames: 300 } }),
  )
  assert.equal(maxEdge.output.frames, 300)
  const minEdge = parseRecipe(
    cardRecipe(fixturesDir, { output: { width: 64, height: 64, fps: 60, frames: 300 } }),
  )
  assert.equal(minEdge.output.width, 64)
})

test('校验音轨模式与字体清单', () => {
  expectRenderError(
    () => parseRecipe(imageRecipe({ audio: { mode: 'source' } })),
    'RENDER_RECIPE_INVALID',
    'AUDIO_MODE:card',
  )
  expectRenderError(
    () => parseRecipe(imageRecipe({ audio: { mode: 'other' } })),
    'RENDER_RECIPE_INVALID',
    'FIELD:audio.mode',
  )
  expectRenderError(
    () => parseRecipe(imageRecipe({ font: { family: 'Microsoft YaHei' } })),
    'RENDER_FONT_FORBIDDEN',
    'FONT:Microsoft YaHei',
  )
  expectRenderError(
    () => parseRecipe(imageRecipe({ font: { family: 'Unknown Font' } })),
    'RENDER_FONT_FORBIDDEN',
    'FONT:Unknown Font',
  )
  expectRenderError(
    () => parseRecipe(imageRecipe({ font: { family: 'Bad;font' } })),
    'RENDER_RECIPE_INVALID',
    'FIELD:font.family',
  )
  const noFont = imageRecipe()
  delete noFont.font
  expectRenderError(() => parseRecipe(noFont), 'RENDER_RECIPE_INVALID', 'MISSING:font')
  expectRenderError(
    () => parseRecipe(transcodeRecipe(fixturesDir, { font: { family: 'Noto Sans CJK SC' } })),
    'RENDER_RECIPE_INVALID',
    'UNKNOWN:font',
  )
})

test('校验标题、片段、输入类型与超时范围', () => {
  const noTitle = imageRecipe()
  delete noTitle.title
  expectRenderError(() => parseRecipe(noTitle), 'RENDER_RECIPE_INVALID', 'MISSING:title')
  expectRenderError(
    () => parseRecipe(transcodeRecipe(fixturesDir, { title: '不允许' })),
    'RENDER_RECIPE_INVALID',
    'UNKNOWN:title',
  )
  for (const title of ['', '   ', '<script>', 'a>b', 'a\nb', '字'.repeat(61), 12]) {
    expectRenderError(() => parseRecipe(imageRecipe({ title })), 'RENDER_RECIPE_INVALID', 'FIELD:title')
  }
  assert.equal(parseRecipe(imageRecipe({ title: '字'.repeat(60) })).title, '字'.repeat(60))
  expectRenderError(
    () => parseRecipe(transcodeRecipe(fixturesDir, { fragment: VALID_FRAGMENT })),
    'RENDER_RECIPE_INVALID',
    'UNKNOWN:fragment',
  )
  expectRenderError(
    () => parseRecipe(imageRecipe({ fragment: 'x'.repeat(RENDER_MAX_FRAGMENT_BYTES + 1) })),
    'RENDER_RECIPE_INVALID',
    'FIELD:fragment',
  )
  expectRenderError(
    () => parseRecipe(imageRecipe({ fragment: 42 })),
    'RENDER_RECIPE_INVALID',
    'FIELD:fragment',
  )
  expectRenderError(
    () => parseRecipe(transcodeRecipe(fixturesDir, { input: imageRecipe().input })),
    'RENDER_RECIPE_INVALID',
    'INPUT_KIND:transcode',
  )
  expectRenderError(
    () => parseRecipe(imageRecipe({ input: transcodeRecipe(fixturesDir).input })),
    'RENDER_RECIPE_INVALID',
    'INPUT_KIND:card',
  )
  expectRenderError(
    () => parseRecipe(transcodeRecipe(fixturesDir, { timeoutMs: 9 })),
    'RENDER_RECIPE_INVALID',
    'RANGE:timeoutMs',
  )
  expectRenderError(
    () => parseRecipe(transcodeRecipe(fixturesDir, { timeoutMs: 120_001 })),
    'RENDER_RECIPE_INVALID',
    'RANGE:timeoutMs',
  )
})

test('请求体只接受精确字段', () => {
  assert.deepEqual(parseRenderRequestBody({ recipe: { a: 1 } }), { a: 1 })
  expectRenderError(() => parseRenderRequestBody(null), 'INVALID_INPUT')
  expectRenderError(() => parseRenderRequestBody([]), 'INVALID_INPUT')
  expectRenderError(() => parseRenderRequestBody({}), 'INVALID_INPUT')
  expectRenderError(() => parseRenderRequestBody({ recipe: {}, extra: 1 }), 'INVALID_INPUT')
  assert.equal(parseAstRequestBody({ source: 'x' }), 'x')
  expectRenderError(() => parseAstRequestBody({ source: 1 }), 'INVALID_INPUT')
  expectRenderError(() => parseAstRequestBody({ source: 'x', extra: 1 }), 'INVALID_INPUT')
  expectRenderError(() => parseAstRequestBody('x'), 'INVALID_INPUT')
})
