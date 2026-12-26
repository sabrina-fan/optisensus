import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'

process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
import { buildCardHtml, escapeHtml, verifyRenderedFonts } from '../src/render/card-template.ts'
import { RenderError } from '../src/render/errors.ts'
import {
  evaluatePage,
  launchSandboxChromium,
  openSandboxPage,
  readRenderedFonts,
  sandboxChromiumArgs,
  type SandboxChromium,
} from '../src/render/chromium.ts'
import { buildSandboxEnv } from '../src/render/sandbox-policy.ts'
import { createSandboxJob } from '../src/render/sandbox-runtime.ts'
import { createSandboxScratch } from '../src/render/scratch.ts'
import { expectRenderError, expectRenderRejection, renderTools, tempDir } from './support/render-fixtures.mts'

type CleanupContext = { after(fn: () => Promise<void> | void): void }

async function launchTestChromium(dir: string): Promise<SandboxChromium> {
  const profileDir = join(dir, 'profile')
  await mkdir(profileDir)
  const job = createSandboxJob(
    {
      root: dir,
      inputDir: join(dir, 'input'),
      workDir: join(dir, 'work'),
      outputDir: join(dir, 'output'),
      tmpDir: join(dir, 'tmp'),
      homeDir: join(dir, 'home'),
      configDir: join(dir, 'config'),
      cacheDir: join(dir, 'cache'),
      profileDir,
      framesDir: join(dir, 'frames'),
      stageDir: join(dir, 'stage'),
    },
    { extraMounts: [] },
  )
  return launchSandboxChromium({
    job,
    chromiumPath: renderTools().chromiumPath,
    profileDir,
    env: buildSandboxEnv({ tmpDir: dir, homeDir: dir, configDir: dir, cacheDir: dir }),
    width: 320,
    height: 180,
    timeoutMs: 15_000,
  })
}

async function startLeakServer(t: CleanupContext): Promise<{ port: number; hits: string[] }> {
  const hits: string[] = []
  const server = createServer((request, response) => {
    hits.push(request.url ?? '')
    response.end('leak')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })
  const address = server.address()
  if (address === null || typeof address === 'string') assert.fail('本地测试服务未监听端口')
  return { port: address.port, hits }
}

function externalFetchScript(port: number): string {
  return `(async () => {
    const results = []
    try { const r = await fetch('http://127.0.0.1:${port}/leak'); results.push('ok:' + r.status) }
    catch (error) { results.push('blocked:' + error.name) }
    try { const r = await fetch('http://localhost:${port}/leak2'); results.push('ok:' + r.status) }
    catch (error) { results.push('blocked2:' + error.name) }
    return results
  })()`
}

test('字体校验只接受清单字体与受控回退', () => {
  const matched = verifyRenderedFonts('Noto Sans CJK SC', ['Noto Sans CJK SC'], 'linux')
  assert.equal(matched.matched, true)
  assert.equal(matched.fallback, false)
  assert.equal(matched.approved, true)
  assert.equal(matched.license, 'OFL-1.1')
  const macFallback = verifyRenderedFonts('Noto Sans CJK SC', ['蘋方-簡'], 'darwin')
  assert.equal(macFallback.matched, false)
  assert.equal(macFallback.fallback, true)
  const darwinEnglishFallback = verifyRenderedFonts('Noto Sans CJK SC', ['PingFang SC'], 'darwin')
  assert.equal(darwinEnglishFallback.fallback, true)
  expectRenderError(
    () => verifyRenderedFonts('Noto Sans CJK SC', ['PingFang SC'], 'linux'),
    'RENDER_FONT_UNSUPPORTED',
    /PingFang SC/u,
  )
  for (const platform of ['darwin', 'linux'] as const) {
    expectRenderError(
      () => verifyRenderedFonts('Noto Sans CJK SC', ['Comic Sans MS'], platform),
      'RENDER_FONT_UNSUPPORTED',
      /Comic Sans MS/u,
    )
    expectRenderError(() => verifyRenderedFonts('Noto Sans CJK SC', [], platform), 'RENDER_FONT_UNSUPPORTED')
  }
  for (const family of ['Microsoft YaHei', 'Unknown Font']) {
    expectRenderError(
      () => verifyRenderedFonts(family, [family], 'linux'),
      'RENDER_FONT_FORBIDDEN',
      `FONT:${family}`,
    )
  }
})

test('固定卡片模板转义标题并只引用本地数据', () => {
  assert.equal(escapeHtml(`<a href="x">&'`), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;')
  const html = buildCardHtml({
    width: 320,
    height: 180,
    frames: 4,
    fontFamily: 'Noto Sans CJK SC',
    title: '<b>标题</b>',
    dataUrl: 'data:image/png;base64,AAAA',
  })
  assert.ok(html.includes('&lt;b&gt;标题&lt;/b&gt;'))
  assert.ok(!html.includes('<b>标题</b>'))
  assert.ok(html.includes('src="data:image/png;base64,AAAA"'))
  assert.ok(html.includes('font-family:"Noto Sans CJK SC"'))
  assert.ok(html.includes('var frames = 4;'))
  assert.ok(html.includes('__renderSandboxFrame'))
})

test('Chromium 启动参数经管道传输 CDP 并关闭后台外联', () => {
  const args = sandboxChromiumArgs({ profileDir: '/tmp/profile', width: 320, height: 180 })
  assert.ok(args.includes('--disable-background-networking'))
  assert.ok(args.includes('--host-resolver-rules=MAP * ~NOTFOUND'))
  assert.ok(args.includes('--remote-debugging-pipe'))
  assert.equal(
    args.some((arg) => arg.startsWith('--remote-debugging-port')),
    false,
  )
  assert.ok(args.includes('--user-data-dir=/tmp/profile'))
  assert.ok(args.includes('--window-size=320,180'))
  assert.ok(args.includes('about:blank'))
  assert.ok(args.includes('--disable-features=Translate,MediaRouter,OptimizationHints'))
  assert.equal(args.includes('--no-sandbox'), process.getuid?.() === 0)
  assert.ok(
    sandboxChromiumArgs({ profileDir: '/tmp/profile', width: 320, height: 180, noSandbox: true }).includes(
      '--no-sandbox',
    ),
  )
})

test('Chromium 启动拒绝非白名单环境与缺失依赖', async (t) => {
  const dir = await tempDir(t, 'render-chromium-')
  const profileDir = join(dir, 'profile')
  await mkdir(profileDir)
  const env = buildSandboxEnv({
    tmpDir: dir,
    homeDir: dir,
    configDir: dir,
    cacheDir: dir,
  })
  const tools = renderTools()
  const job = createSandboxJob(await createSandboxScratch(dir))
  await expectRenderRejection(
    launchSandboxChromium({
      job,
      chromiumPath: tools.chromiumPath,
      profileDir,
      env: { ...env, AWS_SECRET_ACCESS_KEY: 'x' },
      width: 320,
      height: 180,
      timeoutMs: 5_000,
    }),
    'RENDER_ENV_FORBIDDEN',
    'ENV:AWS_SECRET_ACCESS_KEY',
  )
  await expectRenderRejection(
    launchSandboxChromium({
      job,
      chromiumPath: join(dir, 'no-such-chromium'),
      profileDir,
      env,
      width: 320,
      height: 180,
      timeoutMs: 5_000,
    }),
    'RENDER_DEPENDENCY_MISSING',
    /ENOENT/u,
  )
})

test('Chromium 命令在 worker 流超时后保持超时语义', async () => {
  const chromium = {
    client: {
      send: async () => {
        throw new Error('CDP 连接已关闭')
      },
    },
    version: { product: '', userAgent: '', protocolVersion: '' },
    blockedRequests: [],
    failure: () => new RenderError('RENDER_TIMEOUT', 'Chromium超时'),
    close: async () => undefined,
  } as unknown as SandboxChromium
  await expectRenderRejection(evaluatePage(chromium, 'session', '1', Date.now() + 15_000), 'RENDER_TIMEOUT')
})

test('CDP 网络守卫阻断 HTTP 外联并记录请求', async (t) => {
  const dir = await tempDir(t, 'render-cdp-')
  const { port, hits } = await startLeakServer(t)
  const html = `<!doctype html><html><body><div id="render-caption">字体校验文本</div></body></html>`
  const chromium = await launchTestChromium(dir)
  try {
    assert.match(chromium.version.product, /HeadlessChrome/u)
    const page = await openSandboxPage(chromium, {
      html,
      width: 320,
      height: 180,
      deadline: Date.now() + 15_000,
    })
    const deadline = Date.now() + 15_000
    const fonts = await readRenderedFonts(chromium, page.sessionId, '#render-caption', deadline)
    assert.ok(fonts.length > 0)
    const externalResult = await evaluatePage(chromium, page.sessionId, externalFetchScript(port), deadline)
    assert.deepEqual(externalResult, ['blocked:TypeError', 'blocked2:TypeError'])
    assert.equal(hits.length, 0)
    assert.ok(chromium.blockedRequests.some((item) => item.url.includes('127.0.0.1')))
    assert.ok(chromium.blockedRequests.some((item) => item.url.includes('localhost')))
    assert.ok(chromium.blockedRequests.every((item) => item.reason === 'external-network-blocked'))
    const allowed = await evaluatePage(
      chromium,
      page.sessionId,
      `(async () => { const r = await fetch('data:text/plain,ok'); return await r.text() })()`,
      deadline,
    )
    assert.equal(allowed, 'ok')
    assert.equal(await evaluatePage(chromium, page.sessionId, '1 + 1', deadline), 2)
  } finally {
    await chromium.close()
  }
})

test('MP-007 逐个核对实际字形使用的字体，命中目标字体不能掩盖未批准的混用', () => {
  const requested = 'Noto Sans CJK SC'
  for (const platform of ['linux', 'darwin'] as const) {
    for (const other of ['Microsoft YaHei', 'Comic Sans MS', 'Unlisted CJK font']) {
      for (const families of [
        [requested, other],
        [other, requested],
      ]) {
        expectRenderError(() => verifyRenderedFonts(requested, families, platform), 'RENDER_FONT_UNSUPPORTED')
      }
    }
  }
  expectRenderError(
    () => verifyRenderedFonts(requested, ['PingFang SC', 'Unlisted CJK font'], 'darwin'),
    'RENDER_FONT_UNSUPPORTED',
  )
  const mixed = verifyRenderedFonts(requested, [requested, 'PingFang SC'], 'darwin')
  assert.equal(mixed.matched, true)
  assert.equal(mixed.fallback, true)
})
