import { expect, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deferred } from '../../api/test/support/worker-platform-proxy.mts'
import { test } from './support/project-page-site.mts'
import { fullCapabilities } from './support/video-generation-fixtures.mts'
import { syntheticCanvasDocument } from '../app/ic-010/assistant-lab/assistant-types.ts'

const evidenceRoot = fileURLToPath(new URL('../../../.cache/ic-assistant-foundation-1229/', import.meta.url))

const canvas = {
  id: 'scene',
  name: '合成画布',
  version: 1,
  status: 'active' as const,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  deletedAt: null,
  document: syntheticCanvasDocument(),
}

const chatProfile = fullCapabilities({
  profileKey: 'lab-chat',
  purpose: 'text.generate',
  modelId: 'chat-01',
  capabilities: ['text.generate'],
  parameters: {},
})

type LabGrant = {
  id: string
  canvasId: string
  allowedTools: string[]
  allowedNodeIds: string[]
  status: 'active' | 'revoked'
  revision: number
  createdAt: string
  updatedAt: string
  revokedAt: string | null
}

const activeGrant: LabGrant = {
  id: 'lab-read',
  canvasId: 'scene',
  allowedTools: ['get_canvas_summary'],
  allowedNodeIds: [],
  status: 'active',
  revision: 1,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  revokedAt: null,
}

async function capture(page: Page, name: string) {
  const phase = process.env.IC010_EVIDENCE_PHASE
  if (!phase) return
  const directory = resolve(evidenceRoot, phase)
  await mkdir(directory, { recursive: true })
  await page.screenshot({ path: resolve(directory, name + '.png'), animations: 'disabled' })
}

async function configureLab(
  page: Page,
  origin: string,
  options: {
    role?: string
    profiles?: ReturnType<typeof fullCapabilities>[]
    grants?: LabGrant[]
  } = {},
) {
  const state = {
    profiles: options.profiles ?? [chatProfile],
    grants: options.grants ?? [],
  }
  await page
    .context()
    .addCookies([{ url: origin, name: 'better-auth.session_token', value: options.role ?? 'ic-user-a' }])
  const root = origin + '/api/ic/canvas/space/canvases'
  await page.route(root, (route) => route.fulfill({ json: { status: 'ok', canvases: [canvas] } }))
  await page.route(root + '/scene', (route) => route.fulfill({ json: { status: 'ok', canvas } }))
  await page.route('**/assistant/grants', (route) =>
    route.fulfill({ json: { status: 'ok', grants: state.grants } }),
  )
  await page.route('**/assistant/audit', (route) => route.fulfill({ json: { status: 'ok', audit: [] } }))
  await page.route('**/assistant/changes', (route) => route.fulfill({ json: { status: 'ok', changes: [] } }))
  await page.route('**/models/system-prompts', (route) =>
    route.fulfill({ json: { status: 'ok', skillOptions: [] } }),
  )
  await page.route('**/models/capabilities?*', (route) =>
    route.fulfill({ json: { status: 'ok', profiles: state.profiles } }),
  )
  return state
}

async function openLab(page: Page, origin: string) {
  await page.goto(origin + '/ic-010/assistant-lab?workspaceId=space', { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('canvas-name')).toHaveText(canvas.name)
}

async function holdCapabilities(page: Page) {
  let release!: () => void
  let started!: () => void
  const held = new Promise<void>((resolveHeld) => {
    release = resolveHeld
  })
  const waiting = new Promise<void>((resolveWaiting) => {
    started = resolveWaiting
  })
  await page.route('**/models/capabilities?*', async (route) => {
    started()
    await held
    await route.fallback()
  })
  return { release, started: waiting }
}

function successRun(profile = chatProfile) {
  return {
    status: 'ok',
    reply: '合成回复 · 保留当前布局',
    invocation: {
      invocationId: 'run-1',
      status: 'ok',
      provider: 'local',
      modelId: profile.modelId,
      profileKey: profile.profileKey,
      usage: { totalTokens: 19 },
    },
    toolResults: [],
    change: null,
    canvasVersion: canvas.version,
    contextStart: 1,
    checkpointThrough: 0,
  }
}

async function holdRun(page: Page) {
  let releaseRun!: () => void
  let startedRun!: () => void
  const heldRun = new Promise<void>((resolveRun) => {
    releaseRun = resolveRun
  })
  const runStarted = new Promise<void>((resolveStarted) => {
    startedRun = resolveStarted
  })
  let runCalls = 0
  await page.route('**/assistant/run', async (route) => {
    runCalls += 1
    startedRun()
    await heldRun
    await route.fulfill({ json: successRun() }).catch(() => undefined)
  })
  return { started: runStarted, release: () => releaseRun(), calls: () => runCalls }
}

async function installRevoke(page: Page, state: { grants: LabGrant[] }) {
  let revokeCalls = 0
  await page.route('**/assistant/grants/lab-read/revoke', (route) => {
    revokeCalls += 1
    state.grants = [
      {
        ...activeGrant,
        status: 'revoked' as const,
        revision: 2,
        revokedAt: '2026-01-02T00:00:00Z',
      },
    ]
    return route.fulfill({ json: { status: 'ok', grant: state.grants[0] } })
  })
  return () => revokeCalls
}

test('IC-010 首次能力返回前明确新建对话，迟到的能力与历史加载不得恢复旧记录', async ({ page, site }) => {
  const historyPages: string[] = []
  await configureLab(page, site.url, { profiles: [chatProfile] })
  await page.route('**/assistant/history', (route) => {
    const body = route.request().postDataJSON() as { turnKey?: string }
    if (!body.turnKey) {
      return route.fulfill({
        json: { status: 'ok', sessions: [{ key: 'old-record', title: '上轮旧记录' }] },
      })
    }
    historyPages.push(body.turnKey)
    return route.fulfill({
      json: {
        status: 'ok',
        turnKey: body.turnKey,
        turns: [{ number: 1, question: '旧问题', answer: '旧回答' }],
        contextStart: 1,
        checkpointThrough: 0,
        earlier: '',
      },
    })
  })
  const held = await holdCapabilities(page)
  await openLab(page, site.url)
  await held.started

  const fresh = page.getByTestId('history-new')
  await expect(fresh).toBeEnabled()
  await fresh.click()
  await expect(fresh).toBeEnabled()
  held.release()

  await expect(page.getByTestId('model-profile-select')).toHaveValue('lab-chat')
  await expect(page.getByTestId('history-select')).toHaveValue('')
  await expect(page.getByTestId('history-transcript')).not.toContainText('旧问题')
  expect(historyPages).toEqual([])
  await capture(page, 'explicit-new-history')
})

test('IC-010 首次自动恢复上次授权时保留能力加载后的草稿', async ({ page, site }) => {
  const state = await configureLab(page, site.url, { grants: [activeGrant] })
  await page.route('**/assistant/history', (route) => route.fulfill({ json: { status: 'ok', sessions: [] } }))
  let releaseGrants!: () => void
  let startedGrants!: () => void
  const heldGrants = new Promise<void>((resolveHeld) => {
    releaseGrants = resolveHeld
  })
  const grantsStarted = new Promise<void>((resolveStarted) => {
    startedGrants = resolveStarted
  })
  await page.route('**/assistant/grants', async (route) => {
    startedGrants()
    await heldGrants
    await route.fallback()
  })
  await page.addInitScript(() => {
    sessionStorage.setItem('ica-choice:space:scene', 'lab-read')
    sessionStorage.setItem('ica-choice:space:scene:lab-read', 'lab-chat')
  })
  await openLab(page, site.url)
  await expect(page.getByTestId('model-profile-select')).toHaveValue('lab-chat')
  await grantsStarted
  const input = page.getByTestId('assistant-message')
  await input.fill('恢复授权前已输入')
  releaseGrants()
  await expect(page.getByTestId('grant-select')).toHaveValue('lab-read')
  await expect(input).toHaveValue('恢复授权前已输入')
  expect(state.grants).toEqual([activeGrant])
  await capture(page, 'grant-restored-draft')
})

for (const entry of ['验收页', '画布'] as const) {
  test('IC-010 主动切换记录清除当前草稿并忽略迟到历史回执 · ' + entry, async ({ page, site }) => {
    await configureLab(page, site.url)
    const lateReply = deferred()
    const heldSlow = deferred()
    const slowStarted = deferred()
    await page.route('**/assistant/history', async (route) => {
      const body = route.request().postDataJSON() as { turnKey?: string }
      if (!body.turnKey) {
        return route.fulfill({
          json: {
            status: 'ok',
            sessions: [
              { key: 'record-a', title: '当前记录' },
              { key: 'record-b', title: '较慢记录' },
            ],
          },
        })
      }
      if (body.turnKey === 'record-b') {
        slowStarted.resolve()
        await heldSlow.promise
      }
      await route
        .fulfill({
          json: {
            status: 'ok',
            turnKey: body.turnKey,
            turns: [
              {
                number: 1,
                question: body.turnKey === 'record-b' ? '慢记录问题' : '当前问题',
                answer: body.turnKey === 'record-b' ? '慢记录回答' : '当前回答',
              },
            ],
            contextStart: 1,
            checkpointThrough: 0,
            earlier: '',
          },
        })
        .catch(() => undefined)
      if (body.turnKey === 'record-b') lateReply.resolve()
    })
    if (entry === '验收页') await openLab(page, site.url)
    else {
      await page.goto(site.url + '/ic-001/canvas?workspaceId=space')
      await page.getByRole('button', { name: '画布助手', exact: true }).click()
      await page.getByTestId('assistant-options-toggle').click()
    }
    await expect(page.getByTestId('history-transcript')).toContainText('当前回答')
    const input = page.getByTestId('assistant-message')
    await input.fill('切换前草稿')

    await page.getByTestId('history-select').selectOption('record-b')
    await slowStarted.promise
    await expect(page.getByTestId('assistant-run')).toBeDisabled()
    await expect(page.getByTestId('history-select')).toBeEnabled()
    await expect(page.getByTestId('history-new')).toBeEnabled()
    if (entry === '画布') await page.getByTestId('history-new').click()
    else await page.getByTestId('history-select').selectOption('')
    await expect(input).toHaveValue('')
    await input.fill('新对话草稿')
    heldSlow.resolve()
    await lateReply.promise
    await expect(input).toHaveValue('新对话草稿')

    await expect(page.getByTestId('history-select')).toHaveValue('')
    await expect(page.getByTestId('history-transcript')).not.toContainText('慢记录问题')
    await capture(page, 'history-' + entry)
  })
}
test('IC-010 重复点击只提交一次，撤权中止迟到回执且不追加业务副作用', async ({ page, site }) => {
  const state = await configureLab(page, site.url, { grants: [activeGrant] })
  await page.route('**/assistant/history', (route) => route.fulfill({ json: { status: 'ok', sessions: [] } }))
  const revokeCalls = await installRevoke(page, state)
  const hold = await holdRun(page)
  let failedRuns = 0
  page.on('requestfailed', (request) => {
    if (request.url().endsWith('/assistant/run')) failedRuns += 1
  })

  await openLab(page, site.url)
  await expect(page.getByTestId('model-profile-select')).toHaveValue('lab-chat')
  await page.getByTestId('grant-select').selectOption('lab-read')
  await page.getByTestId('assistant-message').fill('生成迟到回复')
  const run = page.getByTestId('assistant-run')
  await run.evaluate((element) => {
    const button = element as HTMLButtonElement
    button.click()
    button.click()
  })
  await hold.started
  await expect(page.getByTestId('history-new')).toBeDisabled()
  await expect(page.getByTestId('history-select')).toBeDisabled()
  expect(hold.calls()).toBe(1)

  await page.getByTestId('grant-revoke-lab-read').click()
  await expect(page.getByTestId('grant-row-lab-read')).toHaveAttribute('data-status', 'revoked')
  await expect(page.getByTestId('grant-select')).toHaveValue('')
  try {
    await expect.poll(() => failedRuns, { timeout: 2500 }).toBe(1)
  } finally {
    hold.release()
  }
  await page.waitForTimeout(300)
  await expect(page.getByTestId('run-result')).toHaveCount(0)
  await expect(page.getByTestId('run-error')).toHaveCount(0)
  expect(hold.calls()).toBe(1)
  expect(revokeCalls()).toBe(1)
})

test('IC-010 运行失败保持草稿，重试复用幂等键，390/820/1440 明暗主题和键盘无额外请求', async ({
  page,
  site,
}) => {
  await configureLab(page, site.url, { grants: [activeGrant] })
  await page.route('**/assistant/history', (route) => route.fulfill({ json: { status: 'ok', sessions: [] } }))
  let releaseSuccess!: () => void
  let startedSuccess!: () => void
  const heldSuccess = new Promise<void>((resolveSuccess) => {
    releaseSuccess = resolveSuccess
  })
  const successStarted = new Promise<void>((resolveStarted) => {
    startedSuccess = resolveStarted
  })
  const sent: Record<string, unknown>[] = []
  await page.route('**/assistant/run', async (route) => {
    sent.push(route.request().postDataJSON() as Record<string, unknown>)
    if (sent.length === 1) return route.abort('failed')
    startedSuccess()
    await heldSuccess
    await route.fulfill({ json: successRun() })
  })

  await openLab(page, site.url)
  await expect(page.getByTestId('model-profile-select')).toHaveValue('lab-chat')
  await page.getByTestId('grant-select').selectOption('lab-read')
  const input = page.getByTestId('assistant-message')
  await input.fill('失败后重试同轮')
  await page.getByTestId('assistant-run').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('run-error')).toBeVisible()
  await expect(input).toHaveValue('失败后重试同轮')

  const retry = page.getByTestId('assistant-run')
  await retry.evaluate((element) => {
    const button = element as HTMLButtonElement
    button.click()
    button.click()
  })
  await successStarted
  expect(sent).toHaveLength(2)
  expect(sent[1]?.idempotencyKey).toBe(sent[0]?.idempotencyKey)
  releaseSuccess()
  await expect(page.getByTestId('run-reply')).toHaveText('合成回复 · 保留当前布局')
  await expect(input).toHaveValue('')
  await page.waitForTimeout(150)
  expect(sent).toHaveLength(2)

  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(page.getByTestId('run-reply')).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      await capture(page, `lab-${width}-${colorScheme}`)
    }
  }
})

test('IC-010 只读成员可通过键盘查看但不能发起助手运行或撤权', async ({ page, site }) => {
  const state = await configureLab(page, site.url, { role: 'ic-viewer', grants: [activeGrant] })
  await page.route('**/assistant/history', (route) => route.fulfill({ json: { status: 'ok', sessions: [] } }))
  let runs = 0
  page.on('request', (request) => {
    if (request.url().endsWith('/assistant/run')) runs += 1
  })
  await openLab(page, site.url)
  await expect(page.getByTestId('workspace-role')).toHaveText('只读成员')
  await expect(page.getByTestId('grant-revoke-lab-read')).toBeDisabled()
  const input = page.getByTestId('assistant-message')
  await input.focus()
  await page.keyboard.type('只读草稿')
  await expect(input).toHaveValue('只读草稿')
  await expect(page.getByTestId('assistant-run')).toBeDisabled()
  await page.getByTestId('assistant-run').focus()
  await page.keyboard.press('Enter')
  expect(runs).toBe(0)
  expect(state.grants[0]?.status).toBe('active')
  await capture(page, 'readonly')
})
