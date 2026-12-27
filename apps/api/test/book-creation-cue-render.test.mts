import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { PALETTES } from '../src/books/studio-constants.ts'
import type { StudioScene } from '../src/books/studio-types.ts'
import { cuePool } from '../src/books/creation-cue-pool.ts'
import { directCues } from '../src/books/creation-cues.ts'
import { syntheticSpeechWav } from './support/book-studio-fixture.mts'
import { chromiumPathForTests } from './support/hypit-fixtures.mts'

const { BookStudioRenderer } = (await import(
  new URL('../dist/book-studio-renderer.js', import.meta.url).href
)) as typeof import('../src/book-studio-renderer.ts')
const { layoutPreviewFrame } = (await import(
  new URL('../dist/book-studio-layout-support.js', import.meta.url).href
)) as typeof import('../src/book-studio-layout-support.ts')
const scenes: StudioScene[] = ['开场', '对比两种方法', '结束'].map((text, i) => ({
  id: 'scene-' + i,
  from: i * 20,
  to: (i + 1) * 20,
  title: text,
  text,
  tokens: [text],
  page: 1,
  media: null,
  reason: '合成',
  motion: ['type-reveal', 'split-compare', 'book-close'][i]!,
}))
const pool = cuePool(
  [
    {
      sourceKey: 'HAT9-FX-pros_cons',
      title: '分栏',
      payload: {
        kind: 'effect',
        library: 'hat9',
        family: '对照',
        note: '合成',
        attachments: { source: ['f'.repeat(64)] },
      },
    },
  ],
  new Date(),
)
const planned = directCues(scenes, pool, 'fixture')
const input = { title: '合成图书', width: 1080, height: 1920, fps: 30, frames: 60, captions: [] }

test('自动排版在叠加可见时取样，无效果保留原取帧', () => {
  assert.equal(layoutPreviewFrame(scenes), 39)
  const frame = layoutPreviewFrame(planned)
  assert(frame >= 20 && frame < 33)
})

function pixels(input: Buffer) {
  return execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', 'pipe:0', '-an', '-vf', 'scale=108:192', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'],
    { input, timeout: 15000, maxBuffer: 2000000 },
  )
}
function distance(a: Buffer, b: Buffer) {
  assert.equal(a.length, b.length)
  return a.reduce((sum, x, i) => sum + Math.abs(x - b[i]!), 0)
}

test('同一镜头的预览与解码成片一致，split 在第 13 帧退场，重放无残留', { timeout: 100000 }, async (t) => {
  const previous = process.env.HYPIT_CHROMIUM_PATH
  const driver = process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER
  t.after(() => {
    if (previous === undefined) delete process.env.HYPIT_CHROMIUM_PATH
    else process.env.HYPIT_CHROMIUM_PATH = previous
    if (driver === undefined) delete process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER
    else process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = driver
  })
  process.env.HYPIT_CHROMIUM_PATH = chromiumPathForTests()
  process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
  const renderer = new BookStudioRenderer()
  const still = async (shots: StudioScene[], frame: number) =>
    (await renderer.renderLayoutPreviews({ ...input, scenes: shots, previewFrame: frame }))[0]!.bytes
  const preview = await still(planned, 26)
  const base = await still(scenes, 26)
  assert(!preview.equals(base), 'split 应改变画面')
  assert((await still(planned, 33)).equals(await still(scenes, 33)))
  assert(preview.equals(await still(planned, 26)))
  const film = await renderer.renderFilm({
    ...input,
    scenes: planned,
    palette: PALETTES[0]!,
    audio: syntheticSpeechWav(2),
    audioFileName: 'sample.wav',
    audioContentType: 'audio/wav',
  })
  const decoded = pixels(film.bytes)
  const size = 108 * 192
  assert.equal(decoded.length, size * 60)
  const frame = decoded.subarray(size * 26, size * 27)
  assert(distance(frame, pixels(preview)) < distance(frame, pixels(base)))
})

const examples = [
  ['对比', 'pros_cons', 'BarnDoorSplit ComicPanelSplit'],
  ['重点', 'callout write_on', 'DrawSvgTrace'],
  ['重点', 'scribble', 'MarkerUnderlineTitle StrokeSegmentBuild'],
  ['重点', 'scanline', 'ScanBracketSweep ScanlineAnnotateFocus'],
  ['步骤', 'steps chapter_bar', 'BeatStepListThemeCycle'],
  ['步骤', 'list_stack', 'CardStack ListStackPress'],
  ['输入文案', 'typewriter', 'GlassPillDictationTyping DocumentTypewriterReveal'],
  ['点击', '', 'RadialWave RadialRipplePhoneChips ReticleLockOn'],
  ['点击', 'burst', 'AttentionBounce'],
  ['开场', 'stamp_press stomp', ''],
  ['开场', 'mask_up', 'LineCarryTransition BlindsSlice'],
  ['开场', 'hud_lock', 'NeonFrameForerun BrandFrameSnap'],
] as const

function sampleShots() {
  return examples.flatMap(([text, hat, shot]) => {
    const rows = (library: string, ids: string, prefix: string) =>
      ids
        .split(' ')
        .filter(Boolean)
        .map((id) => ({
          sourceKey: prefix + id,
          title: '合成',
          payload: {
            kind: 'effect',
            library,
            note: '合成',
            family: '图书',
            attachments: { guide: ['d'.repeat(64)] },
          },
        }))
    return [...rows('hat9', hat, 'HAT9-FX-'), ...rows('shotcraft', shot, 'SHOTCRAFT-')].map((row) => {
      const result = directCues([{ ...scenes[0]!, text }, scenes[2]!], cuePool([row], new Date()), 'fixture')
      assert.equal(result[0]?.motionCue?.id, row.sourceKey)
      return result[0]!.motionCue!
    })
  })
}

test('34 个标识均能独立选入且在书卡区产生可重放的逐帧变化', { timeout: 60000 }, async () => {
  const { chromium } = await import('@playwright/test')
  const { buildBookHtml } = (await import(
    new URL('../dist/book-studio-html.js', import.meta.url).href
  )) as typeof import('../src/book-studio-html.ts')
  const cues = sampleShots()
  assert.equal(new Set(cues.map((c) => c.id)).size, 34)
  assert.equal(new Set(cues.map((c) => c.kind)).size, 12)
  const browser = await chromium.launch({
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  })
  try {
    const page = await browser.newPage({
      viewport: { width: 1080, height: 1920 },
      deviceScaleFactor: 0.25,
      serviceWorkers: 'block',
    })
    await page.route('**/*', (r) => r.abort())
    const shots = cues.map((motionCue, i) => ({ ...scenes[1]!, from: 40 * i, to: 40 * i + 40, motionCue }))
    await page.setContent(
      buildBookHtml({ ...input, frames: shots.length * 40, scenes: shots, palette: PALETTES[0]! }),
    )
    const clip = await page.locator('.card').boundingBox()
    assert(clip)
    async function card(frame: number) {
      await page.evaluate(
        (t) => (window as unknown as { renderBookFrame(f: number): void }).renderBookFrame(t),
        frame,
      )
      return page.screenshot({ clip: clip! })
    }
    const empty = await card(39)
    const title = page.locator('#scene-title')
    const original = await title.screenshot()
    const split = shots.find((shot) => shot.motionCue.kind === 'split')!
    await card(split.from + 6)
    assert(original.equals(await title.screenshot()), '分栏不能覆盖标题')
    for (const shot of shots) {
      const first = await card(shot.from + 3)
      const sample = await card(shot.from + 10)
      assert(!first.equals(empty), shot.motionCue.id)
      assert(!sample.equals(first), shot.motionCue.id)
      assert((await card(shot.to - 1)).equals(empty), shot.motionCue.id)
    }
  } finally {
    await browser.close()
  }
})
