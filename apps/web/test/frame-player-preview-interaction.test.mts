import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Page } from '@playwright/test'
import {
  PreviewHarness,
  installBitmapHold,
  installLateFirstFrame,
  installPixelFault,
  setSlider,
  text,
  waitPositionFrame,
  waitSettledState,
  waitState,
  waitText,
  waitVersion,
} from './support/frame-player-preview-harness.mts'

let harness: PreviewHarness | undefined

before(
  async () => {
    harness = await PreviewHarness.start()
  },
  { timeout: 30000 },
)

after(async () => {
  await harness?.close()
})

function requireHarness(): PreviewHarness {
  assert(harness, '预览环境未启动')
  return harness
}

async function openReady(active: PreviewHarness, scenario?: string) {
  const opened = await active.openPreview()
  await opened.page.goto(active.previewUrl(scenario), { waitUntil: 'domcontentloaded' })
  await waitState(opened.page, 'frame-status', 'ready')
  return opened
}

async function assertRealtimeInitial(page: Page): Promise<void> {
  assert.match(await text(page, 'frame-position'), /帧 #13/)
  assert.match(await text(page, 'exact-position'), /回读 11\/20 s \/ 550 ms；呈现 271\/500 s \/ 542 ms/)
  assert.match(await text(page, 'observed-display'), /CFR24-SAMPLE#13/)
  assert.match(await text(page, 'attachment-label'), /0\.55s · sample-cfr24-v1\.webm/)
}

async function beginPlayback(page: Page): Promise<void> {
  await page.getByTestId('play-toggle').click()
  await waitState(page, 'frame-status', 'waiting')
  await waitText(page, 'attach-status', '定位')
  assert.equal(await page.getByTestId('attach-button').isDisabled(), true)
  await page.waitForFunction(
    () => {
      const video = document.querySelector('[data-testid="player-video"]')
      return video instanceof HTMLVideoElement && !video.paused && video.currentTime > 0.56
    },
    undefined,
    { timeout: 5000 },
  )
}

async function pauseAndVerifyFreshReadback(page: Page): Promise<void> {
  await page.getByTestId('play-toggle').click()
  const pausedState = await waitSettledState(page, 5000)
  const pausedSeconds = Number.parseFloat(await text(page, 'player-time'))
  assert.equal(Number.isFinite(pausedSeconds), true, '暂停后应显示实际回读秒数')
  assert.ok(pausedSeconds > 0.56, `暂停回读应晚于初始请求，实际 ${pausedSeconds}`)
  assert.notEqual(pausedSeconds, 0.55, '暂停不得复用初始请求或样本回读')
  if (pausedState === 'ready') {
    assert.match(await text(page, 'observed-display'), /CFR24-SAMPLE#\d+/)
    assert.match(await text(page, 'exact-position'), /呈现 \d/)
    assert.equal(await page.getByTestId('attach-button').isDisabled(), false)
    return
  }
  assert.match(await text(page, 'attach-status'), /不一致|无法证实/)
  assert.match(await text(page, 'not-executed-reason'), /未执行依据/)
  assert.equal(await page.getByTestId('attach-button').isDisabled(), true)
}

async function resumeAndSeekWhilePlaying(page: Page): Promise<void> {
  await page.getByTestId('play-toggle').click()
  await waitState(page, 'frame-status', 'waiting')
  await page.waitForFunction(
    () => {
      const video = document.querySelector('[data-testid="player-video"]')
      return video instanceof HTMLVideoElement && !video.paused
    },
    undefined,
    { timeout: 5000 },
  )
  await setSlider(page, '0.3')
  await waitPositionFrame(page, 7)
  assert.equal(
    await page
      .getByTestId('player-video')
      .evaluate((video) => (video instanceof HTMLVideoElement ? video.paused : false)),
    true,
  )
  assert.match(await text(page, 'player-time'), /0\.300/)
  assert.match(await text(page, 'observed-display'), /CFR24-SAMPLE#7/)
  assert.match(await text(page, 'exact-position'), /回读 3\/10 s \/ 300 ms；呈现 73\/250 s \/ 292 ms/)
  assert.equal(await text(page, 'attachment-label'), '0.30s · sample-cfr24-v1.webm')
}

async function holdVideoBitmaps(page: Page): Promise<void> {
  await page.evaluate(() => {
    const holder = window as unknown as {
      __holdVideoBitmaps: boolean
      __pendingBitmaps: unknown[]
    }
    holder.__holdVideoBitmaps = true
    holder.__pendingBitmaps.length = 0
  })
}

async function waitPendingBitmaps(page: Page, count: number): Promise<void> {
  await page.waitForFunction(
    (expected) => (window as unknown as { __pendingBitmaps: unknown[] }).__pendingBitmaps.length === expected,
    count,
    { timeout: 15000 },
  )
}

async function releaseBitmap(page: Page, index: number, settleMs = 0): Promise<void> {
  await page.evaluate(
    async ([slot, delay]) => {
      const holder = window as unknown as {
        __pendingBitmaps: { release: () => Promise<void> }[]
      }
      await holder.__pendingBitmaps[slot]!.release()
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
    },
    [index, settleMs] as const,
  )
}

async function disableHold(page: Page): Promise<void> {
  await page.evaluate(() => {
    ;(window as unknown as { __holdVideoBitmaps: boolean }).__holdVideoBitmaps = false
  })
}

test('拖动或暂停后按实际回读重新核对所见版本与画面', { timeout: 60000 }, async () => {
  const active = requireHarness()
  const { context, page, blocked } = await openReady(active, 'realtime')
  try {
    await assertRealtimeInitial(page)
    await beginPlayback(page)
    await pauseAndVerifyFreshReadback(page)

    await setSlider(page, '0.8')
    await waitPositionFrame(page, 19)
    assert.match(await text(page, 'frame-position'), /帧 #19/)
    assert.match(await text(page, 'exact-position'), /回读 4\/5 s \/ 800 ms；呈现 99\/125 s \/ 792 ms/)
    assert.match(await text(page, 'observed-display'), /CFR24-SAMPLE#19/)
    assert.equal(await text(page, 'attachment-label'), '0.80s · sample-cfr24-v1.webm')
    assert.match(await text(page, 'player-time'), /0\.800/)
    await page.screenshot({ path: active.screenshotPath('realtime.png'), fullPage: true })

    await page.getByTestId('attach-button').click()
    await page.getByTestId('evidence-record').waitFor({ state: 'visible' })
    assert.match(await text(page, 'evidence-frame-time'), /帧 #19/)
    assert.match(await text(page, 'evidence-frame-time'), /呈现 99\/125s（792 ms）/)
    assert.match(await text(page, 'evidence-observation'), /浏览器像素解码/)
    await resumeAndSeekWhilePlaying(page)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('逐帧拖动多个目标帧：以实际像素解码、呈现帧时间与回读共同核对', { timeout: 90000 }, async () => {
  const active = requireHarness()
  const { context, page, blocked } = await openReady(active)
  try {
    for (const [seconds, frameIndex, expectedExact] of [
      ['0.1', 2, /回读 1\/10 s \/ 100 ms；呈现 83\/1000 s \/ 83 ms/],
      ['0.25', 6, /回读 1\/4 s \/ 250 ms；呈现 1\/4 s \/ 250 ms/],
      ['0.55', 13, /回读 11\/20 s \/ 550 ms；呈现 271\/500 s \/ 542 ms/],
      ['0.8', 19, /回读 4\/5 s \/ 800 ms；呈现 99\/125 s \/ 792 ms/],
      ['0.97', 23, /回读 97\/100 s \/ 970 ms；呈现 479\/500 s \/ 958 ms/],
    ] as const) {
      await setSlider(page, seconds)
      await waitPositionFrame(page, frameIndex)
      assert.match(await text(page, 'frame-position'), new RegExp(`帧 #${frameIndex} `))
      assert.match(await text(page, 'observed-display'), new RegExp(`CFR24-SAMPLE#${frameIndex}$`))
      assert.equal(await page.getByTestId('observed-display').getAttribute('data-source'), 'frame-pixels')
      assert.equal(
        await page.getByTestId('frame-marker').getAttribute('data-observed-source'),
        'frame-pixels',
      )
      assert.match(await text(page, 'exact-position'), expectedExact)
    }
    await setSlider(page, '0.82')
    await waitText(page, 'exact-position', '回读 41/50 s / 820 ms；呈现 99/125 s / 792 ms')
    await waitState(page, 'frame-status', 'ready')
    assert.match(await text(page, 'frame-position'), /帧 #19 /)
    assert.match(await text(page, 'observed-display'), /CFR24-SAMPLE#19$/)
    assert.match(await text(page, 'player-time'), /0\.820/)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('异步画面解码迟到不覆盖较新的同版本定位', { timeout: 90000 }, async () => {
  const active = requireHarness()
  const { context, page, blocked } = await active.openPreview()
  await installBitmapHold(context)
  try {
    await page.goto(active.previewUrl(), { waitUntil: 'domcontentloaded' })
    await waitState(page, 'frame-status', 'ready')
    await holdVideoBitmaps(page)
    await setSlider(page, '0.8')
    await waitPendingBitmaps(page, 1)
    await setSlider(page, '0.2')
    await waitPendingBitmaps(page, 2)
    await releaseBitmap(page, 1)
    await waitPositionFrame(page, 4)
    assert.match(await text(page, 'observed-display'), /CFR24-SAMPLE#4$/)
    assert.match(await text(page, 'exact-position'), /回读 1\/5 s \/ 200 ms；呈现 167\/1000 s \/ 167 ms/)

    await releaseBitmap(page, 0, 80)
    assert.match(await text(page, 'frame-position'), /帧 #4 /)
    assert.match(await text(page, 'observed-display'), /CFR24-SAMPLE#4$/)
    assert.match(await text(page, 'player-time'), /0\.200/)
    assert.equal(await page.getByTestId('frame-marker').getAttribute('data-confirmed'), 'true')
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('异步画面解码迟到不覆盖切换后的版本与观测', { timeout: 90000 }, async () => {
  const active = requireHarness()
  const { context, page, blocked } = await active.openPreview()
  await installBitmapHold(context)
  try {
    await page.goto(active.previewUrl(), { waitUntil: 'domcontentloaded' })
    await waitState(page, 'frame-status', 'ready')
    await holdVideoBitmaps(page)
    await setSlider(page, '0.6')
    await waitPendingBitmaps(page, 1)
    await disableHold(page)
    await page.getByTestId('output-cfr24-output-v1').click()
    await waitVersion(page, 'cfr24-output-v1')
    await waitState(page, 'frame-status', 'ready')
    assert.match(await text(page, 'observed-display'), /CFR24-OUT1#0$/)
    assert.match(await text(page, 'frame-position'), /帧 #0 /)

    await releaseBitmap(page, 0, 80)
    assert.equal(await page.getByTestId('frame-player').getAttribute('data-version-id'), 'cfr24-output-v1')
    assert.match(await text(page, 'observed-display'), /CFR24-OUT1#0$/)
    assert.doesNotMatch(await text(page, 'observed-display'), /SAMPLE/)
    assert.match(await text(page, 'frame-position'), /帧 #0 /)
    assert.match(await text(page, 'player-time'), /0\.042/)
    assert.equal(await page.getByTestId('frame-marker').getAttribute('data-observed-source'), 'frame-pixels')
    await page.getByTestId('attach-button').click()
    await page.getByTestId('evidence-record').waitFor({ state: 'visible' })
    assert.match(await text(page, 'evidence-version'), /output-cfr24-v1\.webm/)
    assert.match(await text(page, 'evidence-frame-time'), /帧 #0/)
    assert.match(await text(page, 'evidence-frame-time'), /CFR24-OUT1#0/)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('像素条码不清晰或画面解码失败时阻断附图并给出提示', { timeout: 60000 }, async () => {
  const active = requireHarness()
  for (const [mode, expected] of [
    ['gray', /画面版本或帧标记不清晰/],
    ['reject', /读取画面失败/],
  ] as const) {
    const { context, page, blocked } = await active.openPreview()
    await installPixelFault(context, mode)
    try {
      await page.goto(active.previewUrl(), { waitUntil: 'domcontentloaded' })
      await waitState(page, 'frame-status', 'blocked')
      assert.match(await text(page, 'attach-status'), expected)
      assert.match(await text(page, 'not-executed-reason'), /未执行依据/)
      assert.equal(await page.getByTestId('attach-button').isDisabled(), true)
      assert.equal(await page.getByTestId('observed-display').count(), 0)
      assert.equal(await page.getByTestId('frame-marker').getAttribute('data-confirmed'), 'false')
      assert.match(await text(page, 'evidence-empty'), /暂无附图记录/)
      assert.deepEqual(blocked, [])
    } finally {
      await context.close()
    }
  }
})

test('首次定位期间迟到的首帧不能覆盖实际呈现帧', { timeout: 30000 }, async () => {
  const active = requireHarness()
  const { context, page, blocked } = await active.openPreview()
  try {
    await installLateFirstFrame(context)
    await page.goto(active.previewUrl('realtime'), { waitUntil: 'domcontentloaded' })
    const state = await waitSettledState(page)
    assert.equal(await page.getByTestId('player-video').getAttribute('data-late-frame'), '0')
    assert.equal(state, 'ready', await text(page, 'attach-status'))
    await assertRealtimeInitial(page)
    assert.equal(await page.getByTestId('attach-button').isDisabled(), false)
    assert.deepEqual(blocked, [])
    await page.screenshot({ path: active.screenshotPath('realtime-initial.png'), fullPage: true })
  } finally {
    await context.close()
  }
})

test('首次定位期间只有首帧回调时明确拒绝附图', { timeout: 30000 }, async () => {
  const active = requireHarness()
  const { context, page, blocked } = await active.openPreview()
  try {
    await installLateFirstFrame(context, 'first-only')
    await page.goto(active.previewUrl('realtime'), { waitUntil: 'domcontentloaded' })
    await waitState(page, 'frame-status', 'blocked')
    assert.match(await text(page, 'attach-status'), /等待浏览器呈现实际视频帧超时/)
    assert.equal(await page.getByTestId('attach-button').isDisabled(), true)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})
