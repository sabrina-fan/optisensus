import { expect, test, type Page, type Locator } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { parseImportArchive } from '../../api/src/imports/index.ts'
import type { CanvasProject, CanvasDeriveInput } from '../lib/canvas-archive-client.ts'
import { withBoard, type Live } from './ic-003-derive-live-env.mts'
import { login } from './support/qa-ica-browser.mts'
import { revokeEntitlement } from './support/permissions-web-api.mts'
import { archive, digest, footage, decoded } from './ic-003-derive-live-media.mts'

test.use({ viewport: { width: 1600, height: 960 }, trace: 'off', video: 'off' })
async function upload(page: Page, buffer: Buffer) {
  await page
    .getByTestId('archive-file-input')
    .setInputFiles({ name: 'board.zip', mimeType: 'application/zip', buffer })
  await page.getByTestId('archive-import-button').click()
  await expect(page.getByTestId('archive-import-status')).toHaveAttribute('data-state', 'success')
  await expect(page.locator('[data-node="scene"]')).toBeVisible()
}
async function edit(page: Page, id: string, kind: '视频' | '音频') {
  const board = page.getByTestId('board')
  await board.locator('[data-node="' + id + '"]').focus()
  await board.getByRole('button', { name: '剪辑' + kind }).click()
  const dialog = page.getByRole('dialog', { name: kind + '截取' })
  await expect(dialog.getByRole('button', { name: '截取' + kind })).toBeEnabled()
  return dialog
}
const range = { startMs: 500, endMs: 1500 }
type Shot = (name: string) => Promise<Buffer>
type Media = ReturnType<typeof footage>
function version(env: Live, bytes: Buffer) {
  const hash = digest(bytes)
  const v = env.platform.holdEvents
    .map((e) => e.versionId)
    .find((id) => env.platform.version(id)?.sha256 === hash)
  if (!v) throw new Error('未找到已持有版本 ' + hash)
  return v
}

async function submit(page: Page, button: Locator, status = 200) {
  const [r] = await Promise.all([
    page.waitForResponse((res) => res.url().endsWith('/media/derive')),
    button.click(),
  ])
  expect(r.status(), r.status() === status ? '' : await r.text()).toBe(status)
  return r
}

async function selection(page: Page, id: string, kind: '视频' | '音频', shot: Shot) {
  const dialog = await edit(page, id, kind)
  const video = kind === '视频'
  if (!video) await expect(dialog.getByRole('img', { name: '音频波形' })).toBeVisible()
  for (let i = 0; i < 5; i++) {
    await dialog.getByRole('slider', { name: '选区起点' }).press('Shift+ArrowRight')
    await dialog.getByRole('slider', { name: '选区终点' }).press('Shift+ArrowLeft')
  }
  await expect(dialog.getByText('已选 1.00 秒')).toBeVisible()
  await dialog.getByRole('button', { name: video ? '试看选区' : '试听选区' }).click()
  const el = dialog.locator(video ? 'video' : 'audio')
  await expect.poll(() => el.evaluate((e: HTMLMediaElement) => e.currentTime)).toBeGreaterThan(0.58)
  await expect.poll(() => el.evaluate((e: HTMLMediaElement) => e.paused)).toBe(true)
  expect(await el.evaluate((e: HTMLMediaElement) => e.currentTime)).toBeCloseTo(1.5, 1)
  await shot(video ? 'video' : 'audio')
  return dialog.getByRole('button', { name: '截取' + kind })
}
async function trimVideo(page: Page, env: Live, media: Media, shot: Shot, posts: CanvasDeriveInput[]) {
  const sim = env.simulator
  const id = version(env, media.original)
  sim.setProbe(id, {
    durationPts: 2000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
    width: 384,
    height: 216,
    videoCodec: 'h264',
    hasAudio: true,
  })
  sim.setDeriveFixture(id, { output: { format: 'mp4', ...range }, bytes: media.video, hold: true })
  const restore = env.platform.enableDeriveGrants(id)
  const button = await selection(page, 'scene', '视频', shot)
  const pending = await submit(page, button, 202)
  expect(await pending.json()).toEqual({ status: 'pending' })
  expect(posts[0]).toEqual({
    operation: 'video-trim',
    sourceNodeId: 'scene',
    expectedVersion: 1,
    requestId: expect.stringMatching(/^[a-f0-9-]{36}$/u),
    ...range,
  })
  const resume = page.getByTestId('board').getByRole('button', { name: '恢复媒体操作' })
  await expect(resume).toBeEnabled()
  await page.reload()
  await expect(resume).toBeEnabled()
  await expect(page.getByTestId('board-node')).toHaveCount(1)
  expect(posts).toHaveLength(1)
  await shot('pending')
  const [execution] = sim.executions.values()
  await sim.completeUploaded(execution!.executionId)
  restore()
  const completed = await submit(page, resume)
  expect(posts[1]).toEqual(posts[0])
  expect(sim.submissionsFor(execution!.idempotencyKey)).toHaveLength(1)
  await expect(page.getByTestId('board-node')).toHaveCount(2)
  return ((await completed.json()) as { derived: { nodeId: string } }).derived.nodeId
}

async function audioSteps(page: Page, env: Live, media: Media, shot: Shot) {
  const sim = env.simulator
  const id = version(env, media.original)
  sim.setDeriveFixture(id, { output: { format: 'wav' }, bytes: media.track })
  const dialog = await edit(page, 'scene', '视频')
  const extracted = await submit(page, dialog.getByRole('button', { name: '分离完整音轨' }))
  const track = ((await extracted.json()) as { derived: { nodeId: string } }).derived.nodeId
  await expect(page.getByTestId('board-node')).toHaveCount(3)
  await expect
    .poll(() =>
      page
        .getByTestId('board')
        .locator('audio,video')
        .evaluateAll((elements) => elements.filter((e) => (e as HTMLMediaElement).readyState > 0).length),
    )
    .toBe(3)
  await shot('extracted')
  const audioId = version(env, media.track)
  sim.setProbe(audioId, {
    durationPts: 96000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 48000,
    hasAudio: true,
  })
  sim.setDeriveFixture(audioId, { output: { format: 'wav', ...range }, bytes: media.audio })
  const restore = env.platform.enableDeriveGrants(audioId)
  const trimmed = await submit(page, await selection(page, track, '音频', shot))
  restore()
  await expect(page.getByTestId('board-node')).toHaveCount(4)
  return { track, audio: ((await trimmed.json()) as { derived: { nodeId: string } }).derived.nodeId }
}

type Ids = { video: string; track: string; audio: string }
const node = (page: Page, id: string) => page.locator('[data-node="' + id + '"]')
async function save(page: Page, ids: Ids) {
  const positions = await page.getByTestId('board-node').evaluateAll((nodes) =>
    nodes.map((n) => {
      const { x, y, width, height } = n.getBoundingClientRect()
      return { title: n.getAttribute('aria-label'), x, y, width, height }
    }),
  )
  const header = node(page, ids.track).locator('header')
  const rect = (await header.boundingBox())!
  await page.mouse.move(rect.x + 95, rect.y + 15)
  await page.mouse.down()
  await page.mouse.move(rect.x + 95, rect.y + 235, { steps: 12 })
  await page.mouse.up()
  await page.mouse.move(60, 110)

  await page.getByTestId('board-background').selectOption('dots')
  await page.getByRole('button', { name: '保存画布', exact: true }).click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v5')
  await page.reload()
  await expect(page.getByTestId('board-background')).toHaveValue('dots')
  await expect(page.getByTestId('board-edge')).toHaveCount(3)
  await expect(page.getByTestId('board-node')).toHaveCount(4)
  return positions
}
async function roundtrip(page: Page, media: Media) {
  const detail = page.getByTestId('canvas-detail')
  const id = await detail.getAttribute('data-canvas-id')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('archive-export-button').click(),
  ])
  const bytes = await readFile(await download.path())
  const parsed = parseImportArchive(bytes, { fileName: download.suggestedFilename(), workbench: 'ic' })
  expect(parsed.report.ready).toBe(true)
  expect(parsed.projects[0]?.archiveFiles?.map((f) => f.sha256).sort()).toEqual(
    Object.values(media).map(digest).sort(),
  )
  await upload(page, bytes)
  await expect(detail).not.toHaveAttribute('data-canvas-id', id!)
  await expect(page.getByTestId('board-edge')).toHaveCount(3)
}

function observe(page: Page) {
  const posts: CanvasDeriveInput[] = []
  const statuses: number[] = []
  page.on('response', (r) => {
    if (r.url().endsWith('/media/derive')) statuses.push(r.status())
  })
  page.on('request', (r) => {
    if (r.url().endsWith('/media/derive')) posts.push(r.postDataJSON() as CanvasDeriveInput)
  })
  return { posts, statuses }
}

test('UI-004 IC-003 正式画布派生、原单恢复与归档重开', async ({ page }, info) => {
  page.setDefaultTimeout(12000)
  const { posts, statuses } = observe(page)
  await withBoard(page, async (env) => {
    const shot: Shot = (name) =>
      page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' })
    try {
      const media = footage()
      await upload(page, archive(media.original))
      const video = await trimVideo(page, env, media, shot, posts)
      const { track, audio } = await audioSteps(page, env, media, shot)
      const ids = { video, track, audio }
      expect(posts[2]).toMatchObject({
        expectedVersion: 2,
        sourceNodeId: 'scene',
        operation: 'audio-extract',
      })
      expect(posts[2]).not.toHaveProperty('startMs')
      expect(posts[2]).not.toHaveProperty('endMs')
      expect(posts[3]).toMatchObject({
        expectedVersion: 3,
        sourceNodeId: track,
        operation: 'audio-trim',
        ...range,
      })
      expect(new Set(posts.map((p) => p.requestId)).size).toBe(3)
      const beforeDrag = await save(page, ids)
      const saved = await verify(page, env, ids, media, 5)
      await shot('saved')
      await roundtrip(page, media)
      const copy = await verify(page, env, ids, media, 1)
      await shot('roundtrip')
      expect(copy.positions).toEqual(saved.positions)
      for (const ref of copy.refs) expect(saved.refs).not.toContain(ref)
      await access(page, env, copy.id, shot)
      expect(posts).toHaveLength(5)
      expect(env.simulator.executions.size).toBe(3)
      expect(statuses).toEqual([202, 200, 200, 200, 403])
      const hashes = Object.fromEntries(Object.entries(media).map(([k, v]) => [k, digest(v)]))
      const evidence = {
        container: env.containerName,
        statuses,
        executions: env.simulator.executions.size,
        hashes,
        beforeDrag,
        saved: saved.positions,
        reimported: copy.positions,
        streams: copy.streams,
      }
      await writeFile(info.outputPath('observations.json'), JSON.stringify(evidence, null, 2))
    } catch (e) {
      await shot('failure')
      throw e
    }
  })
})

async function verify(page: Page, env: Live, ids: Ids, media: Media, version: number) {
  const canvasId = await page.getByTestId('canvas-detail').getAttribute('data-canvas-id')
  const url = env.origin + '/api/ic/canvas/' + env.owner.workspaceId + '/canvases/' + canvasId
  const res = await page.request.get(url)
  expect(res.status()).toBe(200)
  const { canvas } = (await res.json()) as { canvas: CanvasProject }
  expect(canvas.version).toBe(version)
  const { edges, nodes, media: files } = canvas.document
  expect(nodes).toHaveLength(4)
  expect(edges).toHaveLength(3)
  expect(files).toHaveLength(4)
  const refs: string[] = []
  for (const [fromNodeId, toNodeId, derivedKind] of [
    ['scene', ids.video, 'video-trim'],
    ['scene', ids.track, 'audio-extract'],
    [ids.track, ids.audio, 'audio-trim'],
  ] as const) {
    expect(edges).toContainEqual(
      expect.objectContaining({ fromNodeId, toNodeId, fromPortId: 'out', toPortId: 'in' }),
    )
    const from = nodes.find((n) => n.id === fromNodeId)!
    const to = nodes.find((n) => n.id === toNodeId)!
    expect(to.metadata).toMatchObject({
      sourceNodeId: fromNodeId,
      sourceStorageKey: from.metadata.storageKey,
      derivedKind,
    })
    expect(to.metadata.storageKey).not.toBe(from.metadata.storageKey)
    const output = to.metadata.assetReference as { referenceId: string }
    expect(output.referenceId).toBeTruthy()
    refs.push(output.referenceId)
    expect(to.metadata.sourceAssetReference).toMatchObject({ referenceId: expect.any(String) })
    expect(to.metadata.sourceAssetReference).not.toEqual(output)
    if (fromNodeId === ids.track)
      expect(to.metadata.sourceAssetReference).toEqual(from.metadata.assetReference)
    if (derivedKind !== 'audio-extract') expect(to.metadata.trim).toEqual({ start: 0.5, end: 1.5 })
  }
  await page.getByTestId('board').scrollIntoViewIfNeeded()
  const fetched = {} as Media
  for (const key of ['original', 'video', 'track', 'audio'] as const) {
    const id = key === 'original' ? 'scene' : ids[key]
    await node(page, id).scrollIntoViewIfNeeded()
    const element = node(page, id).locator('audio,video')
    await expect.poll(() => element.evaluate((m: HTMLMediaElement) => m.readyState)).toBeGreaterThan(0)
    const duration = await element.evaluate((m: HTMLMediaElement) => m.duration)
    expect(duration).toBeCloseTo(key === 'original' || key === 'track' ? 2 : 1, 2)
    const src = await element.evaluate((m: HTMLMediaElement) => m.currentSrc)
    expect(src).toBe(url + '/media/preview?version=' + version + '&nodeId=' + id)
    const actual = await page.request.get(src)
    expect(actual.status()).toBe(200)
    fetched[key] = Buffer.from(await actual.body())
    expect(digest(fetched[key])).toBe(digest(media[key]))
  }
  const positions = nodes.map((n) => n.position)
  expect(new Set(positions.map((p) => JSON.stringify(p))).size).toBe(4)
  return { id: canvas.id, refs, positions, streams: version === 1 ? checkStreams(fetched) : undefined }
}

function checkStreams(media: Media) {
  const original = decoded(media.original, 'video')
  const video = decoded(media.video, 'video')
  const pixels = 48 * 27
  expect(original.length).toBe(60 * pixels)
  expect(video.length).toBe(30 * pixels)
  const differences = Array.from({ length: 30 }, (_, n) => {
    const frame = video.subarray(n * pixels, (n + 1) * pixels)
    return frame.reduce((sum, y, i) => sum + Math.abs(y - original[(15 + n) * pixels + i]!), 0) / pixels
  })
  expect(Math.max(...differences)).toBeLessThan(2)
  const track = decoded(media.track, 'audio')
  expect(track.length).toBe(96000 * 2)
  expect(decoded(media.original, 'audio').equals(track)).toBe(true)
  const slice = decoded(media.audio, 'audio')
  expect(slice.equals(track.subarray(48000, 144000))).toBe(true)
  const sound = decoded(media.video, 'audio')
  expect(sound.length).toBe(slice.length)
  const samples = new Int16Array(sound.buffer, sound.byteOffset, sound.length / 2)
  const reference = new Int16Array(slice.buffer, slice.byteOffset, slice.length / 2)
  const error = samples.reduce((sum, v, i) => sum + (v - reference[i]!) ** 2, 0)
  const power = reference.reduce((sum, v) => sum + v * v, 0)
  expect(power).toBeGreaterThan(0)
  expect(error / power).toBeLessThan(0.05)
  return {
    comparedFrames: differences.length,
    maxMeanLumaDifference: Math.max(...differences),
    trackSamples: track.length / 2,
    sliceSamples: slice.length / 2,
    audioErrorRatio: error / power,
  }
}

async function access(page: Page, env: Live, id: string, shot: Shot) {
  const url = env.origin + '/ic-001/canvas?workspaceId=' + env.owner.workspaceId + '&canvasId=' + id
  await login(page, env.origin, env.readerCookie)
  await page.goto(url)
  const board = page.getByTestId('board')
  await node(page, 'scene').focus()
  await expect(page.getByTestId('board-status')).toContainText('只读')
  await expect(board.getByRole('button', { name: '剪辑视频' })).toBeDisabled()
  await expect(page.getByTestId('canvas-derive-panel').getByRole('button')).toBeDisabled()
  await shot('viewer')
  await login(page, env.origin, env.owner.account.cookie)
  await page.goto(url)
  const dialog = await edit(page, 'scene', '视频')
  await revokeEntitlement(env.base, env.owner.account.cookie, env.owner.workspaceId, 'ic')
  await submit(page, dialog.getByRole('button', { name: '分离完整音轨' }), 403)
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(page.getByTestId('board-node')).toHaveCount(4)
  await shot('revoked')
}
