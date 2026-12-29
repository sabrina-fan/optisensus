import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { chromium, expect, type Page, type Route } from '@playwright/test'

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function checkedObject(value: unknown) {
  assert.ok(isObject(value))
  return value
}
const root = fileURLToPath(new URL('../', import.meta.url))
async function bundle() {
  const vite = createRequire(import.meta.resolve('vitest')).resolve('vite')
  const { build } = (await import(vite)) as typeof import('vitest/node').Vite
  const entry = resolve(root, 'test/dub-offline.tsx')
  const result = await build({
    root,
    oxc: { jsx: { runtime: 'automatic' } },
    configFile: false,
    envDir: false,
    envFile: false,
    logLevel: 'error',
    plugins: [
      {
        name: 'ic-dub-offline',
        resolveId: (id: string) => (id === entry ? id : null),
        load: (id: string) =>
          id === entry
            ? `
 import {createRoot} from 'react-dom/client'
 import {PopostWorkspace} from '../app/workbench/[workbench]/projects/[projectId]/popost/PopostWorkspace.tsx'
 import {RemakeReplicaPanel} from '../app/ic-015/remake/RemakeReplicaPanel.tsx'
 import styles from '../app/ic-015/remake/Remake.module.css'
 const props={workspaceId:'ws',projectId:'project',canWrite:true}
 createRoot(document.querySelector('main')).render(location.pathname==='/popost'?<PopostWorkspace {...props} handoff={null}/>:<div className={styles.page}><RemakeReplicaPanel {...props} reference={{id:'ref',fileName:'合成参考片.mp4'}}/></div>)
 `
            : null,
      },
    ],
    build: { write: false, minify: false, cssCodeSplit: false, rolldownOptions: { input: entry } },
  })
  assert.ok(!Array.isArray(result) && 'output' in result)
  const { output } = result
  const style = output.find((o) => o.fileName.endsWith('.css'))
  assert.ok(style?.type === 'asset' && typeof style.source === 'string')
  return {
    js: output.find((o) => o.type === 'chunk')!.code,
    css: style.source,
  }
}
const engine = {
  engine: 'self',
  label: '自研场景引擎',
  runtime: { available: true },
  license: {
    approved: true,
    state: 'approved',
    internalOnly: false,
    basis: '离线',
    evidenceRef: 'self',
    licenseNotice: '离线测试',
  },
}
const names: Record<string, string> = {
  'speech.vad': '语音端点检测',
  'audio.separation': '人声背景分离',
  'speech.synthesize': '百炼旁白',
}
const shots = [0, 1].map((index) => ({
  index,
  startFrame: index * 90,
  endFrame: index * 90 + 90,
  frames: 90,
  heading: '山间清晨',
  body: '晨光照进小径',
  review: { status: 'pending' },
  source: { sourceVersionId: 'ref' },
  replacement: null,
  ocrText: [],
  camera: 'fixed',
  transition: 'cut',
  transitionFrames: 0,
  direction: 'left',
  amount: 0,
}))
const completed = {
  runId: 'r1',
  status: 'succeeded',
  version: 2,
  kind: 'preview',
  attempt: 1,
  review: {
    referenceFrames: 180,
    outputFrames: 180,
    unreplacedShots: [1, 2],
    replacedShots: [],
    flagged: [],
    notes: [],
    dubbing: {
      analysis: { vad: { segments: [{}, {}], coverage: [{}] }, separation: {} },
      scenes: [
        { source: 'uploaded', rate: 1, spokenSeconds: 2 },
        { source: 'synthesized', rate: 1.2, delayMs: 250, spokenSeconds: 2.5 },
      ],
    },
  },
}

function recording() {
  const wav = Buffer.alloc(16044)
  wav.write('RIFF')
  wav.writeUInt32LE(16036, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(8000, 24)
  wav.writeUInt32LE(16000, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(16000, 40)
  for (let i = 0; i < 8000; i++)
    wav.writeInt16LE(Math.round(2400 * Math.sin((2 * Math.PI * 440 * i) / 8000)), 44 + i * 2)
  return wav
}

function mockState() {
  const plan = {
    planId: 'plan',
    referenceId: 'ref',
    name: '测试',
    latestVersion: 1,
    analysisStatus: 'ready',
    analysis: {
      sound: { hasAudio: true },
      notes: [],
      shotCount: 2,
      frames: 180,
      width: 1280,
      height: 720,
      fps: 30,
      officialCuts: 1,
    },
  }
  const audio: Record<string, unknown> = { sound: 'original', volume: 100 }
  return {
    plan,
    audio,
    saved: undefined as Record<string, unknown> | undefined,
    popostPreviews: 0,
    runs: 0,
    preview: false,
    revoked: false,
    external: Array<string>(),
    wav: recording(),
  }
}

type MockState = ReturnType<typeof mockState>
function capabilities(url: URL, revoked: boolean) {
  const purpose = url.searchParams.get('purpose')!
  return {
    profiles: [
      {
        purpose,
        profileKey: purpose,
        provider: purpose === 'speech.synthesize' ? 'bailian' : 'volcengine-mediakit',
        displayName: names[purpose],
        modelId: 'demo',
        capabilities: [purpose],
        configVersion: 2,
        available: true,
        unavailableReason: null,
        rateLimit: null,
        authorization: { state: revoked ? 'revoked' : 'active', authorized: !revoked, expiresAt: null },
        parameters:
          purpose === 'speech.synthesize' ? { voice: { type: 'enum', required: true, enum: ['清音'] } } : {},
      },
    ],
  }
}

function remakePlan(route: Route, state: MockState) {
  const { plan } = state
  const request = route.request()
  if (request.method() === 'PATCH') {
    state.audio = checkedObject(checkedObject(request.postDataJSON()).audio)
    plan.latestVersion++
  }
  return {
    plan,
    version: { version: plan.latestVersion, snapshot: { audio: state.audio, shots } },
    versions: [],
    runs: state.preview ? [completed] : [],
  }
}

function editorRequest(route: Route, path: string, state: MockState) {
  const request = route.request()
  const { plan } = state
  const ok = (data: object) => route.fulfill({ json: { status: 'ok', ...data } })
  if (path.endsWith('/engines')) return ok({ engines: [engine] })
  if (path.endsWith('/remake-plans')) return ok({ plans: [plan] })
  if (path.endsWith('/remake-plans/plan')) return ok(remakePlan(route, state))
  if (path.endsWith('/popost/projects')) {
    if (request.method() === 'GET') return ok({ projects: [] })
    state.saved = checkedObject(checkedObject(request.postDataJSON()).spec)
    const project = {
      popostId: 'p',
      name: '合成工程',
      latestVersion: 1,
      createdAt: 'today',
      updatedAt: 'today',
    }
    return ok({
      project,
      version: {
        version: 1,
        createdAt: 'today',
        name: project.name,
        snapshotDigest: 'demo',
        spec: state.saved,
      },
      versions: [],
      renders: [],
      reused: false,
    })
  }
  if (path.endsWith('/popost/projects/p/previews')) {
    state.popostPreviews++
    assert.equal(checkedObject(request.postDataJSON()).version, 1)
    return route.fulfill({
      status: 422,
      json: { code: 'POPOST_MEDIA_INVALID', message: '人声检测失败，请检查授权并按原请求查单' },
    })
  }
  if (path.endsWith('/previews')) {
    assert.equal(checkedObject(request.postDataJSON()).version, 2)
    state.preview = true
    return ok({ run: completed })
  }
  if (request.method() === 'POST') {
    state.runs++
    return route.fulfill({
      status: 422,
      json: { code: 'REMAKE_PLAN_RENDER_FAILED', message: '分离失败，请手动选择原版兼容混音' },
    })
  }
  return route.abort()
}

async function intercept(page: Page, state: MockState, { js, css }: Awaited<ReturnType<typeof bundle>>) {
  const { wav, external } = state
  await page.route('**/*', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== 'http://localhost:4173') {
      external.push(url.origin)
      return route.abort()
    }
    const path = url.pathname
    if (request.isNavigationRequest())
      return route.fulfill({
        contentType: 'text/html',
        body:
          '<!doctype html><meta charset="utf-8"><style>' +
          css +
          '</style><main></main><script type="module" src="/bundle.js"></script>',
      })
    if (path === '/bundle.js') return route.fulfill({ contentType: 'text/javascript', body: js })
    const ok = (data: object) => route.fulfill({ json: { status: 'ok', ...data } })
    if (path.endsWith('/assets/uploads'))
      return ok({
        upload: {
          uploadId: 'u',
          partSizeBytes: 65536,
          partCount: 1,
          uploadGrant: { method: 'PUT', url: url.origin + '/part' },
        },
      })
    if (path === '/part') {
      assert.deepEqual(request.postDataBuffer(), wav)
      return route.fulfill({ status: 200, body: '' })
    }
    if (path.endsWith('/uploads/u/complete')) {
      assert.equal(checkedObject(request.postDataJSON()).category, 'audio')
      return ok({ asset: { id: 'a', currentVersion: { versionId: 'take' } } })
    }
    if (path.endsWith('/capabilities')) return ok(capabilities(url, state.revoked))
    return editorRequest(route, path, state)
  })
}

const risk = '与说话声重叠的短音效可能变弱或消失'

async function verifyPopost(page: Page, state: MockState, dir: string) {
  const { wav } = state
  await page.goto('http://localhost:4173/popost')
  await page.getByLabel('按参考片换配音').check()
  const mode = page.getByLabel('混音方式')
  await expect(mode).toHaveValue('compatible')
  await expect(page.getByText(risk)).toHaveCount(0)
  await mode.selectOption('separate')
  await expect(page.getByText(risk)).toBeVisible()
  await expect(page.getByLabel('背景音量（%）')).toHaveValue('100')
  await mode.selectOption('compatible')
  await expect(page.getByText(risk)).toHaveCount(0)
  await page.getByLabel('参考片版本 ID').fill('ref')
  await page.getByLabel('人声检测配置').selectOption('speech.vad')
  await page.getByLabel('旁白模型').selectOption('speech.synthesize')
  await page.getByLabel('授权音色').selectOption('清音')
  await page.getByLabel('第 1 镜实录').setInputFiles({ name: 'take.wav', mimeType: 'audio/wav', buffer: wav })
  await expect(page.getByTestId('popost-scene-0-audio')).toHaveValue('take')
  await page.getByTestId('popost-create-button').click()
  await expect(page.getByTestId('popost-save-button')).toBeEnabled()
  assert.equal(checkedObject(state.saved?.dub).mode, 'compatible')
  await page.getByTestId('popost-dub').screenshot({ path: resolve(dir, 'ic-014.png') })
  page.once('dialog', (d) => d.dismiss())
  await page.getByTestId('popost-preview-button').click()
  assert.equal(state.runs, 0)
  assert.equal(state.popostPreviews, 0)
  page.once('dialog', (d) => d.accept())
  await page.getByTestId('popost-preview-button').click()
  await expect(page.getByTestId('popost-action-status')).toContainText('人声检测失败')
}

async function verifyRemake(page: Page, state: MockState, dir: string) {
  await page.goto('http://localhost:4173/remake')
  await page.getByLabel('声音方式').selectOption('dub')
  await expect(page.getByLabel('混音方式')).toHaveValue('compatible')
  await page.getByLabel('混音方式').selectOption('separate')
  await page.getByLabel('分离配置').selectOption('audio.separation')
  await page.getByLabel('第 1 镜录音版本').fill('take')
  await page.getByLabel('自动旁白').check()
  await page.getByLabel('旁白模型').selectOption('speech.synthesize')
  await page.getByLabel('授权音色').selectOption('清音')
  await page.getByLabel('对齐原片节奏').check()
  await page.getByLabel('人声检测配置').selectOption('speech.vad')
  await expect(page.getByTestId('replica-export-button')).toBeDisabled()
  await page.getByRole('button', { name: '保存声音设置' }).click()
  await expect(page.getByTestId('replica-version-badge')).toHaveText('v2')
  assert.equal(state.audio.sound, 'dub')
  await page.reload()
  await expect(page.getByLabel('混音方式')).toHaveValue('separate')
  await expect(page.getByText(risk)).toBeVisible()
  await expect(page.getByLabel('第 1 镜录音版本')).toHaveValue('take')
  await expect(page.getByTestId('replica-dub')).toContainText('旁白合成 1 镜')
  await page.getByTestId('replica-dub').screenshot({ path: resolve(dir, 'ic-015.png') })
  page.once('dialog', (d) => d.dismiss())
  await page.getByTestId('replica-export-button').click()
  assert.equal(state.runs, 0)
  page.once('dialog', (d) => d.accept())
  await page.getByTestId('replica-export-button').click()
  await expect(page.getByText('分离失败，请手动选择原版兼容混音', { exact: true })).toBeVisible()
  assert.equal(state.runs, 1)
  page.once('dialog', (d) => d.accept())
  await page.getByTestId('replica-preview-button').click()
  const review = page.getByTestId('replica-review-report')
  await expect(review).toContainText('实录原速')
  await expect(review).toContainText('延迟 250 毫秒')
  await expect(review).toContainText('合并后 1 段')
  await review.screenshot({ path: resolve(dir, 'ic-015-review.png') })
  state.revoked = true
  await page.getByRole('button', { name: '刷新目录' }).click()
  await expect(page.getByTestId('replica-dub')).toContainText('暂无可用授权')
  await expect(page.getByTestId('replica-export-button')).toBeDisabled()
  await page.getByLabel('声音方式').selectOption('silent')
  await expect(page.getByText(risk)).toHaveCount(0)
  await expect(page.getByTestId('replica-dub')).toContainText('不调用')
  await page.getByLabel('声音方式').selectOption('voice')
  await expect(page.getByLabel('混音方式')).toHaveCount(0)
  assert.equal(state.runs, 1)
  await expect(page.getByLabel('第 1 镜录音版本')).toHaveValue('take')
  assert.equal(state.popostPreviews, 1)
}

test('IC-014、015 操作现有编辑器，保存、重开、确认计费和异常', { timeout: 45000 }, async (t) => {
  const { js, css } = await bundle()
  const browser = await chromium.launch({
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1240, height: 1024 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(4500)
  const errors: string[] = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  const dir = resolve(root, '.cache/mp-vad')
  await mkdir(dir, { recursive: true })
  const state = mockState()
  await intercept(page, state, { js, css })
  await verifyPopost(page, state, dir)
  await verifyRemake(page, state, dir)
  assert.deepEqual(errors, [])
  assert.deepEqual(state.external, [])
})
