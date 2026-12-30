import { createHash } from 'node:crypto'
import { syntheticSpeechWav } from '../../api/test/support/book-studio-fixture.mts'
import { writeFile } from 'node:fs/promises'
import { expect, type Page, type Route } from '@playwright/test'
import { test } from './support/project-page-site.mts'
import { fullCapabilities } from './support/video-generation-fixtures.mts'
import { syntheticCanvasDocument } from '../app/ic-010/assistant-lab/assistant-types.ts'
import { resolve } from 'node:path'
import { root } from './support/identity-fixtures.mts'
test.use({ actionTimeout: 7000 })
const dir = resolve(root, '.cache/listenclone10')
const base = '/api/workbench/workspaces/space/workbenches/ic'
const project = base + '/projects/film'
const source = { assetId: 'ast_voice', versionId: 'ver_sample', enrollmentProfileKey: 'enroll' }
const phrase = '春天的第一场雨。'
function ok(route: Route, fields: object, status = 200) {
  return route.fulfill({ status, json: { status: 'ok', ...fields } })
}
const wav = { fileName: 'sample.wav', byteSize: 400000, contentType: 'audio/wav' }
const currentVersion = { ...wav, versionId: source.versionId, versionNumber: 2 }
const audio = { category: 'audio', status: 'active', canWrite: true, purpose: 'source', currentVersion }
function asset(id: string, projectId = 'film') {
  return { ...audio, id, projectId, name: '样本 ' + id }
}
const vendor = { provider: 'bailian', modelId: 'cosyvoice-v3.5-plus' }
const params = {
  voice: { type: 'string', required: true },
  rate: { type: 'number', required: false },
} as const
function profile(profileKey: string, capabilities: string[], purpose = 'speech.synthesize') {
  const parameters = purpose === 'speech.enroll' ? {} : params
  const model = { ...vendor, profileKey, purpose, displayName: profileKey }
  return fullCapabilities({ ...model, capabilities, parameters })
}
const profiles = [
  profile('preset', ['audio.synthesize']),
  profile('clone', ['audio.synthesize', 'speech.clone']),
  profile('enroll', ['speech.enroll'], 'speech.enroll'),
]
function canvas() {
  const doc = syntheticCanvasDocument()
  const legacy = { audioVoice: '旧预置音色', audioRate: 0.6, voice: 'old-preset' }
  const oldRef = { assetId: 'legacy', versionId: 'ver_old' }
  const { assetId, versionId } = source
  const metadata = { ...legacy, ...oldRef, assetReference: { assetId, versionId } }
  const node = { ...doc.nodes[0]!, type: 'audio', title: '讲述者', ports: [], metadata }
  const local = { ...node, id: 'local', metadata: { dataUrl: 'data:audio/wav;base64,AA==' } }
  const document = { ...doc, nodes: [local, node], edges: [] }
  const createdAt = '2026-01-01T00:00:00Z'
  const dates = { createdAt, updatedAt: createdAt, deletedAt: null }
  return { ...dates, id: 'scene', name: '配音画布', version: 1, status: 'active', document }
}
const bytes = syntheticSpeechWav(6)
const sha256 = createHash('sha256').update(bytes).digest('hex')
function receipt(revised: boolean) {
  const synthesisId = revised ? 'syn_two' : 'syn_one'
  const text = revised ? '夏日晴空。' : phrase
  const rate = revised ? 1.4 : 1
  const versionId = revised ? 'ver_revised' : 'ver_result'
  const audio = { versionId, byteSize: bytes.length, sha256, contentType: 'audio/wav' }
  const model = { profileKey: 'clone', purpose: 'speech.synthesize', voice: 'clone:inv_001' }
  return { ...model, synthesisId, text, rate, status: 'succeeded', audio }
}
async function setup(page: Page, url: string) {
  await page.context().addCookies([{ url, name: 'better-auth.session_token', value: 'ic-user-a' }])
  const path = url + '/api/ic/canvas/space/canvases'
  await page.route(path, (r) => ok(r, { canvases: [canvas()] }))
  await page.route(path + '/scene', (r) => ok(r, { canvas: canvas() }))
  const calls: { op: string; body: unknown }[] = []
  const mp3 = { ...asset('mp3'), currentVersion: { ...currentVersion, contentType: 'audio/mpeg' } }
  const readonly = { ...asset('readonly'), canWrite: false }
  const deleted = { ...asset('deleted'), status: 'deleted' }
  const list = [asset('other'), readonly, mp3, deleted, asset('ast_voice')]
  const sim = { calls, revoked: false, state: 'absent', revision: 0, assets: 0, revised: false, list }
  await page.route(url + project + '/assets', (r) => {
    sim.assets++
    return ok(r, { assets: sim.list })
  })
  await page.route('**/models/capabilities*', (r) =>
    ok(r, { profiles: sim.revoked ? profiles.slice(0, 2) : profiles }),
  )
  await page.route(url + project + '/speech/voice-clones/*', (r) => {
    const req = r.request()
    expect(req.method()).toBe('POST')
    const op = req.url().split('/').at(-1)!
    calls.push({ op, body: req.postDataJSON() as unknown })
    if (op === 'create') sim.state = 'created'
    if (op === 'refresh') sim.state = ++sim.revision === 1 ? 'deploying' : 'ready'
    if (op === 'synthesize') return r.abort()
    if (op === 'recover') return ok(r, { synthesis: receipt(sim.revised) })
    const { state, revision } = sim
    return ok(r, { voice: { state, revision } }, state === 'deploying' ? 202 : 200)
  })
  await page.goto(url + '/ic-001/canvas?workspaceId=space&canvasId=scene')
  await expect(page.getByTestId('canvas-detail')).toBeVisible()
  return sim
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const panel = (page: Page) => page.locator('section[aria-label="授权音色复刻"]')
const entry = (page: Page) => button(page, '授权音色复刻')
test('IC-003 复刻仅从授权原版本发起，状态显式查询，丢回执按原键找回', async ({ page, site }) => {
  const sim = await setup(page, site.url)
  expect(sim.calls).toEqual([])
  expect(sim.assets).toBe(0)
  await page.getByTestId('canvas-detail').screenshot({ path: resolve(dir, 'canvas.png') })
  await button(page, '节点工具').press('Enter')
  await expect(entry(page)).toBeVisible()
  await entry(page).click()
  await expect(page.getByLabel('声音样本')).toHaveValue('ast_voice')
  await expect(page.getByLabel('声音样本').locator('option')).toHaveCount(2)
  const create = button(page, '创建音色')
  await expect(create).toBeDisabled()
  await page.getByRole('checkbox', { name: /已获/ }).check()
  await expect(create).toBeEnabled()
  expect(sim.calls).toEqual([{ op: 'lookup', body: source }])
  await panel(page).screenshot({ path: resolve(dir, 'consent.png') })
  await create.dblclick()
  const refresh = button(page, '查询部署状态')
  await expect(refresh).toBeEnabled()
  await refresh.dblclick()
  await expect(page.getByText('部署中', { exact: true })).toBeVisible()
  await entry(page).click()
  await entry(page).click()
  await expect(refresh).toBeEnabled()
  expect(sim.calls.slice(1)).toEqual([
    { op: 'create', body: { ...source, consent: true } },
    { op: 'refresh', body: { ...source, expectedRevision: 0 } },
    { op: 'lookup', body: source },
  ])
  await refresh.click()
  await expect(page.getByLabel('合成档案').locator('option')).toHaveCount(1)
  expect(sim.calls.at(-1)).toEqual({ op: 'refresh', body: { ...source, expectedRevision: 1 } })
  await page.getByLabel('朗读文本').fill(phrase)
  await button(page, '合成语音').dblclick()
  const recover = button(page, '找回合成原单')
  await expect(recover).toBeEnabled()
  await page.reload()
  await entry(page).click()
  await recover.dblclick()
  await expect(page.getByText(/ver_result/)).toBeVisible()
  await expect(panel(page)).toContainText('syn_one')
  await writeFile(resolve(dir, 'calls.json'), JSON.stringify(sim.calls, null, 2))
  await capture(page)
  await listen(page, sim, site.url)
  const orders = sim.calls.filter((c) => ['synthesize', 'recover'].includes(c.op))
  expect(orders.map((c) => c.op)).toEqual(['synthesize', 'recover'])
  expect(orders[0]?.body).toEqual({
    ...source,
    synthesisProfileKey: 'clone',
    text: phrase,
    rate: 1,
    idempotencyKey: expect.any(String),
  })
  expect(orders[1]?.body).toEqual(orders[0]?.body)
})

test('IC-003 换源清空许可，撤权阻断创建，未决只回读', async ({ page, site }) => {
  const sim = await setup(page, site.url)
  await entry(page).press('Enter')
  const consent = panel(page).getByRole('checkbox')
  await consent.check()
  await page.getByLabel('声音样本').selectOption('other')
  await expect(consent).not.toBeChecked()
  await expect(button(page, '创建音色')).toBeDisabled()
  await consent.check()
  sim.revoked = true
  await button(page, '创建音色').click()
  await expect(button(page, '重新核验')).toBeVisible()
  expect(sim.calls.map((c) => c.op)).toEqual(['lookup', 'lookup'])
  await button(page, '重新核验').click()
  await expect(panel(page)).toContainText('没有已授权')
  sim.revoked = false
  sim.state = 'pending'
  await entry(page).click()
  await entry(page).click()
  await button(page, '回读原单').click()
  await expect(button(page, '回读原单')).toBeEnabled()
  await expect(button(page, '查询部署状态')).toHaveCount(0)
  await expect(button(page, '合成语音')).toHaveCount(0)
  expect(sim.calls.map((c) => c.op)).toEqual(['lookup', 'lookup', 'lookup', 'lookup'])
})

test('IC-003 切换账号后不提交旧许可，不读取前账号的合成原单', async ({ page, site }) => {
  const sim = await setup(page, site.url)
  sim.state = 'ready'
  await entry(page).click()
  await page.getByLabel('朗读文本').fill(phrase)
  await button(page, '合成语音').click()
  await expect(button(page, '找回合成原单')).toBeEnabled()
  await page.context().addCookies([{ url: site.url, name: 'better-auth.session_token', value: 'ic-user-b' }])
  await page.reload()
  await entry(page).click()
  await expect(page.getByLabel('朗读文本')).toHaveValue('')
  await expect(button(page, '找回合成原单')).toHaveCount(0)
  sim.state = 'absent'
  await entry(page).click()
  await entry(page).click()
  await panel(page).getByRole('checkbox').check()
  await page.context().addCookies([{ url: site.url, name: 'better-auth.session_token', value: 'ic-user-a' }])
  await button(page, '创建音色').click()
  await expect(button(page, '创建音色')).toHaveCount(0)
  expect(sim.calls.map((c) => c.op)).toEqual(['lookup', 'synthesize', 'lookup', 'lookup'])
})

test('IC-003 非默认样本重开，改文案语速后旧回执不得冒充新结果，恢复旧参数仅查原键', async ({
  page,
  site,
}) => {
  const sim = await setup(page, site.url)
  sim.state = 'ready'
  await entry(page).click()
  const sample = page.getByLabel('声音样本')
  await sample.selectOption('other')
  const input = page.getByLabel('朗读文本')
  const rate = page.getByRole('spinbutton', { name: /语速/ })
  const submit = button(page, '合成语音')
  const recover = button(page, '找回合成原单')
  await input.fill(phrase)
  await submit.click()
  await recover.click()
  await expect(panel(page)).toContainText('ver_result')
  await input.fill(' ')
  await expect(submit).toBeDisabled()
  await input.fill('夏日晴空。')
  await rate.fill('1.4')
  await submit.click()
  await recover.click()
  await expect(panel(page)).toContainText('无法确认')
  await expect(panel(page)).not.toContainText('ver_result')
  await page.reload()
  await entry(page).click()
  await expect(sample).toHaveValue('other')
  await expect(panel(page).getByRole('checkbox')).toHaveCount(0)
  await expect(input).toHaveValue('夏日晴空。')
  await expect(rate).toHaveValue('1.4')

  sim.revised = true
  await recover.click()
  await expect(panel(page)).toContainText('ver_revised')
  await expect(panel(page)).not.toContainText('ver_result')
  await listen(page, sim, site.url)
  await input.fill(phrase)
  await expect(panel(page).locator('audio')).toHaveCount(0)
  await rate.fill('1')
  sim.revised = false
  await recover.click()
  await expect(panel(page)).toContainText('ver_result')
  const orders = sim.calls.filter((c) => c.op !== 'lookup')
  const pair = ['synthesize', 'recover']
  expect(orders.map((c) => c.op)).toEqual([...pair, ...pair, 'recover', 'recover'])
  expect(orders[2]?.body).toMatchObject({ assetId: 'other', text: '夏日晴空。', rate: 1.4 })
  expect(orders[4]?.body).toEqual(orders[2]?.body)
  await writeFile(resolve(dir, 'revisions.json'), JSON.stringify(sim.calls, null, 2))
  expect(orders[5]?.body).toEqual(orders[0]?.body)
  await listen(page, sim, site.url, true)
  const player = panel(page).locator('audio')
  const previous = await player.elementHandle()
  await page.context().addCookies([{ url: site.url, name: 'better-auth.session_token', value: 'ic-user-b' }])
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(player).toHaveCount(0)
  expect(
    await previous?.evaluate((a) => a instanceof HTMLAudioElement && a.paused && !a.hasAttribute('src')),
  ).toBe(true)
})

test('IC-003 项目撤销写权限及样本换版均拒绝沿用许可', async ({ page, site }) => {
  const sim = await setup(page, site.url)
  await entry(page).click()
  await panel(page).getByRole('checkbox').check()
  const create = button(page, '创建音色')
  const retry = button(page, '重新核验')
  const replacement = { ...currentVersion, versionId: 'ver_new', versionNumber: 3 }
  sim.list = [{ ...asset('ast_voice'), currentVersion: replacement }]
  await create.click()
  await expect(retry).toBeVisible()
  await retry.click()
  await expect(panel(page).getByRole('checkbox')).not.toBeChecked()
  await panel(page).getByRole('checkbox').check()
  expect(sim.calls.at(-1)).toEqual({ op: 'lookup', body: { ...source, versionId: 'ver_new' } })
  site.revoke()
  await create.click()
  await expect(create).toHaveCount(0)
  expect(sim.calls.map((c) => c.op)).toEqual(['lookup', 'lookup'])
})

test('IC-003 严格区分专用档案、混合能力和预置音色', async ({ page, site }) => {
  const sim = await setup(page, site.url)
  sim.state = 'ready'
  const both = ['audio.synthesize', 'speech.clone']
  const wrong = [
    profile('mixed', ['speech.enroll', 'text.generate'], 'speech.enroll'),
    profile('wrong-purpose', ['speech.enroll']),
    { ...profile('other-model', both), modelId: 'preset' },
    {
      ...profile('expired', both),
      authorization: { state: 'active', authorized: true, expiresAt: '2020-01-01T00:00:00Z' },
    },
    { ...profile('no-rate', both), parameters: {} },
    profile('mixed-tts', [...both, 'speech.analyze']),
    { ...profile('wrong-provider', both), provider: 'http' },
  ]
  await page.route('**/models/capabilities*', (r) =>
    r.fulfill({ json: { status: 'ok', profiles: [...wrong, ...profiles] } }),
  )
  await entry(page).click()
  await expect(page.getByLabel('复刻档案').locator('option')).toHaveCount(1)
  await expect(page.getByLabel('合成档案').locator('option')).toHaveCount(1)
  await expect(page.getByLabel('合成档案')).toHaveValue('clone')
  expect(sim.calls).toEqual([{ op: 'lookup', body: source }])
})

test('IC-003 项目引用只取已授权的固定原版本，撤销后不可创建', async ({ page, site }) => {
  const sim = await setup(page, site.url)
  const shared = asset('foreign', 'elsewhere')
  sim.list = [asset('ast_voice'), asset('other'), shared]
  const pinned = { ...currentVersion, versionNumber: 1, versionId: 'ver_granted' }
  const versions = [pinned, shared.currentVersion]
  let state = 'active'
  await page.route(site.url + project + '/assets/foreign', (r) => {
    const reference = { projectId: 'film', assetId: 'foreign', state, versionId: pinned.versionId }
    return ok(r, { asset: { ...shared, versions, reference } })
  })
  await entry(page).click()
  const samples = page.getByLabel('声音样本')
  await expect(samples.locator('option')).toHaveCount(3)
  await samples.selectOption('foreign')
  await panel(page).getByRole('checkbox').check()
  expect(sim.calls.at(-1)).toEqual({
    op: 'lookup',
    body: { ...source, assetId: 'foreign', versionId: 'ver_granted' },
  })
  state = 'revoked'
  await button(page, '创建音色').click()
  await expect(button(page, '重新核验')).toBeVisible()
  expect(sim.calls.map((c) => c.op)).toEqual(['lookup', 'lookup'])
})

async function capture(page: Page) {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 960 })
    await button(page, '节点工具').press('Enter')
    await panel(page).evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await expect(panel(page)).toBeInViewport()
    expect(await panel(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    await panel(page).screenshot({ path: resolve(dir, 'result-' + width + '.png') })
  }
}

async function listen(page: Page, sim: Awaited<ReturnType<typeof setup>>, origin: string, switching = false) {
  const { calls, revised } = sim
  const body = calls.at(-1)?.body
  const url = origin + '/synthetic.wav'
  const play = button(page, '试听成品')
  const player = panel(page).locator('audio')
  const synthesis = receipt(revised)
  const versionId = synthesis.audio.versionId
  let reads = 0
  let fault = ''
  const contentType = 'audio/wav'
  const posts: unknown[] = []
  await page.route(url, (r) => {
    reads++
    if (fault === 'redirect') return r.fulfill({ status: 302, headers: { location: origin + '/forbidden' } })
    const body =
      fault === 'digest' ? Buffer.alloc(bytes.length) : fault === 'size' ? bytes.subarray(1) : bytes
    return r.fulfill({ contentType: fault === 'type' ? 'audio/mpeg' : contentType, body })
  })
  await page.route(origin + project + '/speech/voice-clones/preview', (r) => {
    posts.push(r.request().postDataJSON() as unknown)
    const expiresAt = new Date(Date.now() + 60000).toISOString()
    const grant = { method: 'GET', purpose: 'preview', versionId, url, expiresAt }
    if (fault === 'expired') grant.expiresAt = new Date(0).toISOString()
    if (fault === 'version') grant.versionId = 'ver_wrong'
    if (fault === 'purpose') grant.purpose = 'transfer'
    const voice = fault === 'voice' ? 'clone:other' : synthesis.voice
    return ok(r, { synthesis: { ...synthesis, voice }, grant })
  })
  await expect(play).toBeVisible()
  expect(calls.some((c) => c.op === 'preview')).toBe(false)
  await play.dblclick()
  await expect.poll(() => player.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeGreaterThan(0.2)
  expect(posts).toEqual([body])
  expect(reads).toBe(1)
  if (switching) return
  const progress = await player.evaluate((el: HTMLAudioElement) => el.currentTime)
  await writeFile(resolve(dir, versionId + '.json'), JSON.stringify({ progress, posts }))
  await panel(page).screenshot({ path: resolve(dir, versionId + '.png') })
  if (revised) return
  await button(page, '停止试听').click()
  for (fault of ['version', 'expired', 'voice', 'purpose', 'digest', 'type', 'size', 'redirect']) {
    await play.click()
    await expect(panel(page).getByRole('alert')).toContainText('无法试听')
    await expect(player).not.toHaveAttribute('src', /.+/)
  }
  expect(reads).toBe(5)
  sim.revoked = true
  await play.click()
  await expect(button(page, '重新核验')).toBeVisible()
  expect(posts).toHaveLength(9)
}
