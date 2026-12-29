import { test, expect, type Route, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { withAssistant, submitQuestion } from './support/qa-ica-browser.mts'
import { openBoard } from './support/hypit-board.mts'
import { asRecord } from '../lib/identity-client.ts'
import { execFileSync } from 'node:child_process'
import { syntheticVideo } from '../../api/test/support/jm-008-reference-http-media.mts'
import { resolve } from 'node:path'

const tools = ['hypit_media_cut', 'hypit_media_tiles']
const name = 'hypit_media_inspect'
const cut = { action: 'cut', nodeId: 'video', startSec: 0.75, endSec: 1.25 }
const tiles = { action: 'tiles', nodeId: 'video', frames: 2, columns: 1, rows: 1, everySec: 0.5 }
async function simulate(page: Page, canvasId: string) {
  const jpg = execFileSync(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=240x140',
      '-frames:v',
      '1',
      '-f',
      'image2pipe',
      '-c:v',
      'mjpeg',
      'pipe:1',
    ],
    { timeout: 5000 },
  )
  const video = syntheticVideo({ width: 320, height: 180, seconds: 0.5, color: 'blue', audioHz: 440 })
  const state = {
    created: false,
    revoked: false,
    action: 'cut',
    turnKey: '',
    result: {} as Record<string, unknown>,
    confirms: [] as unknown[],
    pages: [] as number[],
    corrupt: false,
    denied: false,
  }
  const grant = {
    id: 'grant-test',
    canvasId,
    revision: 1,
    allowedTools: tools,
    allowedNodeIds: ['video'],
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    revokedAt: null,
  }
  const fixture = { state, grant, jpg, video }
  await page.route('**/assistant/**', (route) => handle(route, fixture))
  return state
}
type Fixture = {
  state: Awaited<ReturnType<typeof simulate>>
  grant: { id: string }
  jpg: Buffer
  video: Buffer
}
function handle(route: Route, fixture: Fixture) {
  const req = route.request()
  const path = req.url().split('/assistant/')[1]
  const body = asRecord(req.postDataJSON()) ?? {}
  const ok = (fields: object, status = 200) => route.fulfill({ status, json: { status: 'ok', ...fields } })
  const data = { route, fixture, req, path, body, ok }
  if (path === 'grants' || path?.endsWith('/revoke')) return grants(data)
  if (path === 'media/confirm') return confirm(data)
  if (path === 'media/result' || path === 'media/file') return files(data)
  return dialog(data)
}
type Input = {
  route: Route
  fixture: Fixture
  req: ReturnType<Route['request']>
  path: string | undefined
  body: Record<string, unknown>
  ok: (fields: object) => Promise<void>
}
function grants({ fixture: { grant, state }, req, path, body, ok, route }: Input) {
  if (path === 'grants' && req.method() === 'POST') {
    expect(body).toEqual({ allowedTools: tools, allowedNodeIds: ['video'] })
    state.created = true
    return ok({ grant: { ...grant, status: 'active' } })
  }
  if (path === 'grants')
    return ok({ grants: state.created ? [{ ...grant, status: state.revoked ? 'revoked' : 'active' }] : [] })
  if (path?.endsWith('/revoke')) {
    state.revoked = true
    return ok({ grant: { ...grant, status: 'revoked' } })
  }
  return route.fallback()
}
function dialog({ fixture: { state }, path, body, ok, route }: Input) {
  const isCut = state.action === 'cut'
  const maxJobs = isCut ? 1 : 4
  if (path === 'run') {
    state.turnKey = String(body.idempotencyKey)
    state.result = {
      status: 'awaiting_confirmation',
      arguments: isCut ? cut : tiles,
      maxJobs,
      maxPages: isCut ? 1 : 2,
    }
    return ok({
      reply: '',
      canvasVersion: 1,
      toolResults: [],
      change: null,
      invocation: {
        invocationId: 'i',
        status: 'succeeded',
        profileKey: 'ica-chat',
        provider: 'mock',
        modelId: 'test',
      },
    })
  }
  if (path === 'media/history')
    return ok({
      turnKey: state.turnKey,
      turns: [
        {
          question: '河畔',
          reply: '',
          canvasVersion: 1,
          tool: { name, result: state.result, kind: 'read', callId: 'tool' },
        },
      ],
    })
  if (path === 'media/reject') {
    state.result = { status: 'rejected' }
    return ok({ result: state.result })
  }
  return route.fallback()
}
function confirm({ fixture: { state }, body, ok, route }: Input) {
  const isCut = state.action === 'cut'
  const maxJobs = isCut ? 1 : 4
  state.confirms.push(body)
  if (state.confirms.length === 1)
    return route.fulfill({
      status: 202,
      json: {
        status: 'pending',
        result: { status: 'pending', action: state.action, completedJobs: 1, maxJobs },
      },
    })
  state.result = {
    status: 'succeeded',
    action: state.action,
    jobId: 'media-id',
    nodeId: 'video',
    pageCount: isCut ? 1 : 2,
    maxJobs,
    completedJobs: maxJobs,
    data: isCut
      ? {
          startMs: 750,
          endMs: 1250,
          durationPts: 500,
          timeBaseNumerator: 1,
          timeBaseDenominator: 1000,
          width: 320,
          height: 180,
        }
      : { frameCount: 2, columns: 1, rows: 1, cell: 240, truncated: true, labelTime: true },
  }
  return ok({ result: state.result })
}
function files({ fixture: { state, grant, jpg, video }, body, path, ok, route }: Input) {
  const isCut = state.action === 'cut'
  const index = Number(body.page)
  expect(body).toEqual({ turnKey: 'media-id', grantId: grant.id, profileKey: 'ica-chat', page: index })
  if (state.denied) return route.fulfill({ status: 403, json: { code: 'DENIED', message: 'private' } })
  const bytes = isCut ? video : jpg
  const contentType = isCut ? 'video/mp4' : 'image/jpeg'
  if (path === 'media/file') {
    state.pages.push(index)
    return route.fulfill({ contentType, body: bytes })
  }
  return ok({
    file: {
      page: index,
      contentType,
      byteSize: bytes.length,
      width: 240,
      height: 140,
      sha256: state.corrupt ? '0'.repeat(64) : createHash('sha256').update(bytes).digest('hex'),
    },
    frames: isCut
      ? []
      : [
          {
            frameNumber: index - 1,
            pts: 100 + index,
            firstPts: 101,
            timeBaseNumerator: 1,
            timeBaseDenominator: 25,
          },
        ],
  })
}

test('IC-010 正式侧栏 · 剪段与宫格显式授权、拒绝、原单恢复、分页和撤权（模拟媒体协议）', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const { field, grant, canvas, project, reopen } = await openBoard(page, h, origin)
    const mock = await simulate(page, canvas.id)
    for (const tool of tools) {
      const box = field('grant-tool-' + tool)
      await expect(box).not.toBeChecked()
      await box.check({ timeout: 4000 })
      await expect(field('grant-node-video')).not.toBeChecked()
      await expect(field('grant-create')).toBeDisabled()
      await field('grant-node-video').check()
    }
    const id = await grant()
    await submitQuestion(page, '剪一段')
    await expect(field('media-approval')).toContainText('750')
    await field('media-reject').click()
    await expect(field('media-result')).toContainText('已拒绝')
    expect(mock.confirms).toHaveLength(0)
    mock.action = 'tiles'
    await submitQuestion(page, '查看宫格')
    await field('media-project').selectOption(project)
    await expect(field('media-approval')).toContainText('4 笔')
    await field('media-confirm').focus()
    await expect(field('media-confirm')).toBeFocused()
    await field('media-approval').screenshot({ path: resolve('../../.cache/hypit-web/approval.png') })
    await page.keyboard.press('Enter')
    await expect(field('media-recover')).toBeEnabled()
    await reopen()
    await field('media-recover').click({ timeout: 8000 })
    expect(mock.confirms).toEqual(
      Array(2).fill({ turnKey: mock.turnKey, expectedVersion: 1, projectId: project, confirmedJobs: 4 }),
    )
    await expect(field('hypit-open')).toBeVisible()
    for (const theme of ['light', 'dark']) {
      await field('theme-toggle').first().click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await field('hypit-open').click({ timeout: 7000 })
    await expect(field('hypit-file').locator('img')).toBeVisible()
    await field('hypit-next').click()
    await expect(field('hypit-file')).toContainText('第 2')
    await expect(field('hypit-file').locator('img')).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    expect(await field('hypit-file').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await field('hypit-file').screenshot({ path: resolve('../../.cache/hypit-web/tiles.png') })
    expect(mock.pages).toEqual([1, 2])
    mock.denied = true
    await field('hypit-prev').click()
    await expect(field('hypit-file')).toContainText('授权')
    await expect(field('hypit-file').locator('img')).toHaveCount(0)
    await checkClip(page, mock, project)
    await page.getByTestId('assistant-tab-grant').click()
    await field('grant-revoke-' + id).click()
    await expect(field('hypit-file')).toHaveCount(0)
  })
})

async function checkClip(page: Page, state: Fixture['state'], project: string) {
  const field = (id: string) => page.getByTestId(id)
  state.action = 'cut'
  state.denied = false
  state.corrupt = true
  await submitQuestion(page, '取回剪段')
  await field('media-project').selectOption(project)
  await field('media-confirm').click()
  await field('hypit-open').click({ timeout: 8000 })
  await expect(field('hypit-file')).toContainText('校验不通过')
  await expect(field('hypit-file').locator('video')).toHaveCount(0)
  state.corrupt = false
  await page.getByRole('button', { name: '关闭预览' }).click()
  await field('hypit-open').click()
  await expect(field('hypit-file').locator('video')).toBeVisible()
  const download = page.waitForEvent('download', { timeout: 6000 })
  await field('hypit-file').getByRole('link').click()
  expect((await download).suggestedFilename()).toBe('clip.mp4')
  expect(state.confirms.at(-1)).toEqual({
    turnKey: state.turnKey,
    projectId: project,
    expectedVersion: 1,
    confirmedJobs: 1,
  })
}
