import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  PreviewHarness,
  text,
  waitRegexText,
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

test('24 fps 显示帧 0 实测：主入口选带字幕样片，核对后附图记录模拟证据', { timeout: 40000 }, async () => {
  const active = requireHarness()
  const { context, page, blocked } = await active.openPreview()
  try {
    await page.goto(active.previewUrl(), { waitUntil: 'domcontentloaded' })
    await waitState(page, 'frame-status', 'ready')
    assert.equal(await page.getByTestId('frame-player').getAttribute('data-version-id'), 'cfr24-sample-v1')
    assert.equal(await page.getByTestId('frame-player').getAttribute('data-selection-reason'), 'stage-match')
    assert.equal(await page.getByTestId('observation-source').getAttribute('data-mode'), 'frame-pixels')
    assert.match(await text(page, 'observation-source'), /浏览器画面像素解码/)
    assert.match(await text(page, 'current-filename'), /sample-cfr24-v1\.webm/)
    assert.match(await text(page, 'frame-position'), /帧 #0/)
    assert.match(await text(page, 'frame-position'), /时基 1\/1000 · 区间 \[0, 42\) ms/)
    assert.match(
      await text(page, 'exact-position'),
      /请求 1\/24 s \/ 125\/3 ms；回读 20833\/500000 s \/ 20833\/500 ms；呈现 0 s \/ 0 ms/,
    )
    assert.equal(await text(page, 'attachment-label'), '0.04s · sample-cfr24-v1.webm')
    assert.match(await text(page, 'player-time'), /0\.042/)
    assert.equal(await page.getByTestId('frame-marker').getAttribute('data-observed-source'), 'frame-pixels')
    assert.equal(await page.getByTestId('frame-marker').getAttribute('data-confirmed'), 'true')
    assert.equal(await page.getByTestId('observed-display').getAttribute('data-source'), 'frame-pixels')
    assert.match(await text(page, 'observed-display'), /浏览器画面像素解码.*CFR24-SAMPLE#0/)
    const videoSource = await page.getByTestId('player-video').getAttribute('src')
    assert.match(videoSource ?? '', /\/cy-007\/fixtures\/sample-sub-v1\.webm$/)
    assert.equal(await page.getByTestId('attach-button').isDisabled(), false)

    const markers = await page.getByTestId('version-markers').locator('li').allTextContents()
    const markerTokens = markers.map((line) => line.split(' · ')[0])
    assert.equal(new Set(markerTokens).size >= 4, true)
    await page.screenshot({ path: active.screenshotPath('ready.png'), fullPage: true })

    await page.getByTestId('attach-button').click()
    await page.getByTestId('evidence-record').waitFor({ state: 'visible' })
    assert.match(await text(page, 'evidence-version'), /sample-cfr24-v1\.webm/)
    assert.match(await text(page, 'evidence-version'), /cfr24-sample-v1/)
    assert.match(await text(page, 'evidence-version'), /修订 7/)
    assert.match(await text(page, 'evidence-frame-time'), /帧 #0/)
    assert.match(await text(page, 'evidence-frame-time'), /时基 1\/1000/)
    assert.match(await text(page, 'evidence-frame-time'), /20833\/500 ms/)
    assert.match(await text(page, 'evidence-frame-time'), /呈现 0s（0 ms）/)
    assert.match(await text(page, 'evidence-frame-time'), /CFR24-SAMPLE#0/)
    assert.match(await text(page, 'evidence-observation'), /浏览器像素解码/)
    assert.match(await text(page, 'evidence-image'), /未涉及/)
    assert.match(await text(page, 'evidence-usage'), /未涉及/)
    assert.match(await text(page, 'evidence-status'), /模拟/)
    await page.screenshot({ path: active.screenshotPath('ready-evidence.png'), fullPage: true })
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('数学边界命中帧 1 的算例取帧 1，精确定位与标签分开保存', { timeout: 40000 }, async () => {
  const active = requireHarness()
  const { context, page, blocked } = await active.openPreview()
  try {
    await page.goto(active.previewUrl('cfr24-boundary-one'), { waitUntil: 'domcontentloaded' })
    await waitState(page, 'frame-status', 'ready')
    assert.equal(await page.getByTestId('observation-source').getAttribute('data-mode'), 'test-double')
    assert.match(await text(page, 'observation-source'), /固定注入测试替身.*不代表真实画面/)
    assert.equal(await page.getByTestId('observed-display').getAttribute('data-source'), 'test-double')
    assert.match(await text(page, 'frame-position'), /帧 #1/)
    assert.match(await text(page, 'frame-position'), /区间 \[125\/3, 250\/3\) ms/)
    assert.match(await text(page, 'exact-position'), /请求 1\/24 s \/ 125\/3 ms/)
    assert.equal(await text(page, 'attachment-label'), '0.04s · sample-cfr24-v1.webm')
    await page.getByTestId('attach-button').click()
    await page.getByTestId('evidence-record').waitFor({ state: 'visible' })
    assert.match(await text(page, 'evidence-frame-time'), /帧 #1/)
    assert.match(await text(page, 'evidence-frame-time'), /时基 1\/12000/)
    assert.match(await text(page, 'evidence-frame-time'), /呈现 未读取/)
    assert.match(await text(page, 'evidence-observation'), /固定注入测试替身/)

    await page.getByTestId('seek-slider').evaluate((element, value) => {
      const input = element as HTMLInputElement
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.bind(input)
      setter?.(value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }, '0.2')
    await waitState(page, 'frame-status', 'blocked')
    assert.match(await text(page, 'attach-status'), /固定注入测试替身不可沿用/)
    assert.equal(await page.getByTestId('attach-button').isDisabled(), true)

    await page.getByTestId('output-cfr24-output-v1').click()
    await waitVersion(page, 'cfr24-output-v1')
    await waitState(page, 'frame-status', 'blocked')
    assert.match(await text(page, 'attach-status'), /固定注入测试替身不可沿用/)
    assert.equal(await page.getByTestId('observed-display').count(), 0)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('输出列表取点击的历史输出自身，同一时刻标记不同且不回落原始素材', { timeout: 40000 }, async () => {
  const active = requireHarness()
  const { context, page, blocked } = await active.openPreview()
  try {
    await page.goto(active.previewUrl(), { waitUntil: 'domcontentloaded' })
    await waitState(page, 'frame-status', 'ready')
    const sampleMarker = await page.getByTestId('frame-marker').getAttribute('data-marker')

    await page.getByTestId('output-cfr24-output-v1').click()
    await waitVersion(page, 'cfr24-output-v1')
    await waitState(page, 'frame-status', 'ready')
    assert.match(await text(page, 'current-filename'), /output-cfr24-v1\.webm/)
    const outputMarker = await page.getByTestId('frame-marker').getAttribute('data-marker')
    assert.notEqual(outputMarker, sampleMarker)
    assert.match(outputMarker ?? '', /^CFR24-OUT1#0$/)
    assert.equal(await page.getByTestId('frame-marker').getAttribute('data-observed-source'), 'frame-pixels')
    assert.match(await text(page, 'observed-display'), /CFR24-OUT1#0/)
    assert.match(await text(page, 'frame-position'), /帧 #0/)
    assert.match(await text(page, 'attachment-label'), /0\.04s · output-cfr24-v1\.webm/)
    const videoSource = await page.getByTestId('player-video').getAttribute('src')
    assert.match(videoSource ?? '', /\/cy-007\/fixtures\/output-history-v1\.webm$/)
    assert.doesNotMatch(videoSource ?? '', /raw-v1/)
    await page.screenshot({ path: active.screenshotPath('output-history.png'), fullPage: true })

    await page.getByTestId('attach-button').click()
    await page.getByTestId('evidence-record').waitFor({ state: 'visible' })
    assert.match(await text(page, 'evidence-version'), /output-cfr24-v1\.webm/)
    assert.match(await text(page, 'evidence-version'), /CFR24-OUT1/)

    await page.getByTestId('select-main').click()
    await waitVersion(page, 'cfr24-sample-v1')
    await waitState(page, 'frame-status', 'ready')
    const backSource = await page.getByTestId('player-video').getAttribute('src')
    assert.match(backSource ?? '', /\/cy-007\/fixtures\/sample-sub-v1\.webm$/)
    assert.doesNotMatch(backSource ?? '', /raw-v1/)
    assert.match(await text(page, 'observed-display'), /CFR24-SAMPLE#0/)
    assert.doesNotMatch(await text(page, 'observed-display'), /OUT1/)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('主入口未匹配当前阶段时取详情最后一个播放器，不取未剪辑原片', { timeout: 40000 }, async () => {
  const active = requireHarness()
  const { context, page, blocked } = await active.openPreview()
  try {
    await page.goto(active.previewUrl('fallback-detail'), { waitUntil: 'domcontentloaded' })
    await waitState(page, 'frame-status', 'ready')
    assert.equal(await page.getByTestId('frame-player').getAttribute('data-version-id'), 'cfr24-detail-last')
    assert.equal(await page.getByTestId('frame-player').getAttribute('data-selection-reason'), 'details-last')
    assert.match(await text(page, 'current-filename'), /detail-last-cfr24-v1\.webm/)
    assert.equal(await page.getByTestId('frame-marker').getAttribute('data-marker'), 'CFR24-DETAIL-LAST#0')
    assert.equal(await page.getByTestId('frame-marker').getAttribute('data-observed-source'), 'frame-pixels')
    assert.match(await text(page, 'observed-display'), /CFR24-DETAIL-LAST#0/)
    const source = await page.getByTestId('player-video').getAttribute('src')
    assert.doesNotMatch(source ?? '', /raw-v1/)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('无法证实显示帧或版本标记不一致时提示且禁用附图', { timeout: 60000 }, async () => {
  const active = requireHarness()
  for (const [scenario, expected] of [
    ['unconfirmed', '无法证实'],
    ['version-mismatch', '版本标记'],
    ['frame-mismatch', '不一致'],
  ] as const) {
    const { context, page, blocked } = await active.openPreview()
    try {
      await page.goto(active.previewUrl(scenario), { waitUntil: 'domcontentloaded' })
      await waitState(page, 'frame-status', 'blocked')
      await waitText(page, 'attach-status', expected)
      assert.equal(await page.getByTestId('attach-button').isDisabled(), true)
      assert.match(await text(page, 'not-executed-reason'), /未执行依据/)
      if (scenario === 'unconfirmed') {
        await page.screenshot({ path: active.screenshotPath('unconfirmed.png'), fullPage: true })
      }
      assert.deepEqual(blocked, [])
    } finally {
      await context.close()
    }
  }
})

test('忙碌、修订过期、越界与契约无法无损表达时禁用附图并给出未执行依据', { timeout: 90000 }, async () => {
  const active = requireHarness()
  for (const [scenario, expected] of [
    ['stale-revision', '重新选择'],
    ['busy', '处理中'],
    ['out-of-range', '越界|超出'],
    ['contract-loss', '整数毫秒'],
    ['image-unavailable', '图片输入不可用'],
    ['task-paused', '任务已暂停'],
  ] as const) {
    const { context, page, blocked } = await active.openPreview()
    try {
      await page.goto(active.previewUrl(scenario), { waitUntil: 'domcontentloaded' })
      await waitState(page, 'frame-status', 'blocked')
      await waitRegexText(page, 'attach-status', expected)
      assert.equal(await page.getByTestId('attach-button').isDisabled(), true)
      assert.match(await text(page, 'not-executed-reason'), /未执行依据/)
      assert.deepEqual(blocked, [])
    } finally {
      await context.close()
    }
  }
})

test('视频未加载或无可解尺寸时提示等待并禁用附图', { timeout: 60000 }, async () => {
  const active = requireHarness()
  const loading = await active.openPreview()
  try {
    await loading.page.route('**/cy-007/fixtures/**', (route) => route.abort())
    await loading.page.goto(active.previewUrl(), { waitUntil: 'domcontentloaded' })
    await waitState(loading.page, 'frame-status', 'waiting')
    await waitText(loading.page, 'attach-status', '加载')
    assert.equal(await loading.page.getByTestId('attach-button').isDisabled(), true)
    assert.deepEqual(loading.blocked, [])
  } finally {
    await loading.context.close()
  }

  const broken = await active.openPreview()
  try {
    await broken.page.route('**/cy-007/fixtures/**', (route) =>
      route.fulfill({ status: 200, contentType: 'video/webm', body: '' }),
    )
    await broken.page.goto(active.previewUrl(), { waitUntil: 'domcontentloaded' })
    await waitState(broken.page, 'frame-status', 'waiting')
    await waitText(broken.page, 'attach-status', '加载')
    assert.equal(await broken.page.getByTestId('attach-button').isDisabled(), true)
    assert.deepEqual(broken.blocked, [])
  } finally {
    await broken.context.close()
  }
})

test('定位时间线在切宽和换主题后保持同一播放器、附图证据与键盘焦点', { timeout: 40000 }, async () => {
  const active = requireHarness()
  const { context, page, blocked } = await active.openPreview()
  try {
    await page.goto(active.previewUrl(), { waitUntil: 'domcontentloaded' })
    await waitState(page, 'frame-status', 'ready')
    const timeline = page.getByRole('region', { name: '时间线' })
    const slider = timeline.getByRole('slider', { name: '定位时间（秒）' })
    assert.equal(await slider.isVisible(), true)
    const video = page.getByTestId('player-video')
    const original = await video.elementHandle()
    const position = await text(page, 'exact-position')
    await page.getByTestId('attach-button').press('Enter')
    await page.getByTestId('evidence-record').waitFor()
    await slider.focus()
    const requests: string[] = []
    page.on('request', (request) => {
      if (request.resourceType() === 'media' || request.method() === 'POST') requests.push(request.url())
    })
    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: 844 })
      for (const colorScheme of ['dark', 'light'] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
        await page.locator('html[data-theme="' + colorScheme + '"]').waitFor()
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
        assert.equal(await slider.evaluate((node) => node === document.activeElement), true)
        assert.equal(await video.evaluate((node, initial) => node === initial, original), true)
        assert.equal(await text(page, 'exact-position'), position)
        assert.equal(await page.getByTestId('evidence-record').count(), 1)
      }
    }
    assert.deepEqual(requests, [])
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})
