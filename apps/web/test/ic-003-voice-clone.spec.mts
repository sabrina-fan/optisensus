import { writeFile } from 'node:fs/promises'
import { expect, type Page } from '@playwright/test'
import { test } from './support/project-page-site.mts'
import { fullCapabilities } from './support/video-generation-fixtures.mts'
import { syntheticCanvasDocument } from '../app/ic-010/assistant-lab/assistant-types.ts'
import { resolve } from 'node:path'
import { root } from './support/identity-fixtures.mts'
test.use({ actionTimeout: 7000 })
const dir = resolve(root, '.cache/webclone9')
const base = '/api/workbench/workspaces/space/workbenches/ic'
const project = base + '/projects/film'
const source = { assetId: 'ast_voice', versionId: 'ver_sample', enrollmentProfileKey: 'enroll' }
const phrase = '春天的第一场雨。'
function asset(id: string, projectId = 'film') {
  return {
    id,
    projectId,
    name: '样本 ' + id,
    category: 'audio',
    status: 'active',
    canWrite: true,
    purpose: 'source',
    currentVersion: {
      versionId: 'ver_sample',
      versionNumber: 2,
      fileName: 'sample.wav',
      byteSize: 400000,
      contentType: 'audio/wav',
    },
  }
}
function profile(profileKey: string, capabilities: string[], purpose = 'speech.synthesize') {
  return fullCapabilities({
    profileKey,
    purpose,
    provider: 'bailian',
    displayName: profileKey,
    capabilities,
    modelId: 'cosyvoice-v3.5-plus',
    parameters:
      purpose === 'speech.enroll'
        ? {}
        : { voice: { type: 'string', required: true }, rate: { type: 'number', required: false } },
  })
}
const profiles = [
  profile('preset', ['audio.synthesize']),
  profile('clone', ['audio.synthesize', 'speech.clone']),
  profile('enroll', ['speech.enroll'], 'speech.enroll'),
]
function canvas() {
  const doc = syntheticCanvasDocument()
  const node = {
    ...doc.nodes[0]!,
    type: 'audio',
    title: '讲述者',
    ports: [],
    metadata: {
      audioVoice: '旧预置音色',
      audioRate: 0.6,
      voice: 'old-preset',
      assetId: 'legacy',
      versionId: 'ver_old',
      assetReference: { assetId: 'ast_voice', versionId: 'ver_sample' },
    },
  }
  const local = { ...node, id: 'local', metadata: { dataUrl: 'data:audio/wav;base64,AA==' } }
  return {
    id: 'scene',
    name: '配音画布',
    version: 1,
    status: 'active',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    deletedAt: null,
    document: { ...doc, nodes: [local, node], edges: [] },
  }
}
function receipt(revised: boolean) {
  return {
    synthesisId: revised ? 'syn_two' : 'syn_one',
    text: revised ? '夏日晴空。' : phrase,
    voice: 'clone:inv_001',
    rate: revised ? 1.4 : 1,
    profileKey: 'clone',
    purpose: 'speech.synthesize',
    status: 'succeeded',
    audio: {
      versionId: revised ? 'ver_revised' : 'ver_result',
      byteSize: 500,
      contentType: 'audio/wav',
    },
  }
}
async function setup(page: Page, url: string) {
  await page.context().addCookies([{ url, name: 'better-auth.session_token', value: 'ic-user-a' }])
  const path = url + '/api/ic/canvas/space/canvases'
  await page.route(path, (r) => r.fulfill({ json: { status: 'ok', canvases: [canvas()] } }))
  await page.route(path + '/scene', (r) => r.fulfill({ json: { status: 'ok', canvas: canvas() } }))
  const calls: { op: string; body: unknown }[] = []
  const sim = { calls, revoked: false, state: 'absent', revision: 0, assets: 0, revised: false }
  await page.route(url + project + '/assets', (r) => {
    sim.assets++
    return r.fulfill({
      json: {
        status: 'ok',
        assets: [
          asset('other'),
          { ...asset('readonly'), canWrite: false },
          { ...asset('mp3'), currentVersion: { ...asset('mp3').currentVersion, contentType: 'audio/mpeg' } },

          { ...asset('deleted'), status: 'deleted' },
          asset('ast_voice'),
        ],
      },
    })
  })
  await page.route('**/models/capabilities*', (r) =>
    r.fulfill({ json: { status: 'ok', profiles: sim.revoked ? profiles.slice(0, 2) : profiles } }),
  )
  await page.route(url + project + '/speech/voice-clones/*', (r) => {
    const req = r.request()
    expect(req.method()).toBe('POST')
    const op = req.url().split('/').at(-1)!
    calls.push({ op, body: req.postDataJSON() as unknown })
    if (op === 'create') sim.state = 'created'
    if (op === 'refresh') sim.state = ++sim.revision === 1 ? 'deploying' : 'ready'
    if (op === 'synthesize') return r.abort()
    if (op === 'recover')
      return r.fulfill({
        json: {
          status: 'ok',
          synthesis: receipt(sim.revised),
        },
      })
    return r.fulfill({
      status: sim.state === 'deploying' ? 202 : 200,
      json: { status: 'ok', voice: { state: sim.state, revision: sim.revision } },
    })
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
  await input.fill(phrase)
  await rate.fill('1')
  sim.revised = false
  await recover.click()
  await expect(panel(page)).toContainText('ver_result')
  const orders = sim.calls.filter((c) => c.op !== 'lookup')
  expect(orders.map((c) => c.op)).toEqual([
    'synthesize',
    'recover',
    'synthesize',
    'recover',
    'recover',
    'recover',
  ])
  expect(orders[2]?.body).toMatchObject({ assetId: 'other', text: '夏日晴空。', rate: 1.4 })
  expect(orders[4]?.body).toEqual(orders[2]?.body)
  await writeFile(resolve(dir, 'revisions.json'), JSON.stringify(sim.calls, null, 2))
  expect(orders[5]?.body).toEqual(orders[0]?.body)
})

test('IC-003 项目撤销写权限及样本换版均拒绝沿用许可', async ({ page, site }) => {
  const sim = await setup(page, site.url)
  await entry(page).click()
  await panel(page).getByRole('checkbox').check()
  const create = button(page, '创建音色')
  const retry = button(page, '重新核验')
  const old = asset('ast_voice')
  await page.route(site.url + project + '/assets', (r) =>
    r.fulfill({
      json: {
        status: 'ok',
        assets: [
          { ...old, currentVersion: { ...old.currentVersion, versionId: 'ver_new', versionNumber: 3 } },
        ],
      },
    }),
  )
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
  await page.route(site.url + project + '/assets', (r) =>
    r.fulfill({ json: { status: 'ok', assets: [asset('ast_voice'), asset('other'), shared] } }),
  )
  const pinned = { ...shared.currentVersion, versionNumber: 1, versionId: 'ver_granted' }
  let state = 'active'
  await page.route(site.url + project + '/assets/foreign', (r) =>
    r.fulfill({
      json: {
        status: 'ok',
        asset: {
          ...shared,
          versions: [pinned, shared.currentVersion],
          reference: { projectId: 'film', assetId: 'foreign', state, versionId: pinned.versionId },
        },
      },
    }),
  )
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
